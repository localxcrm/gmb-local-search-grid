/**
 * WebCrypto primitives of the key vault. Service-worker only.
 *
 * - Secrets: AES-GCM 256, random 12-byte IV per write, AAD bound to the provider.
 * - No PIN: the master key is a non-extractable AES-GCM CryptoKey kept in the
 *   extension origin's IndexedDB.
 * - PIN: a data encryption key (DEK) is wrapped with AES-KW by a key derived
 *   from the PIN with PBKDF2-SHA256. The DEK only exists as CryptoKey objects;
 *   its raw bytes are never handed to JavaScript.
 */

export const IV_BYTES = 12;
export const SALT_BYTES = 16;
/** OWASP 2023 floor for PBKDF2-HMAC-SHA256. Records below it are refused. */
export const MIN_PBKDF2_ITERATIONS = 310_000;
export const DEFAULT_PBKDF2_ITERATIONS = 600_000;

const AES_GCM = { name: 'AES-GCM', length: 256 } as const;
const AES_KW = { name: 'AES-KW', length: 256 } as const;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function subtle(): SubtleCrypto {
  return globalThis.crypto.subtle;
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  return globalThis.crypto.getRandomValues(new Uint8Array(length));
}

export function randomId(): string {
  return Array.from(randomBytes(8), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Additional authenticated data: a ciphertext only decrypts under its own provider name. */
export function secretAad(provider: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(`gbp-vault/v1/secret/${provider}`);
}

/** Non-extractable AES-GCM master key (no-PIN mode). */
export function generateDeviceKey(): Promise<CryptoKey> {
  return subtle().generateKey(AES_GCM, false, ['encrypt', 'decrypt']);
}

/** Extractable DEK, only so it can be wrapped. Use `unwrapDek(..., false)` copies for crypto. */
export function generateWrappableDek(): Promise<CryptoKey> {
  return subtle().generateKey(AES_GCM, true, ['encrypt', 'decrypt']);
}

/** Non-extractable AES-KW key used to wrap the DEK for the current browser session. */
export function generateSessionKek(): Promise<CryptoKey> {
  return subtle().generateKey(AES_KW, false, ['wrapKey', 'unwrapKey']);
}

/** PBKDF2-SHA256 -> non-extractable AES-KW key. The PIN is NFKC-normalized first. */
export async function derivePinKek(
  pin: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  if (!Number.isInteger(iterations) || iterations < MIN_PBKDF2_ITERATIONS) {
    throw new RangeError('PBKDF2 iterations below the minimum');
  }
  const base = await subtle().importKey(
    'raw',
    encoder.encode(pin.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    AES_KW,
    false,
    ['wrapKey', 'unwrapKey'],
  );
}

export async function wrapDek(dek: CryptoKey, kek: CryptoKey): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await subtle().wrapKey('raw', dek, kek, 'AES-KW'));
}

/** Throws (OperationError) when the KEK is wrong: AES-KW has a built-in integrity check. */
export function unwrapDek(
  wrapped: Uint8Array<ArrayBuffer>,
  kek: CryptoKey,
  extractable: boolean,
): Promise<CryptoKey> {
  return subtle().unwrapKey('raw', wrapped, kek, 'AES-KW', AES_GCM, extractable, [
    'encrypt',
    'decrypt',
  ]);
}

export interface Ciphertext {
  iv: Uint8Array<ArrayBuffer>;
  ct: Uint8Array<ArrayBuffer>;
}

export async function encryptText(
  key: CryptoKey,
  plaintext: string,
  aad: Uint8Array<ArrayBuffer>,
): Promise<Ciphertext> {
  const iv = randomBytes(IV_BYTES);
  const ct = await subtle().encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    key,
    encoder.encode(plaintext),
  );
  return { iv, ct: new Uint8Array(ct) };
}

export async function decryptText(
  key: CryptoKey,
  { iv, ct }: Ciphertext,
  aad: Uint8Array<ArrayBuffer>,
): Promise<string> {
  const pt = await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, ct);
  return decoder.decode(pt);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

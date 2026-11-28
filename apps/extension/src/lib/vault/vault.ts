import { z } from 'zod';
import {
  PROVIDER_IDS,
  PROVIDER_SECRET_SCHEMAS,
  type ConfiguredProvider,
  type ProviderId,
  type ProviderSecrets,
} from '../byok/provider-meta';
import { VAULT_REV_KEY, type VaultErrorCode, type VaultStatus } from '../messaging/vault-messages';
import type { StorageAreaLike } from '../platform';
import {
  DEFAULT_PBKDF2_ITERATIONS,
  MIN_PBKDF2_ITERATIONS,
  SALT_BYTES,
  base64ToBytes,
  bytesToBase64,
  decryptText,
  derivePinKek,
  encryptText,
  generateDeviceKey,
  generateSessionKek,
  generateWrappableDek,
  randomBytes,
  randomId,
  secretAad,
  unwrapDek,
  wrapDek,
} from './crypto';
import type { MasterRow, PinMasterRow, PreviousKey, VaultKeyStore } from './key-store';

/** Wrong PINs allowed before unlock attempts are refused for a while. */
export const MAX_PIN_ATTEMPTS = 5;
/** First lockout; doubles with every further wrong PIN, up to `MAX_LOCKOUT_MS`. */
export const BASE_LOCKOUT_MS = 30_000;
export const MAX_LOCKOUT_MS = 60 * 60_000;

/** chrome.storage.local: one AES-GCM ciphertext per provider. */
export const secretStorageKey = (provider: ProviderId) => `vault:secret:${provider}`;
export { VAULT_REV_KEY };
/** chrome.storage.session: the unlocked DEK, wrapped by the session KEK. */
export const VAULT_SESSION_KEY = 'vault:session';

const SecretRecordSchema = z.object({
  v: z.literal(1),
  kid: z.string(),
  iv: z.string(),
  ct: z.string(),
  updatedAt: z.number(),
});
type SecretRecord = z.infer<typeof SecretRecordSchema>;

const SessionRecordSchema = z.object({ v: z.literal(1), kid: z.string(), wrappedDek: z.string() });

export class VaultError extends Error {
  constructor(readonly code: VaultErrorCode) {
    super(code);
    this.name = 'VaultError';
  }
}

export interface VaultDeps {
  /** chrome.storage.local (ciphertexts only). */
  local: StorageAreaLike;
  /** chrome.storage.session (TRUSTED_CONTEXTS, memory only). */
  session: StorageAreaLike;
  keys: VaultKeyStore;
  now: () => number;
  /** PBKDF2 iterations for new PIN records (at least `MIN_PBKDF2_ITERATIONS`). */
  pbkdf2Iterations?: number;
}

export function lockoutDuration(failedAttempts: number): number {
  if (failedAttempts < MAX_PIN_ATTEMPTS) return 0;
  return Math.min(BASE_LOCKOUT_MS * 2 ** (failedAttempts - MAX_PIN_ATTEMPTS), MAX_LOCKOUT_MS);
}

export function createVault(deps: VaultDeps) {
  const iterations = deps.pbkdf2Iterations ?? DEFAULT_PBKDF2_ITERATIONS;
  if (iterations < MIN_PBKDF2_ITERATIONS) throw new RangeError('PBKDF2 iterations too low');

  // Every operation runs alone so a PIN change cannot interleave with a save.
  let queue: Promise<unknown> = Promise.resolve();
  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = queue.then(fn, fn);
    queue = next.catch(() => undefined);
    return next;
  }

  async function bumpRevision(): Promise<void> {
    await deps.local.set({ [VAULT_REV_KEY]: deps.now() });
  }

  async function readRecords(): Promise<Map<ProviderId, SecretRecord>> {
    const items = await deps.local.get(PROVIDER_IDS.map(secretStorageKey));
    const out = new Map<ProviderId, SecretRecord>();
    for (const provider of PROVIDER_IDS) {
      const parsed = SecretRecordSchema.safeParse(items[secretStorageKey(provider)]);
      if (parsed.success) out.set(provider, parsed.data);
    }
    return out;
  }

  async function sessionKey(master: PinMasterRow): Promise<CryptoKey | null> {
    const items = await deps.session.get(VAULT_SESSION_KEY);
    const parsed = SessionRecordSchema.safeParse(items[VAULT_SESSION_KEY]);
    if (!parsed.success || parsed.data.kid !== master.kid) return null;
    const kek = await deps.keys.getSessionKek();
    if (!kek) return null;
    try {
      return await unwrapDek(base64ToBytes(parsed.data.wrappedDek), kek, false);
    } catch {
      return null;
    }
  }

  /** Puts an unlocked DEK in the session (wrapped by a fresh non-extractable KEK). */
  async function openSession(kid: string, dek: CryptoKey): Promise<CryptoKey> {
    const kek = await generateSessionKek();
    const wrapped = await wrapDek(dek, kek);
    await deps.keys.putSessionKek(kek);
    await deps.session.set({
      [VAULT_SESSION_KEY]: { v: 1, kid, wrappedDek: bytesToBase64(wrapped) },
    });
    return unwrapDek(wrapped, kek, false);
  }

  async function closeSession(): Promise<void> {
    await deps.session.remove(VAULT_SESSION_KEY);
    await deps.keys.deleteSessionKek();
  }

  /**
   * Finishes a PIN switch that was interrupted: records still under the
   * previous key are encrypted with the current one, then the previous key is
   * forgotten. `key` is the current key. Safe to run again after any stop.
   */
  async function finishSwitch(key: CryptoKey): Promise<void> {
    const master = await deps.keys.getMaster();
    if (!master?.previous) return;
    const { previous, ...current } = master;
    const moved: Record<string, SecretRecord> = {};
    for (const [provider, record] of await readRecords()) {
      if (record.kid !== previous.kid) continue;
      try {
        const value = await decryptRecord(provider, record, previous.kid, previous.key);
        moved[secretStorageKey(provider)] = await encryptSecret(
          provider,
          value,
          master.kid,
          key,
          record.updatedAt,
        );
      } catch {
        // Unreadable under either key: left as it is (reported as corrupted when read).
      }
    }
    if (Object.keys(moved).length > 0) await deps.local.set(moved);
    await deps.keys.putMaster(current);
  }

  /**
   * Key that encrypts secrets right now. Creates the device key on first use.
   * `previous` is set when an unfinished PIN switch was found (and finished
   * here when possible): a record read before this call may still be under it.
   */
  async function activeKey(
    create: boolean,
  ): Promise<{ kid: string; key: CryptoKey; previous?: PreviousKey } | null> {
    const master = await deps.keys.getMaster();
    if (!master) {
      if (!create) return null;
      const row: MasterRow = {
        id: 'master',
        mode: 'device',
        kid: randomId(),
        key: await generateDeviceKey(),
      };
      await deps.keys.putMaster(row);
      return { kid: row.kid, key: row.key };
    }
    const key = master.mode === 'device' ? master.key : await sessionKey(master);
    if (!key) throw new VaultError('vault_locked');
    if (!master.previous) return { kid: master.kid, key };
    // Best effort: when it fails, reads still fall back to the previous key.
    await finishSwitch(key).catch(() => undefined);
    return { kid: master.kid, key, previous: master.previous };
  }

  async function encryptSecret(
    provider: ProviderId,
    value: unknown,
    kid: string,
    key: CryptoKey,
    updatedAt: number,
  ): Promise<SecretRecord> {
    const { iv, ct } = await encryptText(key, JSON.stringify(value), secretAad(provider));
    return { v: 1, kid, iv: bytesToBase64(iv), ct: bytesToBase64(ct), updatedAt };
  }

  async function decryptRecord<P extends ProviderId>(
    provider: P,
    record: SecretRecord,
    kid: string,
    key: CryptoKey,
  ): Promise<ProviderSecrets[P]> {
    if (record.kid !== kid) throw new VaultError('vault_corrupted');
    let json: string;
    try {
      json = await decryptText(
        key,
        { iv: base64ToBytes(record.iv), ct: base64ToBytes(record.ct) },
        secretAad(provider),
      );
    } catch {
      throw new VaultError('vault_corrupted');
    }
    const parsed = PROVIDER_SECRET_SCHEMAS[provider].safeParse(JSON.parse(json));
    if (!parsed.success) throw new VaultError('vault_corrupted');
    return parsed.data as ProviderSecrets[P];
  }

  /** A non-extractable copy of an extractable DEK. */
  async function sealedCopy(dek: CryptoKey): Promise<CryptoKey> {
    const kek = await generateSessionKek();
    return unwrapDek(await wrapDek(dek, kek), kek, false);
  }

  /** Decrypts everything with the old key and encrypts it again with the new one. */
  async function reencryptAll(
    from: { kid: string; key: CryptoKey } | null,
    to: { kid: string; key: CryptoKey },
  ): Promise<Record<string, SecretRecord>> {
    const out: Record<string, SecretRecord> = {};
    const records = await readRecords();
    if (records.size > 0 && !from) throw new VaultError('vault_corrupted');
    for (const [provider, record] of records) {
      const value = await decryptRecord(provider, record, from!.kid, from!.key);
      out[secretStorageKey(provider)] = await encryptSecret(
        provider,
        value,
        to.kid,
        to.key,
        record.updatedAt,
      );
    }
    return out;
  }

  async function pinMaster(): Promise<PinMasterRow> {
    const master = await deps.keys.getMaster();
    if (!master || master.mode !== 'pin') throw new VaultError('pin_not_enabled');
    return master;
  }

  /**
   * Checks a PIN against the wrapped DEK and returns an extractable copy (only
   * so it can be re-wrapped). Counts failures and enforces the lockout.
   */
  async function verifyPin(master: PinMasterRow, pin: string): Promise<CryptoKey> {
    const now = deps.now();
    // The wait is measured with the system clock, so it only slows guessing down for
    // someone who cannot change the clock: moving it forward ends the wait early. What
    // holds regardless is the PBKDF2 cost of every guess and the attempt counter.
    if (master.lockedUntil !== null && now < master.lockedUntil) {
      // Clock set back: never wait longer than the lockout that was set, counted from now.
      const wait = lockoutDuration(master.failedAttempts);
      if (master.lockedUntil - now > wait) {
        await deps.keys.putMaster({ ...master, lockedUntil: now + wait });
        await bumpRevision();
      }
      throw new VaultError('pin_locked_out');
    }
    if (master.iterations < MIN_PBKDF2_ITERATIONS) throw new VaultError('vault_corrupted');
    let dek: CryptoKey;
    try {
      const kek = await derivePinKek(pin, master.salt, master.iterations);
      dek = await unwrapDek(master.wrappedDek, kek, true);
    } catch {
      const failedAttempts = master.failedAttempts + 1;
      const wait = lockoutDuration(failedAttempts);
      await deps.keys.putMaster({
        ...master,
        failedAttempts,
        lockedUntil: wait > 0 ? now + wait : null,
      });
      await bumpRevision();
      throw new VaultError(wait > 0 ? 'pin_locked_out' : 'pin_invalid');
    }
    if (master.failedAttempts !== 0 || master.lockedUntil !== null) {
      await deps.keys.putMaster({ ...master, failedAttempts: 0, lockedUntil: null });
    }
    return dek;
  }

  async function newPinRow(
    pin: string,
    kid: string,
    dek: CryptoKey,
    previous?: PreviousKey,
  ): Promise<PinMasterRow> {
    const salt = randomBytes(SALT_BYTES);
    const kek = await derivePinKek(pin, salt, iterations);
    return {
      id: 'master',
      mode: 'pin',
      kid,
      wrappedDek: await wrapDek(dek, kek),
      salt,
      iterations,
      failedAttempts: 0,
      lockedUntil: null,
      ...(previous ? { previous } : {}),
    };
  }

  async function listConfiguredNow(): Promise<ConfiguredProvider[]> {
    const records = await readRecords();
    return [...records].map(([provider, r]) => ({ provider, updatedAt: r.updatedAt }));
  }

  return {
    /** Status for the UI. Never includes secret values. */
    status(): Promise<VaultStatus> {
      return serial(async () => {
        const master = await deps.keys.getMaster();
        const configured = await listConfiguredNow();
        if (!master || master.mode === 'device') {
          return {
            pinEnabled: false,
            locked: false,
            failedAttempts: 0,
            lockedOutUntil: null,
            configured,
          };
        }
        const now = deps.now();
        return {
          pinEnabled: true,
          locked: (await sessionKey(master)) === null,
          failedAttempts: master.failedAttempts,
          lockedOutUntil:
            master.lockedUntil !== null && master.lockedUntil > now ? master.lockedUntil : null,
          configured,
        };
      });
    },

    setSecret<P extends ProviderId>(provider: P, value: ProviderSecrets[P]): Promise<void> {
      return serial(async () => {
        const parsed = PROVIDER_SECRET_SCHEMAS[provider].parse(value);
        const active = await activeKey(true);
        const record = await encryptSecret(provider, parsed, active!.kid, active!.key, deps.now());
        await deps.local.set({ [secretStorageKey(provider)]: record });
        await bumpRevision();
      });
    },

    /** Plaintext secret, or null when not configured. Throws `vault_locked` when locked. */
    getSecret<P extends ProviderId>(provider: P): Promise<ProviderSecrets[P] | null> {
      return serial(async () => {
        const record = (await readRecords()).get(provider);
        if (!record) return null;
        const active = await activeKey(false);
        if (!active) throw new VaultError('vault_corrupted');
        // Written before an unfinished PIN switch: still under the previous key.
        const { previous } = active;
        if (previous && record.kid === previous.kid) {
          return decryptRecord(provider, record, previous.kid, previous.key);
        }
        return decryptRecord(provider, record, active.kid, active.key);
      });
    },

    /** Works while locked: deleting reveals nothing. */
    deleteSecret(provider: ProviderId): Promise<void> {
      return serial(async () => {
        await deps.local.remove(secretStorageKey(provider));
        await bumpRevision();
      });
    },

    /** Provider names and dates only. */
    listConfigured(): Promise<ConfiguredProvider[]> {
      return serial(listConfiguredNow);
    },

    /** Erases every secret, the master key, the PIN and the session. Recovery for a forgotten PIN. */
    wipeAll(): Promise<void> {
      return serial(async () => {
        await deps.local.remove(PROVIDER_IDS.map(secretStorageKey));
        await deps.session.remove(VAULT_SESSION_KEY);
        await deps.keys.clear();
        await bumpRevision();
      });
    },

    enablePin(pin: string): Promise<void> {
      return serial(async () => {
        const master = await deps.keys.getMaster();
        if (master?.mode === 'pin') throw new VaultError('pin_already_enabled');
        if (master) await finishSwitch(master.key);
        const from = master ? { kid: master.kid, key: master.key } : null;
        const kid = randomId();
        const dek = await generateWrappableDek();
        const usable = await openSession(kid, dek);
        const records = await reencryptAll(from, { kid, key: usable });
        if (from && Object.keys(records).length > 0) {
          // The new master row goes first and keeps the old key, so a stop at any point
          // leaves every record readable: old ones with `previous`, new ones with the DEK.
          // (Until the records are moved, the old device key still opens them without the PIN.)
          await deps.keys.putMaster(await newPinRow(pin, kid, dek, from));
          await deps.local.set(records);
          await finishSwitch(usable);
        } else {
          await deps.keys.putMaster(await newPinRow(pin, kid, dek));
        }
        await bumpRevision();
      });
    },

    changePin(currentPin: string, newPin: string): Promise<void> {
      return serial(async () => {
        const master = await pinMaster();
        const dek = await verifyPin(master, currentPin);
        await finishSwitch(dek);
        await deps.keys.putMaster(await newPinRow(newPin, master.kid, dek));
        await openSession(master.kid, dek);
        await bumpRevision();
      });
    },

    disablePin(pin: string): Promise<void> {
      return serial(async () => {
        const master = await pinMaster();
        const dek = await verifyPin(master, pin);
        await finishSwitch(dek);
        const to = { kid: randomId(), key: await generateDeviceKey() };
        const records = await reencryptAll({ kid: master.kid, key: dek }, to);
        const row: MasterRow = { id: 'master', mode: 'device', ...to };
        if (Object.keys(records).length > 0) {
          // Same order as enablePin: master row first, holding the old DEK until the records moved.
          const previous = { kid: master.kid, key: await sealedCopy(dek) };
          await deps.keys.putMaster({ ...row, previous });
          await deps.local.set(records);
          await finishSwitch(to.key);
        } else {
          await deps.keys.putMaster(row);
        }
        await closeSession();
        await bumpRevision();
      });
    },

    unlock(pin: string): Promise<void> {
      return serial(async () => {
        const master = await pinMaster();
        const dek = await verifyPin(master, pin);
        await openSession(master.kid, dek);
        // An interrupted PIN switch can be completed now that the key is at hand.
        await finishSwitch(dek).catch(() => undefined);
        await bumpRevision();
      });
    },

    lock(): Promise<void> {
      return serial(async () => {
        await closeSession();
        await bumpRevision();
      });
    },
  };
}

export type Vault = ReturnType<typeof createVault>;

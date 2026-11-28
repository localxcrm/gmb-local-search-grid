import type { ProviderErrorCode } from '../messaging/vault-messages';

/**
 * Failure of a provider call. `detail` is a short provider status already
 * redacted; nothing here ever contains a key, an Authorization header or a
 * request body.
 */
export class ProviderError extends Error {
  constructor(
    readonly code: ProviderErrorCode | 'permission_required',
    readonly detail?: string,
    readonly status?: number,
  ) {
    super(code);
    this.name = 'ProviderError';
  }
}

/** A request our guard refuses to send. Programming error, never shown with details. */
export class NetworkGuardError extends Error {
  constructor(readonly reason: 'invalid_url' | 'host_not_allowed' | 'credential_to_own_api') {
    super(`network guard: ${reason}`);
    this.name = 'NetworkGuardError';
  }
}

const KEY_PATTERNS = [
  /\bsk-[A-Za-z0-9_*.-]{4,}/g,
  /\b(Bearer|Basic)\s+[A-Za-z0-9+/=._~-]+/gi,
  /\b[A-Za-z0-9+/_-]{32,}={0,2}/g,
];

/** Removes anything that looks like a key, plus the given secret values, and truncates. */
export function redact(text: string, secrets: readonly string[] = [], max = 200): string {
  let out = text;
  for (const s of secrets) if (s.length >= 4) out = out.split(s).join('[redacted]');
  for (const re of KEY_PATTERNS) out = out.replace(re, '[redacted]');
  return out.length > max ? `${out.slice(0, max)}…` : out;
}

/** Generic mapping of HTTP status codes shared by every provider. */
export function httpErrorCode(status: number): ProviderErrorCode {
  if (status === 401) return 'unauthorized';
  if (status === 402) return 'payment_required';
  if (status === 403) return 'forbidden';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'provider_unavailable';
  return 'api_error';
}

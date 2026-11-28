/**
 * How the geogrid reacts to a failed provider call. Errors are read by their
 * `code` (ProviderError, ByokError and VaultError all carry one), so this
 * module never imports the vault or the provider clients.
 */

export type FailureKind =
  /** Transient: try the same point again after a backoff. */
  | 'retry'
  /** Every other point would fail the same way: stop the job. */
  | 'fatal'
  /** Only this point failed (bad parameter, odd answer). */
  | 'point';

const RETRY = new Set(['network', 'timeout', 'rate_limited', 'provider_unavailable']);

const FATAL = new Set([
  'unauthorized',
  'forbidden',
  'ip_not_whitelisted',
  'payment_required',
  'insufficient_quota',
  'permission_required',
  'not_configured',
  'vault_locked',
  'vault_corrupted',
]);

/** Short error code of anything thrown, `internal_error` when it has none. */
export function errorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && /^[a-z0-9_]{1,40}$/.test(code)) return code;
  }
  return 'internal_error';
}

/** Short provider status carried by the error (already redacted by the client), if any. */
export function errorDetail(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null) {
    const detail = (err as { detail?: unknown }).detail;
    if (typeof detail === 'string' && detail.length > 0) return detail.slice(0, 300);
  }
  return undefined;
}

export function classifyFailure(err: unknown): FailureKind {
  const code = errorCode(err);
  if (RETRY.has(code)) return 'retry';
  if (FATAL.has(code)) return 'fatal';
  return 'point';
}

/** True for errors that stop polling until the user acts (locked vault, missing key). */
export function isBlockingCode(code: string): boolean {
  return FATAL.has(code);
}

/** Exponential backoff with full jitter: random in [base·2^attempt / 2, base·2^attempt]. */
export function backoffMs(attempt: number, baseMs: number, random: () => number): number {
  const ceiling = baseMs * 2 ** attempt;
  return Math.round(ceiling / 2 + random() * (ceiling / 2));
}

/** Sleeps `ms`, resolving early (no throw) when `signal` aborts. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });
}

/** Runs `worker` over `items` with at most `concurrency` in flight. Stops taking new items once `signal` aborts. */
export async function runPool<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  let next = 0;
  const lanes = Array.from(
    { length: Math.max(1, Math.min(concurrency, items.length)) },
    async () => {
      while (next < items.length && !signal?.aborted) {
        const item = items[next++] as T;
        await worker(item);
      }
    },
  );
  await Promise.all(lanes);
}

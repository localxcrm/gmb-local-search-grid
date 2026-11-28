import type { MessageResponse } from '@gbp/shared';
import { z } from 'zod';
import {
  REPORT_MAX_CHARS,
  REPORT_MAX_ENTRIES,
  REPORT_TOTAL_MAX_BYTES,
  REPORT_TTL_MS,
  ReportEntrySchema,
  ReportKeySchema,
  ReportRequestSchema,
  type ReportEntry,
  type ReportPayload,
  type ReportRequest,
  type ReportTicket,
} from '../messaging/report-messages';
import type { StorageAreaLike } from '../platform';
import { definePageModule } from './modules';

/**
 * `report/*`: the short-lived hand-over of a report from the side panel to
 * the report page. Entries live in `chrome.storage.session` (memory only,
 * closed to content scripts, gone with the browser) under a random key, for
 * ten minutes. Expired entries are removed whenever either route runs, so no
 * alarm is needed; at most `REPORT_MAX_ENTRIES` are kept, and together they
 * take at most `REPORT_TOTAL_MAX_BYTES` (the oldest are dropped first).
 */

export const REPORT_ENTRY_PREFIX = 'report:entry:';
/** List of the live entries, so expired ones can be found without reading the whole area. */
export const REPORT_INDEX_KEY = 'report:index';

const IndexSchema = z.array(
  z.object({
    key: ReportKeySchema,
    expiresAt: z.number(),
    /** Bytes of the payload as JSON. Missing on entries written before it was tracked. */
    size: z.number().optional(),
  }),
);
type Index = z.infer<typeof IndexSchema>;

const encoder = new TextEncoder();

function isQuotaError(err: unknown): boolean {
  return /quota/i.test(err instanceof Error ? `${err.name} ${err.message}` : String(err));
}

export interface ReportSetupDeps {
  /** `chrome.storage.session`. */
  session: StorageAreaLike;
  now: () => number;
  /** 32 hex characters from a cryptographic source. */
  newKey?: () => string;
  ttlMs?: number;
  /** Largest payload accepted, in characters of its JSON (default `REPORT_MAX_CHARS`). */
  maxChars?: number;
  /** Bytes all entries may take together (default `REPORT_TOTAL_MAX_BYTES`). */
  maxTotalBytes?: number;
}

function ok<T>(data: T): MessageResponse<T> {
  return { ok: true, data };
}

const fail = (error: string): MessageResponse<never> => ({ ok: false, error });

/** 128 random bits as hex. */
export function randomReportKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const reportEntryKey = (key: string) => `${REPORT_ENTRY_PREFIX}${key}`;

export function createReportModule(deps: ReportSetupDeps) {
  const ttl = deps.ttlMs ?? REPORT_TTL_MS;
  const newKey = deps.newKey ?? randomReportKey;
  const maxChars = deps.maxChars ?? REPORT_MAX_CHARS;
  const maxTotalBytes = deps.maxTotalBytes ?? REPORT_TOTAL_MAX_BYTES;
  /** An entry indexed without a size is counted as a payload at the character limit. */
  const sizeOf = (e: Index[number]) => e.size ?? maxChars;

  // The index is read, changed and written back: one writer at a time, or two
  // reports stored together would lose an entry and leave its payload behind.
  let chain: Promise<unknown> = Promise.resolve();
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = chain.then(task, task);
    chain = run.catch(() => undefined);
    return run;
  }

  async function readIndex(): Promise<Index> {
    const parsed = IndexSchema.safeParse(
      (await deps.session.get(REPORT_INDEX_KEY))[REPORT_INDEX_KEY],
    );
    return parsed.success ? parsed.data : [];
  }

  /**
   * Drops expired entries, then the oldest ones until at most `keep` are left
   * and they fit in `budget` bytes; returns what is left. Run inside `serial`.
   */
  async function sweep(keep = REPORT_MAX_ENTRIES, budget = maxTotalBytes): Promise<Index> {
    const index = await readIndex();
    const now = deps.now();
    const kept = index.filter((e) => e.expiresAt > now).sort((a, b) => a.expiresAt - b.expiresAt);
    let total = kept.reduce((sum, e) => sum + sizeOf(e), 0);
    while (kept.length > 0 && (kept.length > keep || total > budget)) {
      total -= sizeOf(kept.shift()!);
    }
    const keptKeys = new Set(kept.map((e) => e.key));
    const gone = index.filter((e) => !keptKeys.has(e.key)).map((e) => reportEntryKey(e.key));
    if (gone.length > 0) await deps.session.remove(gone);
    if (gone.length > 0 || kept.length !== index.length) {
      await deps.session.set({ [REPORT_INDEX_KEY]: kept });
    }
    return kept;
  }

  async function put(payload: ReportPayload): Promise<MessageResponse<ReportTicket>> {
    const json = JSON.stringify(payload);
    if (json.length > maxChars) return fail('too_large');
    const size = encoder.encode(json).length;
    if (size > maxTotalBytes) return fail('too_large');
    const key = newKey();
    if (!ReportKeySchema.safeParse(key).success) return fail('internal_error');
    return serial(async () => {
      // Room for the new one: a free slot and enough of the byte budget.
      const index = await sweep(REPORT_MAX_ENTRIES - 1, maxTotalBytes - size);
      const now = deps.now();
      const entry: ReportEntry = { createdAt: now, expiresAt: now + ttl, payload };
      try {
        await deps.session.set({
          [reportEntryKey(key)]: entry,
          [REPORT_INDEX_KEY]: [...index, { key, expiresAt: entry.expiresAt, size }],
        });
      } catch (err) {
        // The area is full (it is shared): nothing of this report stays behind.
        await deps.session.remove(reportEntryKey(key)).catch(() => undefined);
        if (isQuotaError(err)) return fail('too_large');
        throw err;
      }
      return ok({ key, expiresAt: entry.expiresAt });
    });
  }

  async function get(key: string): Promise<MessageResponse<ReportEntry>> {
    const index = await serial(() => sweep());
    // Only what the index still lists: an entry past its time is gone even if a stale
    // record were left behind.
    if (!index.some((e) => e.key === key)) return fail('not_found');
    const stored = (await deps.session.get(reportEntryKey(key)))[reportEntryKey(key)];
    // Checked again on the way out: the store is not trusted more than the sender was.
    const entry = ReportEntrySchema.safeParse(stored);
    if (!entry.success || entry.data.expiresAt <= deps.now()) return fail('not_found');
    return ok(entry.data);
  }

  async function handle(msg: ReportRequest): Promise<MessageResponse<unknown>> {
    switch (msg.type) {
      case 'report/put':
        return put(msg.payload);
      case 'report/get':
        return get(msg.key);
    }
  }

  return {
    pageModule: definePageModule({ prefix: 'report/', schema: ReportRequestSchema, handle }),
    /** Removes what expired (also runs on every route). */
    sweep: () => serial(() => sweep()).then(() => undefined),
  };
}

import Dexie, { type DexieOptions, type Table } from 'dexie';
import {
  MAX_VISIBILITY_HISTORY,
  VISIBILITY_EXPORT_FORMAT,
  VisibilityCheckSchema,
  type VisibilityCheck,
  type VisibilityExport,
} from '../messaging/visibility-messages';
import { VISIBILITY_EXPORT_NOTE } from './visibility';

/**
 * Local history of AI visibility checks, in its own IndexedDB database. A
 * check holds what the user typed and what the models answered, never
 * anything read from the Maps page, so it can be exported.
 */

export const VISIBILITY_DB_NAME = 'gbp-ai-visibility';

class VisibilityDb extends Dexie {
  checks!: Table<VisibilityCheck, string>;

  constructor(options?: DexieOptions) {
    super(VISIBILITY_DB_NAME, options);
    this.version(1).stores({ checks: 'id, createdAt' });
  }
}

export interface VisibilityStore {
  /** Adds one check and drops the oldest beyond MAX_VISIBILITY_HISTORY. */
  add(check: VisibilityCheck): Promise<void>;
  /** Newest first. */
  list(): Promise<VisibilityCheck[]>;
  delete(id: string): Promise<void>;
  clear(): Promise<void>;
}

const newestFirst = (a: VisibilityCheck, b: VisibilityCheck) =>
  b.createdAt - a.createdAt || b.id.localeCompare(a.id);

export function createVisibilityStore(options?: DexieOptions): VisibilityStore {
  const db = new VisibilityDb(options);
  return {
    async add(check) {
      const valid = VisibilityCheckSchema.parse(check);
      await db.transaction('rw', db.checks, async () => {
        await db.checks.put(valid);
        const all = (await db.checks.toArray()).sort(newestFirst);
        const extra = all.slice(MAX_VISIBILITY_HISTORY).map((c) => c.id);
        if (extra.length > 0) await db.checks.bulkDelete(extra);
      });
    },
    async list() {
      return (await db.checks.toArray()).sort(newestFirst);
    },
    async delete(id) {
      await db.checks.delete(id);
    },
    async clear() {
      await db.checks.clear();
    },
  };
}

/** In-memory store with the same rules (tests). */
export function createMemoryVisibilityStore(): VisibilityStore {
  let items: VisibilityCheck[] = [];
  return {
    async add(check) {
      const valid = VisibilityCheckSchema.parse(check);
      items = [valid, ...items.filter((c) => c.id !== valid.id)]
        .sort(newestFirst)
        .slice(0, MAX_VISIBILITY_HISTORY);
    },
    async list() {
      return structuredClone(items);
    },
    async delete(id) {
      items = items.filter((c) => c.id !== id);
    },
    async clear() {
      items = [];
    },
  };
}

export function buildVisibilityExport(
  checks: readonly VisibilityCheck[],
  now: number,
): VisibilityExport {
  return {
    format: VISIBILITY_EXPORT_FORMAT,
    version: 1,
    exportedAt: now,
    note: VISIBILITY_EXPORT_NOTE,
    checks: checks.slice(0, MAX_VISIBILITY_HISTORY).map((c) => VisibilityCheckSchema.parse(c)),
  };
}

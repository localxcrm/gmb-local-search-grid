import Dexie, { type DexieOptions, type Table } from 'dexie';
import {
  AI_HISTORY_FORMAT,
  AiGenerationSchema,
  MAX_AI_HISTORY,
  type AiGeneration,
  type AiHistoryExport,
} from '../messaging/ai-messages';

/**
 * Last generations of the AI module, in their own IndexedDB database. Only
 * the generated text and its options are kept (user content, exportable);
 * the inputs (reviews, website text) are not stored.
 */

export const AI_DB_NAME = 'gbp-ai';

class AiDb extends Dexie {
  generations!: Table<AiGeneration, string>;

  constructor(options?: DexieOptions) {
    super(AI_DB_NAME, options);
    this.version(1).stores({ generations: 'id, createdAt' });
  }
}

export interface AiHistoryStore {
  /** Adds one generation and drops the oldest beyond MAX_AI_HISTORY. */
  add(generation: AiGeneration): Promise<void>;
  /** Newest first. */
  list(): Promise<AiGeneration[]>;
  delete(id: string): Promise<void>;
  clear(): Promise<void>;
}

const newestFirst = (a: AiGeneration, b: AiGeneration) =>
  b.createdAt - a.createdAt || b.id.localeCompare(a.id);

export function createAiHistoryStore(options?: DexieOptions): AiHistoryStore {
  const db = new AiDb(options);
  return {
    async add(generation) {
      const valid = AiGenerationSchema.parse(generation);
      await db.transaction('rw', db.generations, async () => {
        await db.generations.put(valid);
        const all = (await db.generations.toArray()).sort(newestFirst);
        const extra = all.slice(MAX_AI_HISTORY).map((g) => g.id);
        if (extra.length > 0) await db.generations.bulkDelete(extra);
      });
    },
    async list() {
      return (await db.generations.toArray()).sort(newestFirst);
    },
    async delete(id) {
      await db.generations.delete(id);
    },
    async clear() {
      await db.generations.clear();
    },
  };
}

/** In-memory store with the same rules (tests). */
export function createMemoryAiHistoryStore(): AiHistoryStore {
  let items: AiGeneration[] = [];
  return {
    async add(generation) {
      const valid = AiGenerationSchema.parse(generation);
      items = [valid, ...items.filter((g) => g.id !== valid.id)]
        .sort(newestFirst)
        .slice(0, MAX_AI_HISTORY);
    },
    async list() {
      return structuredClone(items);
    },
    async delete(id) {
      items = items.filter((g) => g.id !== id);
    },
    async clear() {
      items = [];
    },
  };
}

export function buildAiHistoryExport(
  generations: readonly AiGeneration[],
  now: number,
): AiHistoryExport {
  return {
    format: AI_HISTORY_FORMAT,
    version: 1,
    exportedAt: now,
    generations: generations.slice(0, MAX_AI_HISTORY).map((g) => AiGenerationSchema.parse(g)),
  };
}

import Dexie, { type DexieOptions, type Table } from 'dexie';
import {
  MAX_WEBSITE_HISTORY,
  WEBSITE_EXPORT_FORMAT,
  WebsiteAuditSchema,
  WebsiteExportSchema,
  type WebsiteAudit,
  type WebsiteExport,
} from '../messaging/website-messages';

/** Local history of Website Audits, in its own IndexedDB database. */

export const WEBSITE_DB_NAME = 'gbp-website-audit';

class WebsiteDb extends Dexie {
  audits!: Table<WebsiteAudit, string>;

  constructor(options?: DexieOptions) {
    super(WEBSITE_DB_NAME, options);
    this.version(1).stores({ audits: 'id, createdAt' });
  }
}

export interface WebsiteAuditStore {
  /** Adds one audit and drops the oldest beyond MAX_WEBSITE_HISTORY. */
  add(audit: WebsiteAudit): Promise<void>;
  get(id: string): Promise<WebsiteAudit | undefined>;
  /** Newest first. */
  list(): Promise<WebsiteAudit[]>;
  delete(id: string): Promise<void>;
  clear(): Promise<void>;
}

const newestFirst = (a: WebsiteAudit, b: WebsiteAudit) =>
  b.createdAt - a.createdAt || b.id.localeCompare(a.id);

export function createWebsiteAuditStore(options?: DexieOptions): WebsiteAuditStore {
  const db = new WebsiteDb(options);
  return {
    async add(audit) {
      const valid = WebsiteAuditSchema.parse(audit);
      await db.transaction('rw', db.audits, async () => {
        await db.audits.put(valid);
        const all = (await db.audits.toArray()).sort(newestFirst);
        const extra = all.slice(MAX_WEBSITE_HISTORY).map((a) => a.id);
        if (extra.length > 0) await db.audits.bulkDelete(extra);
      });
    },
    get: (id) => db.audits.get(id),
    async list() {
      return (await db.audits.toArray()).sort(newestFirst);
    },
    async delete(id) {
      await db.audits.delete(id);
    },
    async clear() {
      await db.audits.clear();
    },
  };
}

/** In-memory store with the same rules (tests). */
export function createMemoryWebsiteAuditStore(): WebsiteAuditStore {
  let items: WebsiteAudit[] = [];
  return {
    async add(audit) {
      const valid = WebsiteAuditSchema.parse(audit);
      items = [valid, ...items.filter((a) => a.id !== valid.id)]
        .sort(newestFirst)
        .slice(0, MAX_WEBSITE_HISTORY);
    },
    async get(id) {
      return structuredClone(items.find((a) => a.id === id));
    },
    async list() {
      return structuredClone(items);
    },
    async delete(id) {
      items = items.filter((a) => a.id !== id);
    },
    async clear() {
      items = [];
    },
  };
}

/**
 * The exported file: what was read from the user's own website plus the
 * profile's name, address and phone. Every other profile field (category,
 * city, neighborhood, hours) is left out, including where a check quoted it.
 */
export function buildWebsiteExport(audit: WebsiteAudit, now: number): WebsiteExport {
  const { profile, checks, ...rest } = audit;
  return WebsiteExportSchema.parse({
    format: WEBSITE_EXPORT_FORMAT,
    version: 1,
    exportedAt: now,
    audit: {
      ...rest,
      profile: {
        name: profile.name,
        ...(profile.address ? { address: profile.address } : {}),
        ...(profile.phone ? { phone: profile.phone } : {}),
      },
      checks: checks.map(({ expected, ...c }) =>
        expected !== undefined && (c.group === 'nap' || c.id.startsWith('schema.'))
          ? { ...c, expected }
          : c,
      ),
    },
  });
}

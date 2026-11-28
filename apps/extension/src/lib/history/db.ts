import Dexie, { type DexieOptions, type Table } from 'dexie';
import type { GeogridJob, JobStatus } from '../messaging/geogrid-messages';
import { keywordKey, placeKey, type ScanRecord } from './schema';

/**
 * Local history in the extension origin's IndexedDB: its own database,
 * separate from the key vault. `scans` are finished geogrid scans (one per
 * keyword); `jobs` are runs in progress, persisted so a scan finishes even
 * if the side panel closes or the service worker restarts.
 */

export const HISTORY_DB_NAME = 'gbp-history';

const FACET_INDEX = '[createdAt+placeKey+keywordKey+scan.place.name+scan.keyword]';

interface ScanRow {
  id: string;
  createdAt: number;
  placeKey: string;
  keywordKey: string;
  scan: ScanRecord;
}

class HistoryDb extends Dexie {
  scans!: Table<ScanRow, string>;
  jobs!: Table<GeogridJob, string>;

  constructor(options?: DexieOptions) {
    super(HISTORY_DB_NAME, options);
    this.version(1).stores({
      scans: 'id, createdAt, placeKey, keywordKey, [placeKey+keywordKey]',
      jobs: 'id, status, createdAt',
    });
    // Adds one index; rows are untouched. Its keys alone hold what the filter
    // lists need, so they are built without reading any scan.
    this.version(2).stores({
      scans: `id, createdAt, placeKey, keywordKey, [placeKey+keywordKey], ${FACET_INDEX}`,
    });
  }
}

export interface ScanFilter {
  placeKey?: string;
  keywordKey?: string;
}

/** Every place and keyword that has a saved scan, most recently scanned first. */
export interface ScanFacets {
  places: Array<{ key: string; name: string }>;
  keywords: Array<{ key: string; keyword: string }>;
}

/** Same order as `listScans`. */
const newestScanFirst = (a: { createdAt: number; id: string }, b: typeof a) =>
  b.createdAt - a.createdAt || a.id.localeCompare(b.id);

/** Facets of scans already in memory (stores without `listFacets`). */
export function facetsOf(scans: readonly ScanRecord[]): ScanFacets {
  return buildFacets(
    scans.map((s) => ({
      id: s.id,
      createdAt: s.createdAt,
      placeKey: placeKey(s.place),
      keywordKey: keywordKey(s.keyword),
      placeName: s.place.name,
      keyword: s.keyword,
    })),
  );
}

function buildFacets(
  entries: Array<{
    id: string;
    createdAt: number;
    placeKey: string;
    keywordKey: string;
    placeName: string;
    keyword: string;
  }>,
): ScanFacets {
  const facets: ScanFacets = { places: [], keywords: [] };
  const seenPlaces = new Set<string>();
  const seenKeywords = new Set<string>();
  for (const e of [...entries].sort(newestScanFirst)) {
    if (!seenPlaces.has(e.placeKey)) {
      seenPlaces.add(e.placeKey);
      facets.places.push({ key: e.placeKey, name: e.placeName });
    }
    if (!seenKeywords.has(e.keywordKey)) {
      seenKeywords.add(e.keywordKey);
      facets.keywords.push({ key: e.keywordKey, keyword: e.keyword });
    }
  }
  return facets;
}

export interface HistoryStore {
  putScans(scans: readonly ScanRecord[]): Promise<void>;
  getScan(id: string): Promise<ScanRecord | undefined>;
  /** The scans found, in the order of `ids`; unknown ids are skipped. */
  getScans?(ids: readonly string[]): Promise<ScanRecord[]>;
  /** Newest first. */
  listScans(filter?: ScanFilter): Promise<ScanRecord[]>;
  /** Places and keywords of every saved scan, without reading the scans. */
  listFacets?(): Promise<ScanFacets>;
  deleteScan(id: string): Promise<void>;
  clearScans(): Promise<void>;
  putJob(job: GeogridJob): Promise<void>;
  getJob(id: string): Promise<GeogridJob | undefined>;
  /** Newest first; `limit` keeps only that many. */
  listJobs(statuses?: readonly JobStatus[], limit?: number): Promise<GeogridJob[]>;
  deleteJob(id: string): Promise<void>;
}

const toRow = (scan: ScanRecord): ScanRow => ({
  id: scan.id,
  createdAt: scan.createdAt,
  placeKey: placeKey(scan.place),
  keywordKey: keywordKey(scan.keyword),
  scan,
});

/** `options` lets tests pass fake-indexeddb; the service worker uses the real IndexedDB. */
export function createHistoryStore(options?: DexieOptions): HistoryStore {
  const db = new HistoryDb(options);
  return {
    async putScans(scans) {
      await db.scans.bulkPut(scans.map(toRow));
    },
    async getScan(id) {
      return (await db.scans.get(id))?.scan;
    },
    async getScans(ids) {
      const rows = await db.scans.bulkGet([...ids]);
      return rows.flatMap((r) => (r ? [r.scan] : []));
    },
    async listScans(filter = {}) {
      let rows: ScanRow[];
      if (filter.placeKey && filter.keywordKey) {
        rows = await db.scans
          .where('[placeKey+keywordKey]')
          .equals([filter.placeKey, filter.keywordKey])
          .toArray();
      } else if (filter.placeKey) {
        rows = await db.scans.where('placeKey').equals(filter.placeKey).toArray();
      } else if (filter.keywordKey) {
        rows = await db.scans.where('keywordKey').equals(filter.keywordKey).toArray();
      } else {
        rows = await db.scans.toArray();
      }
      return rows.sort(newestScanFirst).map((r) => r.scan);
    },
    async listFacets() {
      const entries: Parameters<typeof buildFacets>[0] = [];
      // Keys only: no scan (with all its points) is read.
      await db.scans.orderBy(FACET_INDEX).eachKey((key, cursor) => {
        const [createdAt, place, kw, placeName, keyword] = key as unknown as [
          number,
          string,
          string,
          string,
          string,
        ];
        entries.push({
          id: cursor.primaryKey as string,
          createdAt,
          placeKey: place,
          keywordKey: kw,
          placeName,
          keyword,
        });
      });
      return buildFacets(entries);
    },
    async deleteScan(id) {
      await db.scans.delete(id);
    },
    async clearScans() {
      await db.scans.clear();
    },
    async putJob(job) {
      await db.jobs.put(job);
    },
    async getJob(id) {
      return db.jobs.get(id);
    },
    async listJobs(statuses, limit) {
      if (limit !== undefined) {
        // Walks the newest jobs and stops at `limit`, instead of reading every job.
        const newest = db.jobs.orderBy('createdAt').reverse();
        const wanted = statuses ? newest.filter((j) => statuses.includes(j.status)) : newest;
        return wanted.limit(Math.max(0, limit)).toArray();
      }
      const rows = statuses
        ? await db.jobs
            .where('status')
            .anyOf([...statuses])
            .toArray()
        : await db.jobs.toArray();
      return rows.sort((a, b) => b.createdAt - a.createdAt);
    },
    async deleteJob(id) {
      await db.jobs.delete(id);
    },
  };
}

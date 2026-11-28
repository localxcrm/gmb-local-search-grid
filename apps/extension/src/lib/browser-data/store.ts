import { mergePosts, mergeReviews } from '@gbp/maps-parser';
import type { CollectKind, PostItem, ReviewItem } from '@gbp/shared';
import Dexie, { type DexieOptions, type Table } from 'dexie';
import {
  MAX_SNAPSHOTS,
  MAX_STORED_POSTS,
  MAX_STORED_REVIEWS,
  snapshotSummary,
  type Snapshot,
  type SnapshotSummary,
} from '../messaging/browser-data-messages';

/**
 * Storage of the reviews and updates read in the browser, in its own
 * IndexedDB database of the extension origin (only the service worker opens
 * it). `reviews`/`posts` hold what each tab loaded, one row per item, so a
 * "Load all" of thousands of reviews never rewrites a big blob nor touches
 * the storage.session quota. `snapshots` are the sets the user saved.
 */

export const BROWSER_DATA_DB_NAME = 'gbp-browser-data';

export interface SnapshotFilter {
  kind?: CollectKind;
  placeKey?: string;
}

export interface BrowserDataStore {
  /** Merges reviews into the tab's set (by id); returns the new total. */
  addReviews(tabId: number, reviews: readonly ReviewItem[]): Promise<number>;
  /** Merges updates into the tab's set; returns the new total. */
  addPosts(tabId: number, posts: readonly PostItem[]): Promise<number>;
  /** In the order they were first seen. */
  reviews(tabId: number): Promise<ReviewItem[]>;
  posts(tabId: number): Promise<PostItem[]>;
  clearTab(tabId: number): Promise<void>;
  /** Drops what every tab loaded (tab ids do not survive a browser restart). */
  clearTabs(): Promise<void>;
  putSnapshot(snapshot: Snapshot): Promise<void>;
  getSnapshot(id: string): Promise<Snapshot | undefined>;
  /** Newest first, without items. */
  listSnapshots(filter?: SnapshotFilter): Promise<SnapshotSummary[]>;
  deleteSnapshot(id: string): Promise<void>;
}

function postKey(p: PostItem): string {
  return p.id ?? `${p.date ?? ''}|${(p.text ?? '').slice(0, 80)}`;
}

const newestFirst = (a: SnapshotSummary, b: SnapshotSummary) => b.savedAt - a.savedAt;

interface ReviewRow {
  tabId: number;
  id: string;
  seq: number;
  item: ReviewItem;
}
interface PostRow {
  tabId: number;
  key: string;
  seq: number;
  item: PostItem;
}

class BrowserDataDb extends Dexie {
  reviews!: Table<ReviewRow, [number, string]>;
  posts!: Table<PostRow, [number, string]>;
  snapshots!: Table<Snapshot, string>;

  constructor(options?: DexieOptions) {
    super(BROWSER_DATA_DB_NAME, options);
    this.version(1).stores({
      reviews: '[tabId+id], tabId',
      posts: '[tabId+key], tabId',
      snapshots: 'id, kind, placeKey, savedAt',
    });
  }
}

export function createBrowserDataStore(options?: DexieOptions): BrowserDataStore {
  const db = new BrowserDataDb(options);
  const bySeq = <T extends { seq: number }>(rows: T[]) => rows.sort((a, b) => a.seq - b.seq);

  return {
    addReviews(tabId, reviews) {
      return db.transaction('rw', db.reviews, async () => {
        let total = await db.reviews.where('tabId').equals(tabId).count();
        if (reviews.length === 0) return total;
        const incoming = mergeReviews(reviews);
        const known = await db.reviews.bulkGet(incoming.map((r) => [tabId, r.id]));
        const rows: ReviewRow[] = [];
        incoming.forEach((review, i) => {
          const row = known[i];
          if (row) {
            const [merged] = mergeReviews([row.item], [review]);
            if (merged) rows.push({ ...row, item: merged });
          } else if (total < MAX_STORED_REVIEWS) {
            rows.push({ tabId, id: review.id, seq: total++, item: review });
          }
        });
        await db.reviews.bulkPut(rows);
        return total;
      });
    },
    addPosts(tabId, posts) {
      return db.transaction('rw', db.posts, async () => {
        let total = await db.posts.where('tabId').equals(tabId).count();
        const incoming = mergePosts(posts);
        if (incoming.length === 0) return total;
        const known = await db.posts.bulkGet(incoming.map((p) => [tabId, postKey(p)]));
        const rows: PostRow[] = [];
        incoming.forEach((post, i) => {
          if (!known[i] && total < MAX_STORED_POSTS) {
            rows.push({ tabId, key: postKey(post), seq: total++, item: post });
          }
        });
        await db.posts.bulkPut(rows);
        return total;
      });
    },
    async reviews(tabId) {
      return bySeq(await db.reviews.where('tabId').equals(tabId).toArray()).map((r) => r.item);
    },
    async posts(tabId) {
      return bySeq(await db.posts.where('tabId').equals(tabId).toArray()).map((r) => r.item);
    },
    async clearTab(tabId) {
      await db.transaction('rw', db.reviews, db.posts, async () => {
        await db.reviews.where('tabId').equals(tabId).delete();
        await db.posts.where('tabId').equals(tabId).delete();
      });
    },
    async clearTabs() {
      await db.transaction('rw', db.reviews, db.posts, async () => {
        await db.reviews.clear();
        await db.posts.clear();
      });
    },
    async putSnapshot(snapshot) {
      await db.snapshots.put(snapshot);
      const extra = (await db.snapshots.count()) - MAX_SNAPSHOTS;
      if (extra > 0) {
        const oldest = await db.snapshots.orderBy('savedAt').limit(extra).primaryKeys();
        await db.snapshots.bulkDelete(oldest);
      }
    },
    async getSnapshot(id) {
      return db.snapshots.get(id);
    },
    async listSnapshots(filter = {}) {
      // A snapshot carries all its items: read only the rows an index selects.
      const { kind, placeKey } = filter;
      let rows: Snapshot[];
      if (placeKey) {
        const ofPlace = db.snapshots.where('placeKey').equals(placeKey);
        rows = await (kind ? ofPlace.and((s) => s.kind === kind) : ofPlace).toArray();
      } else if (kind) {
        rows = await db.snapshots.where('kind').equals(kind).toArray();
      } else {
        rows = await db.snapshots.toArray();
      }
      return rows.map(snapshotSummary).sort(newestFirst);
    },
    async deleteSnapshot(id) {
      await db.snapshots.delete(id);
    },
  };
}

/** Same contract in memory (tests, and the default when no database is given). */
export function createMemoryBrowserDataStore(): BrowserDataStore & {
  snapshots: Map<string, Snapshot>;
} {
  const reviews = new Map<number, ReviewItem[]>();
  const posts = new Map<number, PostItem[]>();
  const snapshots = new Map<string, Snapshot>();
  return {
    snapshots,
    async addReviews(tabId, incoming) {
      const merged = mergeReviews(reviews.get(tabId) ?? [], incoming).slice(0, MAX_STORED_REVIEWS);
      reviews.set(tabId, merged);
      return merged.length;
    },
    async addPosts(tabId, incoming) {
      const merged = mergePosts(posts.get(tabId) ?? [], incoming).slice(0, MAX_STORED_POSTS);
      posts.set(tabId, merged);
      return merged.length;
    },
    async reviews(tabId) {
      return structuredClone(reviews.get(tabId) ?? []);
    },
    async posts(tabId) {
      return structuredClone(posts.get(tabId) ?? []);
    },
    async clearTab(tabId) {
      reviews.delete(tabId);
      posts.delete(tabId);
    },
    async clearTabs() {
      reviews.clear();
      posts.clear();
    },
    async putSnapshot(snapshot) {
      snapshots.set(snapshot.id, structuredClone(snapshot));
      const extra = snapshots.size - MAX_SNAPSHOTS;
      if (extra > 0) {
        const oldest = [...snapshots.values()].sort((a, b) => a.savedAt - b.savedAt);
        for (const s of oldest.slice(0, extra)) snapshots.delete(s.id);
      }
    },
    async getSnapshot(id) {
      const s = snapshots.get(id);
      return s && structuredClone(s);
    },
    async listSnapshots(filter = {}) {
      return [...snapshots.values()]
        .filter((s) => !filter.kind || s.kind === filter.kind)
        .filter((s) => !filter.placeKey || s.placeKey === filter.placeKey)
        .map(snapshotSummary)
        .sort(newestFirst);
    },
    async deleteSnapshot(id) {
      snapshots.delete(id);
    },
  };
}

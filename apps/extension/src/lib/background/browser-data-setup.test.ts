import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import type { BackgroundToContentMessage, PlaceDetails, ReviewItem } from '@gbp/shared';
import { describe, expect, it, vi } from 'vitest';
import { createStorageArea } from '@/test/chrome-mock';
import {
  BOM,
  POST_COLUMNS,
  REVIEW_COLUMNS,
  csvCell,
  postsToCsv,
  reviewsToCsv,
} from '../browser-data/export';
import { createBrowserDataStore, createMemoryBrowserDataStore } from '../browser-data/store';
import {
  BROWSER_EXPORT_FORMAT,
  BrowserDataExportFileSchema,
  COLLECT_STALE_MS,
  LoadedMetaSchema,
  type BrowserDataExport,
  type LoadedStatus,
  type Snapshot,
  type SnapshotSummary,
} from '../messaging/browser-data-messages';
import { createBrowserDataModule } from './browser-data-setup';

const URL_A = 'https://www.google.com/maps/place/Padaria+Lua/data=!4m6!3m5!1s0x1:0x2a';
const URL_B = 'https://www.google.com/maps/place/Outro+Lugar/data=!4m6!3m5!1s0x3:0x4';
const PLACE: PlaceDetails = {
  name: 'Padaria Lua',
  primaryCategory: 'Bakery',
  categories: ['Bakery'],
  cid: '42',
  featureId: '0x1:0x2a',
  reviewCount: 881,
};

const review = (n: number, extra: Partial<ReviewItem> = {}): ReviewItem => ({
  id: `r${n}`,
  rating: 1 + (n % 5),
  date: '2026-10-01',
  dateApproximate: false,
  text: `Review text ${n}`,
  hasText: true,
  photoCount: n % 2,
  ...extra,
});

type Reply<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

function setup(
  opts: {
    active?: boolean;
    place?: PlaceDetails | null;
    limits?: { reviews: number; posts: number };
    idb?: boolean;
    tabUrl?: string;
  } = {},
) {
  const session = createStorageArea();
  let now = 1_000_000;
  let ids = 0;
  const sent: Array<{ tabId: number; message: BackgroundToContentMessage }> = [];
  const sendToTab = vi.fn(async (tabId: number, message: BackgroundToContentMessage) => {
    sent.push({ tabId, message });
  });
  const tab = {
    place: opts.place === undefined ? PLACE : opts.place,
    active: opts.active ?? true,
    url: opts.tabUrl ?? URL_A,
  };
  const store = opts.idb
    ? createBrowserDataStore({ indexedDB: new IDBFactory(), IDBKeyRange })
    : createMemoryBrowserDataStore();
  const module = createBrowserDataModule({
    session,
    store,
    now: () => now,
    newId: () => `snap${++ids}`,
    sendToTab,
    tab: async () => tab,
    limits: async () => opts.limits ?? { reviews: 2000, posts: 300 },
  });
  const send = <T = unknown>(message: Record<string, unknown>) =>
    module.pageModule.handle(module.pageModule.schema.parse(message)) as Promise<Reply<T>>;
  const data = async <T>(message: Record<string, unknown>): Promise<T> => {
    const reply = await send<T>(message);
    if (!reply.ok) throw new Error(reply.error);
    return reply.data;
  };
  return {
    module,
    session,
    store,
    sent,
    sendToTab,
    tab,
    send,
    data,
    advance: (ms: number) => (now += ms),
    progress: (
      status: 'running' | 'complete' | 'partial' | 'stopped' | 'error',
      loaded: number,
      extra: Record<string, unknown> = {},
    ) =>
      module.onCollectProgress(7, {
        type: 'collect/progress',
        url: URL_A,
        kind: 'reviews',
        status,
        loaded,
        ...extra,
      }),
  };
}

describe.each([
  ['IndexedDB', true],
  ['memory', false],
])('browser data store (%s)', (_name, idb) => {
  it('accumulates batches by id, keeps order, and merges the richer version', async () => {
    const t = setup({ idb });
    await t.module.onReviewsLoaded(7, URL_A, [
      { id: 'r1', rating: 5, date: '2026-11-04', dateApproximate: true, text: 'Cut…' },
      review(2),
    ]);
    await t.module.onReviewsLoaded(7, URL_A, [review(3), review(1, { text: 'Full text' })]);
    await t.module.onReviewsLoaded(7, URL_A, []);
    const loaded = await t.data<{ url: string; reviews: ReviewItem[] }>({
      type: 'browser-data/reviews',
      tabId: 7,
    });
    expect(loaded.url).toBe(URL_A);
    expect(loaded.reviews.map((r) => r.id)).toEqual(['r1', 'r2', 'r3']);
    expect(loaded.reviews[0]).toMatchObject({ text: 'Full text', dateApproximate: false });
    expect(await t.module.readMeta(7)).toMatchObject({ reviewCount: 3, postCount: 0 });
  });

  it('keeps thousands of reviews out of storage.session', async () => {
    const t = setup({ idb });
    for (let batch = 0; batch < 5; batch++) {
      await t.module.onReviewsLoaded(
        7,
        URL_A,
        Array.from({ length: 500 }, (_, i) => review(batch * 500 + i, { text: 'x'.repeat(1500) })),
      );
    }
    expect((await t.store.reviews(7)).length).toBe(2500);
    const record = t.session.data.get('loaded:7');
    expect(LoadedMetaSchema.parse(record).reviewCount).toBe(2500);
    // The session record is a status only: a few hundred bytes, whatever was loaded.
    expect(JSON.stringify(record).length).toBeLessThan(600);
    expect(JSON.stringify(record)).not.toContain('xxxx');
  });

  it('starts over when the tab shows another place, and forgets closed tabs', async () => {
    const t = setup({ idb });
    await t.module.onReviewsLoaded(7, URL_A, [review(1), review(2)]);
    await t.module.onPostsLoaded(7, URL_A, [
      { id: 'p1', dateApproximate: false, hasLink: false, hasMedia: true },
      { id: 'p1', dateApproximate: false, hasLink: false, hasMedia: true },
    ]);
    await t.module.onReviewsLoaded(8, URL_A, [review(9)]);
    expect(await t.module.readMeta(7)).toMatchObject({ reviewCount: 2, postCount: 1 });

    await t.module.onReviewsLoaded(7, URL_B, [review(5)]);
    expect((await t.store.reviews(7)).map((r) => r.id)).toEqual(['r5']);
    expect(await t.store.posts(7)).toEqual([]);
    expect((await t.store.reviews(8)).map((r) => r.id)).toEqual(['r9']);

    await t.module.onTabRemoved(7);
    expect(await t.store.reviews(7)).toEqual([]);
    expect(t.session.data.has('loaded:7')).toBe(false);
    await t.module.onStartup();
    expect(await t.store.reviews(8)).toEqual([]);
  });

  it('saved sets survive tabs closing and the browser restarting', async () => {
    const t = setup({ idb });
    await t.module.onReviewsLoaded(7, URL_A, [review(1), review(2)]);
    const saved = await t.data<SnapshotSummary>({
      type: 'browser-data/save',
      tabId: 7,
      kind: 'reviews',
    });
    await t.module.onTabRemoved(7);
    await t.module.onStartup();
    const snapshot = await t.data<Snapshot>({ type: 'browser-data/snapshot', id: saved.id });
    expect(snapshot.reviews?.map((r) => r.id)).toEqual(['r1', 'r2']);
  });
});

describe('"Load all" from the side panel', () => {
  it('asks the tab to collect, with the limit of the options page and the profile total', async () => {
    const t = setup({ limits: { reviews: 750, posts: 40 } });
    const status = await t.data<LoadedStatus>({
      type: 'browser-data/collect',
      tabId: 7,
      kind: 'reviews',
    });
    expect(t.sent).toEqual([
      { tabId: 7, message: { type: 'collect/start', kind: 'reviews', limit: 750, expected: 881 } },
    ]);
    expect(status).toMatchObject({
      count: 0,
      limit: 750,
      expected: 881,
      placeKey: 'cid:42',
      collect: { status: 'running', loaded: 0, expected: 881, limit: 750 },
    });
  });

  it('uses the defaults (2000 reviews, 300 updates) and clamps absurd limits', async () => {
    const defaults = setup({ limits: { reviews: NaN, posts: 0 } });
    expect(
      (
        await defaults.data<LoadedStatus>({
          type: 'browser-data/status',
          tabId: 7,
          kind: 'reviews',
        })
      ).limit,
    ).toBe(2000);
    expect(
      (await defaults.data<LoadedStatus>({ type: 'browser-data/status', tabId: 7, kind: 'posts' }))
        .limit,
    ).toBe(300);
    const huge = setup({ limits: { reviews: 9_999_999, posts: 9_999_999 } });
    await huge.send({ type: 'browser-data/collect', tabId: 7, kind: 'posts' });
    expect(huge.sent[0]?.message).toEqual({ type: 'collect/start', kind: 'posts', limit: 2000 });
  });

  it('follows the progress the tab reports until the final state', async () => {
    const t = setup();
    await t.send({ type: 'browser-data/collect', tabId: 7, kind: 'reviews' });
    await t.progress('running', 320, { expected: 881 });
    const running = await t.data<LoadedStatus>({
      type: 'browser-data/status',
      tabId: 7,
      kind: 'reviews',
    });
    expect(running.collect).toMatchObject({ status: 'running', loaded: 320, expected: 881 });
    await t.progress('complete', 881, { reason: 'all_loaded', expected: 881 });
    const done = await t.data<LoadedStatus>({
      type: 'browser-data/status',
      tabId: 7,
      kind: 'reviews',
    });
    expect(done.collect).toMatchObject({ status: 'complete', reason: 'all_loaded', loaded: 881 });
    // Updates are not affected.
    const posts = await t.data<LoadedStatus>({
      type: 'browser-data/status',
      tabId: 7,
      kind: 'posts',
    });
    expect(posts.collect).toBeNull();
  });

  it('ignores a progress report when the user started nothing', async () => {
    const t = setup();
    await t.module.onReviewsLoaded(7, URL_A, [review(1)]);
    await t.progress('running', 500);
    const status = await t.data<LoadedStatus>({
      type: 'browser-data/status',
      tabId: 7,
      kind: 'reviews',
    });
    expect(status).toMatchObject({ count: 1, collect: null });
    expect(t.sendToTab).not.toHaveBeenCalled();
  });

  it('keeps following when the tab URL is only completed after the click', async () => {
    const t = setup({ tabUrl: 'https://www.google.com/maps/place/Padaria+Lua/' });
    await t.send({ type: 'browser-data/collect', tabId: 7, kind: 'reviews' });
    await t.progress('running', 10);
    const status = await t.data<LoadedStatus>({
      type: 'browser-data/status',
      tabId: 7,
      kind: 'reviews',
    });
    expect(status.collect).toMatchObject({ status: 'running', loaded: 10 });
  });

  it('shows a collection that went silent as stopped (partial), never as running forever', async () => {
    const t = setup();
    await t.send({ type: 'browser-data/collect', tabId: 7, kind: 'reviews' });
    await t.progress('running', 40);
    t.advance(COLLECT_STALE_MS + 1);
    const status = await t.data<LoadedStatus>({
      type: 'browser-data/status',
      tabId: 7,
      kind: 'reviews',
    });
    expect(status.collect).toMatchObject({ status: 'partial', reason: 'stalled', loaded: 40 });
    // ...and a new one may then be started.
    expect((await t.send({ type: 'browser-data/collect', tabId: 7, kind: 'reviews' })).ok).toBe(
      true,
    );
  });

  it('refuses: tab turned off, no profile, one already running', async () => {
    const off = setup({ active: false });
    expect(await off.send({ type: 'browser-data/collect', tabId: 7, kind: 'reviews' })).toEqual({
      ok: false,
      error: 'inactive',
    });
    const noPlace = setup({ place: null });
    expect(await noPlace.send({ type: 'browser-data/collect', tabId: 7, kind: 'reviews' })).toEqual(
      {
        ok: false,
        error: 'no_place',
      },
    );
    const search = setup({ tabUrl: 'https://www.google.com/maps/search/padaria/' });
    expect(await search.send({ type: 'browser-data/collect', tabId: 7, kind: 'reviews' })).toEqual({
      ok: false,
      error: 'no_place',
    });
    for (const t of [off, noPlace, search]) expect(t.sendToTab).not.toHaveBeenCalled();

    const busy = setup();
    await busy.send({ type: 'browser-data/collect', tabId: 7, kind: 'reviews' });
    expect(await busy.send({ type: 'browser-data/collect', tabId: 7, kind: 'posts' })).toEqual({
      ok: false,
      error: 'busy',
    });
    expect(busy.sendToTab).toHaveBeenCalledOnce();
  });

  it('says so when the tab cannot be reached', async () => {
    const t = setup();
    t.sendToTab.mockRejectedValueOnce(new Error('Receiving end does not exist'));
    expect(await t.send({ type: 'browser-data/collect', tabId: 7, kind: 'reviews' })).toEqual({
      ok: false,
      error: 'tab_unreachable',
    });
    const status = await t.data<LoadedStatus>({
      type: 'browser-data/status',
      tabId: 7,
      kind: 'reviews',
    });
    expect(status.collect).toMatchObject({ status: 'error', reason: 'failed' });
  });

  it('forwards Cancel to the tab', async () => {
    const t = setup();
    await t.send({ type: 'browser-data/collect', tabId: 7, kind: 'reviews' });
    await t.send({ type: 'browser-data/cancel', tabId: 7, kind: 'reviews' });
    expect(t.sent.at(-1)).toEqual({
      tabId: 7,
      message: { type: 'collect/cancel', kind: 'reviews' },
    });
    await t.progress('stopped', 30, { reason: 'cancelled' });
    const status = await t.data<LoadedStatus>({
      type: 'browser-data/status',
      tabId: 7,
      kind: 'reviews',
    });
    expect(status.collect).toMatchObject({ status: 'stopped', reason: 'cancelled', loaded: 30 });
  });
});

describe('saving to the local history and exporting', () => {
  async function loaded() {
    const t = setup();
    await t.module.onReviewsLoaded(7, URL_A, [
      review(1, {
        text: 'Ótimo pão, "muito" bom,\nvoltarei',
        localGuide: true,
        authorReviewCount: 12,
        ownerResponse: { text: 'Obrigado!', date: '2026-10-02', dateApproximate: false },
      }),
      review(2, { text: undefined, hasText: false }),
      review(3, { text: '=HYPERLINK("https://evil.example","click")' }),
    ]);
    await t.module.onPostsLoaded(7, URL_A, [
      {
        id: 'p1',
        date: '2026-11-01',
        dateApproximate: false,
        text: 'Novidade',
        hasLink: true,
        hasMedia: false,
        ctaType: 'book',
      },
    ]);
    return t;
  }

  it('saves a set with its place, count and mean rating, and lists sets per place over time', async () => {
    const t = await loaded();
    await t.send({ type: 'browser-data/collect', tabId: 7, kind: 'reviews' });
    await t.progress('complete', 3, { reason: 'no_more_pages' });
    const first = await t.data<SnapshotSummary>({
      type: 'browser-data/save',
      tabId: 7,
      kind: 'reviews',
    });
    expect(first).toEqual({
      id: 'snap1',
      kind: 'reviews',
      savedAt: 1_000_000,
      place: { name: 'Padaria Lua', cid: '42', featureId: '0x1:0x2a' },
      placeKey: 'cid:42',
      url: URL_A,
      count: 3,
      expected: 881,
      status: 'complete',
      avgRating: 3,
    });
    t.advance(86_400_000);
    await t.module.onReviewsLoaded(7, URL_A, [review(4)]);
    await t.send({ type: 'browser-data/save', tabId: 7, kind: 'reviews' });
    await t.send({ type: 'browser-data/save', tabId: 7, kind: 'posts' });

    const sets = await t.data<SnapshotSummary[]>({
      type: 'browser-data/snapshots',
      kind: 'reviews',
      placeKey: 'cid:42',
    });
    expect(sets.map((s) => [s.id, s.count])).toEqual([
      ['snap2', 4],
      ['snap1', 3],
    ]);
    expect(sets[0]).not.toHaveProperty('reviews');
    expect(
      await t.data<SnapshotSummary[]>({
        type: 'browser-data/snapshots',
        kind: 'reviews',
        placeKey: 'cid:7',
      }),
    ).toEqual([]);
    expect(
      (await t.data<SnapshotSummary[]>({ type: 'browser-data/snapshots', kind: 'posts' })).map(
        (s) => s.id,
      ),
    ).toEqual(['snap3']);

    const full = await t.data<Snapshot>({ type: 'browser-data/snapshot', id: 'snap1' });
    expect(full.reviews).toHaveLength(3);
    await t.data({ type: 'browser-data/snapshot-delete', id: 'snap1' });
    expect(await t.send({ type: 'browser-data/snapshot', id: 'snap1' })).toEqual({
      ok: false,
      error: 'not_found',
    });
  });

  it('refuses to save nothing, or without a profile', async () => {
    const empty = setup();
    expect(await empty.send({ type: 'browser-data/save', tabId: 7, kind: 'reviews' })).toEqual({
      ok: false,
      error: 'no_place',
    });
    const t = await loaded();
    t.tab.place = null;
    expect(await t.send({ type: 'browser-data/save', tabId: 7, kind: 'reviews' })).toEqual({
      ok: false,
      error: 'no_place',
    });
  });

  it('exports reviews as CSV: fixed columns, quoting, no formula injection, no author identity', async () => {
    const t = await loaded();
    const file = await t.data<BrowserDataExport>({
      type: 'browser-data/export',
      kind: 'reviews',
      format: 'csv',
      tabId: 7,
    });
    expect(file.fileName).toBe('reviews-padaria-lua-1970-01-01.csv');
    expect(file.mime).toBe('text/csv;charset=utf-8');
    const lines = file.text.replace(BOM, '').split('\r\n');
    expect(lines[0]).toBe(REVIEW_COLUMNS.join(','));
    expect(lines[0]).toBe(
      'id,rating,date,date_approximate,text,has_text,photo_count,local_guide,author_review_count,owner_response_text,owner_response_date',
    );
    // A line break inside a text stays inside its quoted cell.
    expect(lines[1]).toBe(
      'r1,2,2026-10-01,false,"Ótimo pão, ""muito"" bom,\nvoltarei",true,1,true,12,Obrigado!,2026-10-02',
    );
    expect(lines[2]).toBe('r2,3,2026-10-01,false,,false,0,,,,');
    // A text starting with "=" is neutralized for spreadsheets.
    expect(lines[3]).toContain(`"'=HYPERLINK(""https://evil.example"",""click"")"`);
    expect(lines).toHaveLength(5);
    // The only author-related columns are a flag and a count, never an identity.
    expect(REVIEW_COLUMNS.filter((c) => /author|guide|name|url/.test(c))).toEqual([
      'local_guide',
      'author_review_count',
    ]);
  });

  it('exports JSON through a strict schema and updates as CSV', async () => {
    const t = await loaded();
    const json = await t.data<BrowserDataExport>({
      type: 'browser-data/export',
      kind: 'reviews',
      format: 'json',
      tabId: 7,
    });
    expect(json.fileName).toMatch(/^reviews-padaria-lua-.*\.json$/);
    const parsed = BrowserDataExportFileSchema.parse(JSON.parse(json.text));
    expect(parsed).toMatchObject({
      format: BROWSER_EXPORT_FORMAT,
      version: 1,
      source: 'browser',
      kind: 'reviews',
      place: { name: 'Padaria Lua', cid: '42' },
      url: URL_A,
      count: 3,
    });
    expect(parsed.reviews?.map((r) => r.id)).toEqual(['r1', 'r2', 'r3']);
    expect(parsed.posts).toBeUndefined();

    const posts = await t.data<BrowserDataExport>({
      type: 'browser-data/export',
      kind: 'posts',
      format: 'csv',
      tabId: 7,
    });
    expect(posts.text.replace(BOM, '').split('\r\n').slice(0, 2)).toEqual([
      POST_COLUMNS.join(','),
      'p1,2026-11-01,false,Novidade,true,false,book',
    ]);
  });

  it('exports a saved set, and refuses when there is nothing or the kind is wrong', async () => {
    const t = await loaded();
    const saved = await t.data<SnapshotSummary>({
      type: 'browser-data/save',
      tabId: 7,
      kind: 'reviews',
    });
    await t.module.onTabRemoved(7);
    const file = await t.data<BrowserDataExport>({
      type: 'browser-data/export',
      kind: 'reviews',
      format: 'json',
      snapshotId: saved.id,
    });
    expect(JSON.parse(file.text)).toMatchObject({ count: 3, savedAt: saved.savedAt });
    expect(
      await t.send({
        type: 'browser-data/export',
        kind: 'posts',
        format: 'csv',
        snapshotId: saved.id,
      }),
    ).toEqual({ ok: false, error: 'not_found' });
    expect(
      await t.send({ type: 'browser-data/export', kind: 'reviews', format: 'csv', tabId: 7 }),
    ).toEqual({ ok: false, error: 'nothing_loaded' });
    expect(await t.send({ type: 'browser-data/export', kind: 'reviews', format: 'csv' })).toEqual({
      ok: false,
      error: 'invalid_message',
    });
  });

  it('an author name or photo cannot reach an export, whatever a content script sends', async () => {
    const t = setup();
    const dirty = {
      ...review(1),
      authorName: 'Someone Real',
      authorPhoto: 'https://lh3.example.invalid/p.jpg',
      authorUrl: 'https://www.google.com/maps/contrib/123',
    } as ReviewItem;
    // The router validates with the shared schema, which strips unknown keys...
    const { ReviewItemSchema } = await import('@gbp/shared');
    await t.module.onReviewsLoaded(7, URL_A, [ReviewItemSchema.parse(dirty)]);
    for (const format of ['csv', 'json'] as const) {
      const file = await t.data<BrowserDataExport>({
        type: 'browser-data/export',
        kind: 'reviews',
        format,
        tabId: 7,
      });
      expect(file.text).not.toMatch(/Someone Real|p\.jpg|contrib/);
    }
    // ...and even an item that skipped the router fails the strict export schema.
    await t.module.onReviewsLoaded(8, URL_A, []);
    await t.store.addReviews(8, [dirty]);
    expect(
      await t.send({ type: 'browser-data/export', kind: 'reviews', format: 'json', tabId: 8 }),
    ).toEqual({ ok: false, error: 'invalid_data' });
    const csv = await t.data<BrowserDataExport>({
      type: 'browser-data/export',
      kind: 'reviews',
      format: 'csv',
      tabId: 8,
    });
    expect(csv.text).not.toMatch(/Someone Real|p\.jpg|contrib/);
  });
});

describe('CSV cells', () => {
  it('quotes and neutralizes', () => {
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(3)).toBe('3');
    expect(csvCell(false)).toBe('false');
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    for (const start of ['=', '+', '-', '@']) expect(csvCell(`${start}1`)).toBe(`'${start}1`);
    expect(reviewsToCsv([])).toBe(`${BOM}${REVIEW_COLUMNS.join(',')}\r\n`);
    expect(postsToCsv([])).toBe(`${BOM}${POST_COLUMNS.join(',')}\r\n`);
  });
});

import {
  MAX_COLLECT_POSTS,
  MAX_COLLECT_REVIEWS,
  type BackgroundToContentMessage,
  type CollectKind,
  type CollectProgressMessage,
  type MessageResponse,
  type PlaceDetails,
  type PostItem,
  type ReviewItem,
} from '@gbp/shared';
import { buildExport } from '../browser-data/export';
import { createMemoryBrowserDataStore, type BrowserDataStore } from '../browser-data/store';
import {
  BrowserDataRequestSchema,
  COLLECT_STALE_MS,
  DEFAULT_COLLECT_POSTS,
  DEFAULT_COLLECT_REVIEWS,
  LoadedMetaSchema,
  SnapshotSchema,
  loadedDataKey,
  snapshotPlaceKey,
  snapshotSummary,
  type BrowserDataRequest,
  type CollectState,
  type LoadedMeta,
  type LoadedStatus,
  type Snapshot,
  type SnapshotPlace,
} from '../messaging/browser-data-messages';
import type { StorageAreaLike } from '../platform';
import { detectPageKind, routeKey } from '../urls';
import { definePageModule } from './modules';

export interface BrowserDataSetupDeps {
  /** storage.session: the small per-tab status record (trusted contexts only). */
  session: StorageAreaLike;
  /** Items and saved sets. Default: in memory (tests). */
  store?: BrowserDataStore;
  now: () => number;
  newId?: () => string;
  /** Delivers a message to the tab's content script. */
  sendToTab?: (tabId: number, message: BackgroundToContentMessage) => Promise<unknown>;
  /** Profile the tab shows, its URL, and whether its content script may run. */
  tab?: (tabId: number) => Promise<{ place: PlaceDetails | null; active: boolean; url?: string }>;
  /** "Load all" limits chosen on the options page. */
  limits?: () => Promise<{ reviews: number; posts: number }>;
}

function ok<T>(data: T): MessageResponse<T> {
  return { ok: true, data };
}
const fail = (error: string): MessageResponse<never> => ({ ok: false, error });

function placeOf(place: PlaceDetails | null): SnapshotPlace | null {
  if (!place) return null;
  return {
    name: place.name.slice(0, 300),
    ...(place.placeId ? { placeId: place.placeId } : {}),
    ...(place.cid ? { cid: place.cid } : {}),
    ...(place.featureId ? { featureId: place.featureId } : {}),
  };
}

const clamp = (value: number, max: number, fallback: number) =>
  Number.isInteger(value) && value >= 1 ? Math.min(value, max) : fallback;

/**
 * Accumulates the reviews and updates a tab reported for the place it shows
 * (what the user scrolled to, or everything after a "Load all" the user
 * started), serves them to the side panel, and lets the user save a set to
 * the local history and export it. Nothing here talks to any server.
 */
export function createBrowserDataModule(deps: BrowserDataSetupDeps) {
  const store = deps.store ?? createMemoryBrowserDataStore();
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const queues = new Map<number, Promise<unknown>>();
  /** Collections just started from the side panel, until the tab's first report. */
  const started = new Map<number, { kind: CollectKind; state: CollectState }>();

  async function readMeta(tabId: number): Promise<LoadedMeta | null> {
    const key = loadedDataKey(tabId);
    const parsed = LoadedMetaSchema.safeParse((await deps.session.get(key))[key]);
    return parsed.success ? parsed.data : null;
  }

  const emptyMeta = (url: string): LoadedMeta => ({
    route: routeKey(url),
    url,
    reviewCount: 0,
    postCount: 0,
    collect: {},
    updatedAt: deps.now(),
  });

  /** Serialized read-modify-write of a tab's record; a new route starts over. */
  function update(tabId: number, url: string, mutate: (meta: LoadedMeta) => Promise<LoadedMeta>) {
    const previous = queues.get(tabId) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(async () => {
        let meta = await readMeta(tabId);
        if (!meta || meta.route !== routeKey(url)) {
          await store.clearTab(tabId);
          meta = emptyMeta(url);
        }
        const value = LoadedMetaSchema.parse({
          ...(await mutate(meta)),
          url,
          updatedAt: deps.now(),
        });
        await deps.session.set({ [loadedDataKey(tabId)]: value });
      });
    queues.set(tabId, next);
    void next.finally(() => {
      if (queues.get(tabId) === next) queues.delete(tabId);
    });
    return next;
  }

  function onReviewsLoaded(tabId: number, url: string, reviews: readonly ReviewItem[]) {
    return update(tabId, url, async (meta) => ({
      ...meta,
      reviewCount: await store.addReviews(tabId, reviews),
    }));
  }

  function onPostsLoaded(tabId: number, url: string, posts: readonly PostItem[]) {
    return update(tabId, url, async (meta) => ({
      ...meta,
      postCount: await store.addPosts(tabId, posts),
    }));
  }

  /** Progress of a "Load all" reported by the tab's content script. */
  function onCollectProgress(tabId: number, progress: CollectProgressMessage) {
    return update(tabId, progress.url, async (meta) => {
      // A report can only continue a collection the user started from the side panel
      // (the record may have been reset if the tab's URL was completed meanwhile).
      const pending = started.get(tabId);
      const previous =
        meta.collect[progress.kind] ??
        (pending?.kind === progress.kind ? pending.state : undefined);
      if (!previous) return meta;
      if (progress.status !== 'running') started.delete(tabId);
      const state: CollectState = {
        ...previous,
        status: progress.status,
        loaded: progress.loaded,
        updatedAt: deps.now(),
        ...(progress.expected !== undefined ? { expected: progress.expected } : {}),
      };
      if (progress.reason) state.reason = progress.reason;
      else delete state.reason;
      return { ...meta, collect: { ...meta.collect, [progress.kind]: state } };
    });
  }

  async function onTabRemoved(tabId: number): Promise<void> {
    started.delete(tabId);
    await deps.session.remove(loadedDataKey(tabId));
    await store.clearTab(tabId);
  }

  /** Tab ids are per browser session: nothing loaded by a tab survives a restart. */
  async function onStartup(): Promise<void> {
    await store.clearTabs();
  }

  async function limitOf(kind: CollectKind): Promise<number> {
    const limits = await deps.limits?.().catch(() => undefined);
    return kind === 'reviews'
      ? clamp(limits?.reviews ?? NaN, MAX_COLLECT_REVIEWS, DEFAULT_COLLECT_REVIEWS)
      : clamp(limits?.posts ?? NaN, MAX_COLLECT_POSTS, DEFAULT_COLLECT_POSTS);
  }

  /** A "running" state that went silent (tab closed, reloaded...) is shown as stopped. */
  function settled(state: CollectState | undefined): CollectState | null {
    if (!state) return null;
    if (state.status === 'running' && deps.now() - state.updatedAt > COLLECT_STALE_MS) {
      return { ...state, status: 'partial', reason: 'stalled' };
    }
    return state;
  }

  async function status(tabId: number, kind: CollectKind): Promise<LoadedStatus> {
    const meta = await readMeta(tabId);
    const tab = await deps.tab?.(tabId).catch(() => undefined);
    const place = placeOf(tab?.place ?? null);
    const expected = kind === 'reviews' ? (tab?.place?.reviewCount ?? null) : null;
    return {
      url: meta?.url ?? null,
      count: kind === 'reviews' ? (meta?.reviewCount ?? 0) : (meta?.postCount ?? 0),
      collect: settled(meta?.collect[kind]),
      limit: await limitOf(kind),
      expected,
      placeKey: place ? snapshotPlaceKey(place) : null,
    };
  }

  /** "Load all": only ever reached from a click in one of our extension pages. */
  async function collect(tabId: number, kind: CollectKind): Promise<MessageResponse<unknown>> {
    if (!deps.sendToTab || !deps.tab) return fail('unavailable');
    const tab = await deps.tab(tabId);
    if (!tab.active) return fail('inactive');
    const place = tab.place;
    const meta = await readMeta(tabId);
    const pageUrl = tab.url ?? meta?.url;
    if (!place || !pageUrl || detectPageKind(pageUrl) !== 'maps_place') return fail('no_place');
    const running = (['reviews', 'posts'] as const).some(
      (k) => settled(meta?.collect[k])?.status === 'running',
    );
    if (running) return fail('busy');

    const limit = await limitOf(kind);
    const expected = kind === 'reviews' ? place.reviewCount : undefined;
    const now = deps.now();
    const state: CollectState = {
      status: 'running',
      loaded: kind === 'reviews' ? (meta?.reviewCount ?? 0) : (meta?.postCount ?? 0),
      limit,
      startedAt: now,
      updatedAt: now,
      ...(expected !== undefined ? { expected } : {}),
    };
    const write = (next: CollectState) =>
      update(tabId, pageUrl, async (m) => ({ ...m, collect: { ...m.collect, [kind]: next } }));
    await write(state);
    started.set(tabId, { kind, state });
    try {
      await deps.sendToTab(tabId, {
        type: 'collect/start',
        kind,
        limit,
        ...(expected !== undefined ? { expected } : {}),
      });
    } catch {
      started.delete(tabId);
      await write({ ...state, status: 'error', reason: 'failed' });
      return fail('tab_unreachable');
    }
    return ok(await status(tabId, kind));
  }

  async function cancel(tabId: number, kind: CollectKind): Promise<MessageResponse<unknown>> {
    await deps.sendToTab?.(tabId, { type: 'collect/cancel', kind }).catch(() => undefined);
    return ok(await status(tabId, kind));
  }

  async function save(tabId: number, kind: CollectKind): Promise<MessageResponse<unknown>> {
    const meta = await readMeta(tabId);
    const tab = await deps.tab?.(tabId).catch(() => undefined);
    const place = placeOf(tab?.place ?? null);
    if (!meta || !place) return fail('no_place');
    const reviews = kind === 'reviews' ? await store.reviews(tabId) : undefined;
    const posts = kind === 'posts' ? await store.posts(tabId) : undefined;
    const items = reviews ?? posts ?? [];
    if (items.length === 0) return fail('nothing_loaded');
    const state = settled(meta.collect[kind]);
    const expected = kind === 'reviews' ? tab?.place?.reviewCount : undefined;
    const snapshot: Snapshot = SnapshotSchema.parse({
      id: newId(),
      kind,
      savedAt: deps.now(),
      place,
      placeKey: snapshotPlaceKey(place),
      url: meta.url,
      count: items.length,
      ...(expected !== undefined ? { expected } : {}),
      ...(state && state.status !== 'running' ? { status: state.status } : {}),
      ...(reviews && reviews.length > 0
        ? {
            avgRating:
              Math.round((reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length) * 100) /
              100,
          }
        : {}),
      ...(reviews ? { reviews } : {}),
      ...(posts ? { posts } : {}),
    });
    await store.putSnapshot(snapshot);
    return ok(snapshotSummary(snapshot));
  }

  async function exportData(
    msg: Extract<BrowserDataRequest, { type: 'browser-data/export' }>,
  ): Promise<MessageResponse<unknown>> {
    try {
      return await buildExportReply(msg);
    } catch {
      // The strict export schema refused an item (a field that is not on the allowlist).
      return fail('invalid_data');
    }
  }

  async function buildExportReply(
    msg: Extract<BrowserDataRequest, { type: 'browser-data/export' }>,
  ): Promise<MessageResponse<unknown>> {
    const { kind, format } = msg;
    if (msg.snapshotId !== undefined) {
      const snapshot = await store.getSnapshot(msg.snapshotId);
      if (!snapshot || snapshot.kind !== kind) return fail('not_found');
      return ok(
        buildExport({
          kind,
          format,
          place: snapshot.place,
          url: snapshot.url,
          reviews: snapshot.reviews,
          posts: snapshot.posts,
          savedAt: snapshot.savedAt,
          now: deps.now(),
        }),
      );
    }
    if (msg.tabId === undefined) return fail('invalid_message');
    const meta = await readMeta(msg.tabId);
    const tab = await deps.tab?.(msg.tabId).catch(() => undefined);
    const reviews = kind === 'reviews' ? await store.reviews(msg.tabId) : undefined;
    const posts = kind === 'posts' ? await store.posts(msg.tabId) : undefined;
    if ((reviews ?? posts ?? []).length === 0) return fail('nothing_loaded');
    return ok(
      buildExport({
        kind,
        format,
        place: placeOf(tab?.place ?? null),
        url: meta?.url ?? null,
        reviews,
        posts,
        now: deps.now(),
      }),
    );
  }

  async function handle(msg: BrowserDataRequest): Promise<MessageResponse<unknown>> {
    switch (msg.type) {
      case 'browser-data/reviews': {
        const meta = await readMeta(msg.tabId);
        return ok({ url: meta?.url ?? null, reviews: await store.reviews(msg.tabId) });
      }
      case 'browser-data/posts': {
        const meta = await readMeta(msg.tabId);
        return ok({ url: meta?.url ?? null, posts: await store.posts(msg.tabId) });
      }
      case 'browser-data/status':
        return ok(await status(msg.tabId, msg.kind));
      case 'browser-data/collect':
        return collect(msg.tabId, msg.kind);
      case 'browser-data/cancel':
        return cancel(msg.tabId, msg.kind);
      case 'browser-data/save':
        return save(msg.tabId, msg.kind);
      case 'browser-data/snapshots':
        return ok(
          await store.listSnapshots({
            kind: msg.kind,
            ...(msg.placeKey ? { placeKey: msg.placeKey } : {}),
          }),
        );
      case 'browser-data/snapshot':
      case 'browser-data/snapshot-delete': {
        const snapshot = await store.getSnapshot(msg.id);
        if (!snapshot) return fail('not_found');
        if (msg.type === 'browser-data/snapshot') return ok(snapshot);
        await store.deleteSnapshot(msg.id);
        return ok(null);
      }
      case 'browser-data/export':
        return exportData(msg);
    }
  }

  const pageModule = definePageModule({
    prefix: 'browser-data/',
    schema: BrowserDataRequestSchema,
    handle,
  });

  return {
    pageModule,
    onReviewsLoaded,
    onPostsLoaded,
    onCollectProgress,
    onTabRemoved,
    onStartup,
    readMeta,
    store,
  };
}

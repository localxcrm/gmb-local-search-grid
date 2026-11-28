import {
  DOM_REVIEW_SELECTORS,
  findProfilePanel,
  mergePosts,
  mergeReviews,
  parsePlace,
  parsePostsFromDom,
  parsePostsPage,
  parseReviewsFromDom,
  parseReviewsPage,
  parseSearchResults,
  parseSearchResultsFromAppState,
  resolveParserMap,
  responseRoots,
  reviewRank,
  type PostsPage,
  type ReviewsPage,
} from '@gbp/maps-parser';
import {
  MAX_LOADED_POSTS_PER_MESSAGE,
  MAX_LOADED_REVIEWS_PER_MESSAGE,
  ParserMapSchema,
  type PostItem,
  type ReviewItem,
  TabRuntimeStateSchema,
  type BackgroundToContentMessage,
  type CollectKind,
  type OpenListedMessage,
  type PageKind,
  type PanelView,
  type ParserMap,
  type PlaceDetails,
  type PlaceSource,
  type TabRuntimeState,
} from '@gbp/shared';
import type { BridgePayload } from '../bridge/isolated';
import { EXTENSION_NAME, LIST_BADGE_HOST_TAG, OVERLAY_HOST_TAG } from '../constants';
import { createRouteWatcher, type RouteWatcher } from '../spa/route-watcher';
import { detectPageKind, featureIdFromUrl, routeKey, samePage } from '../urls';
import { startCollection, type CollectHandle, type CollectProgress } from './collector';
import { fillFromItems, matchPlace, normalizeName, type ListItem } from './lists';
import type { ContentMessenger } from './messenger';
import { AnalyzeButtonMount, ListChips, ProfileBadgeMount } from './mounts';

/** Captured place and list responses kept in memory, newest first. */
const MAX_PAYLOADS = 12;
/** Parsed pages of reviews/updates kept in memory (10 reviews per page on Maps). */
const MAX_ITEM_GROUPS = 1000;
/** Review/update responses waiting for the parser map. */
const MAX_PENDING_ITEMS = 40;
/** Total characters of captured responses kept in memory. */
const MAX_PAYLOAD_CHARS = 20 * 1024 * 1024;
/** Largest inline script read for APP_INITIALIZATION_STATE. */
const MAX_APP_STATE_CHARS = 10 * 1024 * 1024;
const MAX_LISTED = 100;

export interface ContentControllerOptions {
  surface: 'maps' | 'search';
  win: Window & typeof globalThis;
  messenger: ContentMessenger;
  css: string;
  findListItems: (root: ParentNode) => ListItem[];
  /** Coalescing delay for analysis after payloads, mutations and navigation. */
  delayMs?: number;
  /**
   * False once this script was cut off from the extension (it was updated,
   * reloaded or turned off while the tab stayed open). The controller then
   * stops for good and takes its elements out of the page.
   */
  isAlive?: () => boolean;
  /** Called once when the controller stops for good (stops the bridge receiver). */
  onDestroy?: () => void;
  /** Tells the MAIN-world hook whether to read responses at all (off while disabled). */
  onCaptureChange?: (enabled: boolean) => void;
  /** Timer and randomness of the "Load all" scroll loop (tests replace them). */
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  scrollToEnd?: (el: Element) => void;
}

/**
 * Reads `APP_INITIALIZATION_STATE` from inline scripts the page already has.
 * Never fetches anything.
 */
export function readAppInitState(doc: Document): string | undefined {
  for (const script of Array.from(doc.scripts)) {
    if (script.src) continue;
    const text = script.textContent ?? '';
    if (text.length <= MAX_APP_STATE_CHARS && text.includes('APP_INITIALIZATION_STATE')) {
      return text;
    }
  }
  return undefined;
}

/**
 * Removes every element of ours from the page. A content script that starts
 * on a tab where an older instance ran (the extension was updated while the
 * tab stayed open) calls it before mounting anything, so nothing of the
 * orphaned instance is left behind. Returns how many were removed.
 */
export function removeStaleHosts(doc: Document): number {
  const stale = doc.querySelectorAll(`${OVERLAY_HOST_TAG}, ${LIST_BADGE_HOST_TAG}`);
  stale.forEach((node) => node.remove());
  return stale.length;
}

/**
 * True unless the place clearly belongs to another page: a different feature
 * id than the URL's, or (without ids) a name that is not the URL's
 * `/maps/place/<name>` segment (compared after normalization).
 */
export function placeMatchesUrl(
  place: { name?: string; featureId?: string },
  rawUrl: string,
): boolean {
  const urlFid = featureIdFromUrl(rawUrl);
  if (urlFid && place.featureId) return place.featureId.toLowerCase() === urlFid;
  if (!place.name) return false;
  let segment: string;
  try {
    segment = decodeURIComponent(
      (new URL(rawUrl).pathname.split('/')[3] ?? '').replace(/\+/g, ' '),
    );
  } catch {
    return true;
  }
  if (!segment) return true;
  // Equal names only: "Joe's" is not "Joe's Pizza Downtown".
  return normalizeName(place.name) === normalizeName(segment);
}

/** Normalized name segment of a `/maps/place/<name>` URL, '' when it has none. */
function placeNameInUrl(rawUrl: string): string {
  if (detectPageKind(rawUrl) !== 'maps_place') return '';
  try {
    return normalizeName(
      decodeURIComponent((new URL(rawUrl).pathname.split('/')[3] ?? '').replace(/\+/g, ' ')),
    );
  } catch {
    return '';
  }
}

type Phase = 'idle' | 'disabled' | 'pending' | 'active';

const FEATURE_ID_ANYWHERE = /0x[0-9a-f]{1,16}:0x[0-9a-f]{1,16}/i;

/** Feature id embedded anywhere in a request URL (e.g. in `source-path=` or `pb=`), if any. */
export function featureIdInRequestUrl(rawUrl: string): string | undefined {
  let text = rawUrl;
  for (let i = 0; i < 2; i++) {
    try {
      text = decodeURIComponent(text);
    } catch {
      break;
    }
  }
  return FEATURE_ID_ANYWHERE.exec(text)?.[0]?.toLowerCase();
}

/** When and for which place a response was captured. */
interface CaptureMeta {
  /** Navigation counter at capture time (see `syncPage`). */
  epoch: number;
  /** Feature id named by the request URL, when it has one. */
  featureId?: string;
}

/** Reviews and updates parsed from one captured response. */
interface ItemGroup extends CaptureMeta {
  reviews: ReviewItem[];
  posts: PostItem[];
}

function postKey(p: PostItem): string {
  return p.id ?? `${p.date ?? ''}|${(p.text ?? '').slice(0, 80)}`;
}

function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/**
 * Runs the content-script side of the extension on one tab: asks the service
 * worker what it may do (switches, click-only mode), then reads place and
 * result data from captured responses, APP_INITIALIZATION_STATE and the DOM,
 * reports it and renders the badges.
 */
export class ContentController {
  private phase: Phase = 'idle';
  private parserMap: ParserMap = resolveParserMap();
  private payloads: BridgePayload[] = [];
  /** Responses captured before the service worker answered; kept only if we activate. */
  private early: BridgePayload[] = [];
  private placeDirty = true;
  private listDirty = true;
  private place: PlaceDetails | null = null;
  private places: PlaceDetails[] = [];
  private lastSentPlace = '';
  private lastSentList = '';
  /** Where `places` came from, and what the result cards last added to it. */
  private listSource: PlaceSource = 'network';
  private listPending = false;
  private lastDomFill = '';
  /** Capture time and place of every payload still in memory. */
  private readonly meta = new WeakMap<BridgePayload, CaptureMeta>();
  /** Review/update responses not parsed yet (the parser map may still be loading). */
  private pendingItems: BridgePayload[] = [];
  /** Parsed pages of reviews and updates, oldest first. */
  private itemGroups: ItemGroup[] = [];
  /** Whether the latest reviews/updates response of this page announced another page. */
  private reviewsMore: boolean | undefined;
  private postsMore: boolean | undefined;
  /** Route whose items were sent, and what was sent for it (review id → rank, post keys). */
  private sentRoute = '';
  private readonly sentReviews = new Map<string, number>();
  private readonly sentPosts = new Set<string>();
  /**
   * Reviews and updates reported for the page shown before this one. Maps
   * may still render them for a moment after the URL changed, so the DOM
   * fallback never takes them for the new place.
   */
  private staleReviews = new Set<string>();
  private stalePosts = new Set<string>();
  /**
   * Visible reviews the DOM parser could not read (id → number of elements
   * inside when it failed): skipped until the page renders more into them.
   */
  private readonly unreadable = new Map<string, number>();
  /** Counts "logical page" changes; two URLs of the same place share an epoch. */
  private epoch = 0;
  private epochUrl: string;
  /** Kind of the page shown right before the current one. */
  private previousKind: PageKind | null = null;
  private mapReady = false;
  /** The running "Load all" collection, if any (one at a time per tab). */
  private collection: CollectHandle | null = null;
  private readonly initialRoute: string;
  private appState: string | undefined | null = null;
  private watcher: RouteWatcher | null = null;
  private observer: MutationObserver | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopListening: (() => void) | null = null;
  /** Identity (name, feature id) of each captured place payload, per parser map. */
  private readonly identities = new WeakMap<
    BridgePayload,
    { map: ParserMap; name?: string; featureId?: string }
  >();
  /** Result list of each captured search payload, per parser map. */
  private readonly lists = new WeakMap<BridgePayload, { map: ParserMap; places: PlaceDetails[] }>();
  private listAppState: PlaceDetails[] | null = null;
  private destroyed = false;
  readonly profile: ProfileBadgeMount;
  readonly chips: ListChips;
  readonly analyzeButton: AnalyzeButtonMount;

  constructor(private readonly options: ContentControllerOptions) {
    const doc = options.win.document;
    removeStaleHosts(doc);
    this.initialRoute = routeKey(options.win.location.href);
    this.epochUrl = options.win.location.href;
    this.profile = new ProfileBadgeMount(doc, options.css, (view) =>
      // Sent synchronously inside the click so the side panel may open.
      options.messenger.notify({ type: 'sidepanel/open', view }),
    );
    this.chips = new ListChips(doc, options.css, (view, place, link) =>
      this.openFromList(view, place, link),
    );
    this.analyzeButton = new AnalyzeButtonMount(doc, options.css, EXTENSION_NAME, () => {
      void this.requestAnalyze();
    });
  }

  /**
   * A shortcut on a result of the list. The side panel can only show the
   * profile the tab has open, so the shortcut does the two things the user
   * would do by hand: it asks for the section in the side panel, and opens
   * that result by clicking the result's own link (the page then loads the
   * profile itself; no request is made by the extension). A result that is
   * already the open profile is not clicked again.
   */
  private openFromList(view: PanelView, place: PlaceDetails, link: HTMLElement): void {
    // Sent synchronously inside the click so the side panel may open.
    this.options.messenger.notify({ type: 'sidepanel/open', view });
    const open = featureIdFromUrl(this.options.win.location.href);
    if (open !== undefined && place.featureId?.toLowerCase() === open) return;
    link.click();
  }

  get currentPhase(): Phase {
    return this.phase;
  }

  get currentPlace(): PlaceDetails | null {
    return this.place;
  }

  /** Reviews (unique ids) and updates read so far for the place on screen. */
  get loadedCounts(): { reviews: number; posts: number } {
    return { reviews: this.sentReviews.size, posts: this.sentPosts.size };
  }

  /** Whether the page announced more reviews/updates to load (undefined: unknown). */
  get hasMore(): { reviews: boolean | undefined; posts: boolean | undefined } {
    return { reviews: this.reviewsMore, posts: this.postsMore };
  }

  /**
   * Notices a change of logical page straight from `location`, without
   * waiting for the (debounced) route watcher: responses are tagged with the
   * page they arrived on.
   */
  private syncPage(): void {
    const url = this.options.win.location.href;
    if (samePage(this.epochUrl, url)) {
      this.epochUrl = url;
      return;
    }
    this.previousKind = detectPageKind(this.epochUrl);
    this.epochUrl = url;
    this.epoch++;
    this.reviewsMore = undefined;
    this.postsMore = undefined;
    // Items of pages older than the previous one can never be shown again.
    this.itemGroups = this.itemGroups.filter((g) => g.epoch >= this.epoch - 1);
    // The place in memory is the previous page's: forget it now, not when the
    // debounced route watcher fires (an analysis may run before that).
    this.place = null;
    this.placeDirty = true;
    this.listDirty = true;
    // What was reported so far was the previous page's.
    this.staleReviews = new Set(this.sentReviews.keys());
    this.stalePosts = new Set(this.sentPosts);
    this.sentRoute = '';
    this.sentReviews.clear();
    this.sentPosts.clear();
    this.unreadable.clear();
  }

  /** Captured response from the bridge. Dropped unless the tab is active. */
  onPayload(payload: BridgePayload): void {
    this.syncPage();
    this.meta.set(payload, { epoch: this.epoch, featureId: featureIdInRequestUrl(payload.url) });
    if (this.phase === 'idle' || this.phase === 'pending') {
      // Held in memory, unread, until the tab may be analyzed ("only on click"
      // waits for the user): the newest responses, so the click finds the
      // full record of the page on screen instead of the DOM alone.
      this.early.push(payload);
      let total = this.early.reduce((sum, p) => sum + p.body.length, 0);
      while (this.early.length > MAX_PAYLOADS || total > MAX_PAYLOAD_CHARS) {
        total -= this.early.shift()?.body.length ?? 0;
      }
      return;
    }
    if (this.phase !== 'active') return;
    this.ingest(payload);
    this.schedule();
  }

  private ingest(payload: BridgePayload): void {
    if (payload.kind === 'any') {
      // Reviews and updates: parsed once (in `analyze`), the body is not kept.
      if (this.pendingItems.length < MAX_PENDING_ITEMS) this.pendingItems.push(payload);
      return;
    }
    this.payloads.unshift(payload);
    let total = 0;
    this.payloads = this.payloads.filter((p, i) => {
      total += p.body.length;
      return i < MAX_PAYLOADS && total <= MAX_PAYLOAD_CHARS;
    });
    if (payload.kind === 'place') this.placeDirty = true;
    else this.listDirty = true;
  }

  async start(): Promise<void> {
    this.stopListening ??= this.options.messenger.listen((m) => void this.onBackground(m));
    await this.refreshState();
  }

  private async refreshState(): Promise<void> {
    let state: TabRuntimeState;
    try {
      state = await this.options.messenger.request(
        { type: 'tab/get-state' },
        TabRuntimeStateSchema,
      );
    } catch {
      return; // Service worker unreachable: stay as we are.
    }
    await this.applyState(state);
  }

  private async applyState(state: TabRuntimeState): Promise<void> {
    // The "Categories on the result list" setting; a change shows right away.
    if (this.chips.setMode(state.listCategories ?? 'all') && this.phase === 'active') {
      this.schedule();
    }
    if (!state.enabled) {
      this.deactivate('disabled');
      return;
    }
    if (state.clickOnly && !state.activated) {
      // Also a tab that was active when "only on click" was turned on.
      this.deactivate('pending');
      this.analyzeButton.show();
      return;
    }
    await this.activate();
  }

  private async requestAnalyze(): Promise<void> {
    try {
      const state = await this.options.messenger.request(
        { type: 'tab/analyze' },
        TabRuntimeStateSchema,
      );
      await this.applyState(state);
    } catch {
      // Ignore; the button stays.
    }
  }

  private async onBackground(message: BackgroundToContentMessage): Promise<void> {
    switch (message.type) {
      case 'tab/set-enabled':
        await this.refreshState();
        return;
      case 'tab/activate':
        await this.refreshState();
        return;
      case 'collect/start':
        this.startCollect(message.kind, message.limit, message.expected);
        return;
      case 'collect/cancel':
        if (!message.kind || this.collection?.kind === message.kind) this.collection?.cancel();
        return;
      case 'list/open':
        this.openListed(message);
        return;
      case 'tab/ping':
        return; // answered by the messenger
      case 'place/request':
        if (this.phase !== 'active') return;
        this.lastSentPlace = '';
        this.lastSentList = '';
        this.sentRoute = '';
        this.placeDirty = true;
        this.listDirty = true;
        this.analyze();
        return;
    }
  }

  /**
   * The user picked a result in the side panel's list. Opens it the way the
   * user would: a click on that result's own link (or card). Only a result
   * of the list this page loaded, and only while the tab is active.
   */
  private openListed(target: OpenListedMessage): void {
    if (this.phase !== 'active') return;
    const fid = target.featureId?.toLowerCase();
    const place = this.places.find(
      (p) =>
        p.name === target.name &&
        (p.featureId?.toLowerCase() ?? undefined) === fid &&
        p.placeId === target.placeId &&
        p.cid === target.cid,
    );
    if (!place) return;
    const items = this.options.findListItems(this.options.win.document);
    items.find((i) => i.open && matchPlace(i, this.places) === place)?.open?.click();
  }

  /** Whether a "Load all" collection is running on this tab. */
  get collecting(): CollectKind | null {
    return this.collection?.kind ?? null;
  }

  /** Resolves when the running collection (if any) has finished. For tests. */
  get collectionDone(): Promise<CollectProgress | null> {
    return this.collection?.done ?? Promise.resolve(null);
  }

  /**
   * "Load all", requested by the user from the side panel (the only way
   * here is a `collect/start` message from our service worker). Refused
   * unless this tab is active and shows a profile.
   */
  private startCollect(kind: CollectKind, limit: number, expected?: number): void {
    const { win, messenger } = this.options;
    const report = (progress: CollectProgress) =>
      messenger.notify({ type: 'collect/progress', url: win.location.href, ...progress });
    const refuse = (reason: CollectProgress['reason'], status: CollectProgress['status']) =>
      report({ kind, status, reason, loaded: 0 });

    if (this.phase !== 'active') return refuse('disabled', 'stopped');
    if (this.collection) return refuse('busy', 'error');
    this.syncPage();
    if (detectPageKind(win.location.href) !== 'maps_place') return refuse('not_found', 'error');

    const epoch = this.epoch;
    const total = expected ?? (kind === 'reviews' ? this.place?.reviewCount : undefined);
    const handle = startCollection(
      { kind, limit, ...(total !== undefined ? { expected: total } : {}) },
      {
        doc: win.document,
        win,
        sleep: this.options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
        random: this.options.random ?? Math.random,
        ...(this.options.scrollToEnd ? { scrollToEnd: this.options.scrollToEnd } : {}),
        measure: () => {
          this.analyze();
          return kind === 'reviews'
            ? { loaded: this.sentReviews.size, hasMore: this.reviewsMore }
            : { loaded: this.sentPosts.size, hasMore: this.postsMore };
        },
        blocked: () => {
          if (this.phase !== 'active') return 'disabled';
          this.syncPage();
          return this.epoch === epoch ? null : 'navigated';
        },
        report,
      },
    );
    this.collection = handle;
    void handle.done.finally(() => {
      if (this.collection === handle) this.collection = null;
    });
  }

  private async activate(): Promise<void> {
    if (this.phase === 'active') return;
    this.phase = 'active';
    this.options.onCaptureChange?.(true);
    this.analyzeButton.hide();
    for (const payload of this.early.splice(0)) this.ingest(payload);
    const { win, messenger } = this.options;

    this.watcher = createRouteWatcher({
      win,
      delayMs: this.options.delayMs ?? 300,
      // One observer for both: ours tells the watcher about mutations.
      observeDom: false,
      onRouteChange: (url) => {
        messenger.notify({ type: 'page/navigated', url, pageKind: detectPageKind(url) });
        this.syncPage();
        this.place = null;
        this.lastSentPlace = '';
        this.placeDirty = true;
        this.listDirty = true;
        this.schedule();
      },
    });
    this.observer = new win.MutationObserver(() => {
      this.watcher?.notify();
      this.schedule();
    });
    this.observer.observe(win.document.documentElement, { childList: true, subtree: true });

    const url = win.location.href;
    messenger.notify({ type: 'page/navigated', url, pageKind: detectPageKind(url) });
    try {
      const map = await messenger.request({ type: 'config/get-parser-map' }, ParserMapSchema);
      this.parserMap = resolveParserMap(map);
      this.placeDirty = true;
      this.listDirty = true;
      this.listAppState = null;
    } catch {
      // Keep the bundled fallback.
    }
    this.mapReady = true;
    if (this.phase === 'active') this.analyze();
  }

  private deactivate(next: Phase): void {
    this.phase = next;
    // "pending" keeps reading: its payloads are shown as soon as the user clicks Analyze.
    this.options.onCaptureChange?.(next !== 'disabled');
    this.collection?.cancel();
    this.watcher?.stop();
    this.watcher = null;
    this.observer?.disconnect();
    this.observer = null;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.payloads = [];
    if (next !== 'pending') this.early = [];
    this.pendingItems = [];
    this.itemGroups = [];
    this.reviewsMore = undefined;
    this.postsMore = undefined;
    this.mapReady = false;
    this.place = null;
    this.places = [];
    this.lastSentPlace = '';
    this.lastSentList = '';
    this.lastDomFill = '';
    this.listPending = false;
    this.sentRoute = '';
    this.sentReviews.clear();
    this.sentPosts.clear();
    this.staleReviews.clear();
    this.stalePosts.clear();
    this.unreadable.clear();
    this.placeDirty = true;
    this.listDirty = true;
    this.profile.hide();
    this.chips.clear();
    this.analyzeButton.hide();
  }

  /** Stops everything (extension context invalidated). */
  destroy(): void {
    this.deactivate('idle');
    this.stopListening?.();
    this.stopListening = null;
    if (this.destroyed) return;
    this.destroyed = true;
    this.options.onDestroy?.();
  }

  private schedule(): void {
    if (this.timer !== null || this.phase !== 'active') return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.analyze();
    }, this.options.delayMs ?? 300);
  }

  /** The UI language changed: draws the blocks on the page again in the new one. */
  relabel(): void {
    if (this.phase === 'pending') this.analyzeButton.show();
    this.schedule();
  }

  /** Runs the pipeline now (also used by tests). */
  analyze(): void {
    if (this.phase !== 'active') return;
    // Cut off from the extension: stop for good instead of working on as an orphan.
    if (this.options.isAlive && !this.options.isAlive()) {
      this.destroy();
      return;
    }
    const { win, messenger, surface } = this.options;
    this.syncPage();
    const url = win.location.href;
    const kind = detectPageKind(url);

    if (this.listDirty) {
      this.listDirty = false;
      const list = this.parseList(url);
      this.places = list.places;
      this.listSource = list.source;
      this.listPending = true;
    }
    const items = this.places.length > 0 ? this.options.findListItems(win.document) : [];
    // Last resort: a count the response lacks, read from the result's own card.
    const domFill = items
      .filter((i) => i.reviewCount !== undefined)
      .map((i) => `${i.featureId ?? i.cid ?? i.name ?? ''}=${i.reviewCount}`)
      .join('|');
    if (this.listPending || domFill !== this.lastDomFill) {
      this.listPending = false;
      this.lastDomFill = domFill;
      const listed = fillFromItems(this.places, items);
      const key = JSON.stringify(listed);
      if (listed.length > 0 && key !== this.lastSentList) {
        this.lastSentList = key;
        messenger.notify({
          type: 'places/listed',
          url,
          source: this.listSource,
          places: listed.slice(0, MAX_LISTED),
        });
      }
    }
    if (items.length > 0) this.chips.annotate(items, this.places);

    this.parsePendingItems();

    if (surface === 'maps' && kind === 'maps_place') {
      if (this.placeDirty) this.parseCurrentPlace(url, true);
      // Without a place yet, a DOM change may have rendered the panel: cheap DOM-only retry.
      else if (!this.place) this.parseCurrentPlace(url, false);
      if (this.place) this.profile.show(this.place);
      else this.profile.hide();
      this.reportItems(url);
    } else if (surface === 'maps' && kind === 'maps_search') {
      // A search that resolves to a single place shows its panel before the URL changes.
      this.parseSearchProfile(url);
      if (this.place) this.profile.show(this.place);
      else this.profile.hide();
    } else {
      this.profile.hide();
    }
  }

  private parseList(url: string): { places: PlaceDetails[]; source: PlaceSource } {
    for (const payload of this.payloads) {
      if (payload.kind !== 'search') continue;
      const places = this.searchResults(payload);
      if (places.length > 0) return { places, source: 'network' };
    }
    // Optional source: the list the page was first loaded with.
    if (routeKey(url) === this.initialRoute) {
      this.listAppState ??= parseSearchResultsFromAppState(
        this.readAppState(),
        this.parserMap,
      ).slice(0, MAX_LISTED);
      if (this.listAppState.length > 0) return { places: this.listAppState, source: 'app_state' };
    }
    return { places: [], source: 'network' };
  }

  /** Result list of a captured search response, parsed once per parser map. */
  private searchResults(payload: BridgePayload): PlaceDetails[] {
    const cached = this.lists.get(payload);
    if (cached && cached.map === this.parserMap) return cached.places;
    const places = parseSearchResults(payload.body, this.parserMap);
    this.lists.set(payload, { map: this.parserMap, places });
    return places;
  }

  private readAppState(): string | undefined {
    if (this.appState === null) this.appState = readAppInitState(this.options.win.document);
    return this.appState;
  }

  /** Parses the review/update responses captured since the last run. */
  private parsePendingItems(): void {
    if (!this.mapReady || this.pendingItems.length === 0) return;
    for (const payload of this.pendingItems.splice(0)) {
      const meta = this.meta.get(payload);
      if (!meta) continue;
      const { reviews, posts } = this.parseItems(payload.body);
      if (reviews.reviews.length === 0 && posts.posts.length === 0) continue;
      this.itemGroups.push({ ...meta, reviews: reviews.reviews, posts: posts.posts });
      if (meta.epoch === this.epoch) {
        if (reviews.hasMore !== undefined) this.reviewsMore = reviews.hasMore;
        if (posts.hasMore !== undefined) this.postsMore = posts.hasMore;
      }
    }
    if (this.itemGroups.length > MAX_ITEM_GROUPS) {
      this.itemGroups = this.itemGroups.slice(-MAX_ITEM_GROUPS);
    }
  }

  /** Reviews and updates of one response; its body is unwrapped once for both. */
  private parseItems(body: string): { reviews: ReviewsPage; posts: PostsPage } {
    const reviews: ReviewsPage = { reviews: [] };
    const posts: PostsPage = { posts: [] };
    for (const root of responseRoots(body)) {
      // A root that is still text is not a list (the parsers would unwrap it again).
      if (typeof root === 'string') continue;
      const r = parseReviewsPage(root, this.parserMap);
      const p = parsePostsPage(root, this.parserMap);
      reviews.reviews =
        reviews.reviews.length > 0 ? mergeReviews(reviews.reviews, r.reviews) : r.reviews;
      posts.posts = posts.posts.length > 0 ? mergePosts(posts.posts, p.posts) : p.posts;
      if (r.hasMore !== undefined) reviews.hasMore = r.hasMore;
      if (p.hasMore !== undefined) posts.hasMore = p.hasMore;
    }
    return { reviews, posts };
  }

  /**
   * Whether a captured response belongs to the place on screen. A feature id
   * in the request URL decides when there is one; otherwise the response must
   * have arrived on this page, or on the list/search page shown right before
   * it (Maps starts loading a place before it rewrites the URL).
   */
  private belongsHere(meta: CaptureMeta, url: string): boolean {
    const here = featureIdFromUrl(url) ?? this.place?.featureId?.toLowerCase();
    if (meta.featureId && here) return meta.featureId === here;
    if (meta.epoch === this.epoch) return true;
    return (
      meta.epoch === this.epoch - 1 &&
      this.previousKind !== null &&
      this.previousKind !== 'maps_place'
    );
  }

  /**
   * Reports the reviews and updates of the place on screen that were not
   * reported yet: what captured responses and the visible DOM hold. Only new
   * items are sent, in batches; the service worker accumulates them.
   */
  private reportItems(url: string): void {
    const doc = this.options.win.document;
    const route = routeKey(url);
    if (route !== this.sentRoute) {
      this.sentRoute = route;
      this.sentReviews.clear();
      this.sentPosts.clear();
      this.unreadable.clear();
    }
    const reviews: ReviewItem[] = [];
    const posts: PostItem[] = [];
    const addReview = (r: ReviewItem) => {
      const rank = reviewRank(r);
      const sent = this.sentReviews.get(r.id);
      if (sent !== undefined && sent >= rank) return;
      this.sentReviews.set(r.id, rank);
      reviews.push(r);
    };
    const addPost = (p: PostItem) => {
      const key = postKey(p);
      if (this.sentPosts.has(key)) return;
      this.sentPosts.add(key);
      posts.push(p);
    };
    for (const group of this.itemGroups) {
      if (!this.belongsHere(group, url)) continue;
      group.reviews.forEach(addReview);
      group.posts.forEach(addPost);
    }
    // The DOM is only a fallback (e.g. reviews loaded before the tab was activated),
    // and only the panel of this very place: after a navigation Maps keeps the
    // previous profile on screen for a moment.
    const panel = this.currentPanel(doc, url);
    if (panel) {
      const unknown = this.unknownDomReviews(panel);
      if (unknown.length > 0) {
        for (const r of parseReviewsFromDom(panel)) {
          if (!this.staleReviews.has(r.id)) addReview(r);
        }
        // Whatever is still unknown could not be read: do not parse it again
        // on every pass (a label in another language, or past the parser's cap).
        for (const { id, size } of unknown) {
          if (!this.sentReviews.has(id)) this.unreadable.set(id, size);
        }
      }
      for (const p of parsePostsFromDom(panel)) {
        if (!this.stalePosts.has(postKey(p))) addPost(p);
      }
    }

    for (const batch of chunks(reviews, MAX_LOADED_REVIEWS_PER_MESSAGE)) {
      this.options.messenger.notify({ type: 'reviews/loaded', url, reviews: batch });
    }
    for (const batch of chunks(posts, MAX_LOADED_POSTS_PER_MESSAGE)) {
      this.options.messenger.notify({ type: 'posts/loaded', url, posts: batch });
    }
  }

  /**
   * The profile panel on screen when it is this page's place: named like the
   * place in memory (already checked against the URL) or like the URL's own
   * name segment. Null otherwise, e.g. while the previous profile is still
   * rendered after a navigation.
   */
  private currentPanel(doc: Document, url: string): Element | null {
    const panel = findProfilePanel<Element>(doc);
    if (!panel) return null;
    const name = normalizeName(panel.name);
    if (this.place && normalizeName(this.place.name) === name) return panel.main;
    return placeNameInUrl(url) === name ? panel.main : null;
  }

  /**
   * Cheap check before parsing visible reviews: the ones not reported yet,
   * minus the previous page's and the ones that already failed to parse
   * (unless the page rendered more into them since).
   */
  private unknownDomReviews(panel: Element): Array<{ id: string; size: number }> {
    const out: Array<{ id: string; size: number }> = [];
    for (const el of Array.from(panel.querySelectorAll(DOM_REVIEW_SELECTORS.item))) {
      const id = el.getAttribute('data-review-id')?.trim();
      if (!id || this.sentReviews.has(id) || this.staleReviews.has(id)) continue;
      const size = el.getElementsByTagName('*').length;
      if (this.unreadable.get(id) !== size) out.push({ id, size });
    }
    return out;
  }

  private identity(payload: BridgePayload): { name?: string; featureId?: string } {
    const cached = this.identities.get(payload);
    if (cached && cached.map === this.parserMap) return cached;
    const { partial } = parsePlace({ networkPayloads: [payload.body] }, this.parserMap);
    const entry = { map: this.parserMap, name: partial.name, featureId: partial.featureId };
    this.identities.set(payload, entry);
    return entry;
  }

  /**
   * `full`: all three sources (after new payloads or navigation). Otherwise
   * only the DOM, which is cheap enough to retry on page mutations.
   */
  private parseCurrentPlace(url: string, full: boolean): void {
    this.placeDirty = false;
    const doc = this.options.win.document;
    let networkPayloads: string[] = [];
    let appInitState: string | undefined;
    if (full) {
      // Only responses describing this URL's place (others may be stale).
      networkPayloads = this.payloads
        .filter((p) => p.kind === 'place' && placeMatchesUrl(this.identity(p), url))
        .map((p) => p.body);
      // APP_INITIALIZATION_STATE describes the page as first loaded.
      if (routeKey(url) === this.initialRoute) appInitState = this.readAppState();
    }
    const result = parsePlace({ networkPayloads, appInitState, dom: doc }, this.parserMap);
    const ok = result.place && result.source && placeMatchesUrl(result.place, url);
    if (full && (!ok || result.source === 'dom')) {
      // No place response for this URL (e.g. the page came from a search that
      // resolved to one place): a captured result list may hold the full record.
      const listed = this.placeFromLists(url, ok ? result.place?.name : undefined);
      if (listed) {
        this.place = listed;
        this.report(url, listed, 'network');
        return;
      }
    }
    if (!ok || !result.place || !result.source) return;
    this.place = result.place;
    this.report(url, result.place, result.source);
  }

  /**
   * The place of this page as found in a captured result list of this page:
   * same feature id as the URL, or (without one) the name the DOM shows.
   */
  private placeFromLists(url: string, name?: string): PlaceDetails | null {
    const wanted = name ? normalizeName(name) : undefined;
    const urlFid = featureIdFromUrl(url);
    for (const payload of this.payloads) {
      if (payload.kind !== 'search') continue;
      for (const place of this.searchResults(payload)) {
        if (urlFid) {
          if (place.featureId?.toLowerCase() === urlFid) return place;
        } else if (wanted && normalizeName(place.name) === wanted && placeMatchesUrl(place, url)) {
          return place;
        }
      }
    }
    return null;
  }

  /**
   * On a `/maps/search/` URL: the profile shown when the search resolved to a
   * single place. Only trusted when the page renders a profile panel AND a
   * captured place response of this page names the same business; the DOM
   * alone is never enough here (a result list has headings of its own).
   */
  private parseSearchProfile(url: string): void {
    const dirty = this.placeDirty;
    this.placeDirty = false;
    const doc = this.options.win.document;
    const panel = findProfilePanel(doc);
    if (!panel) {
      this.place = null;
      return;
    }
    const name = normalizeName(panel.name);
    if (this.place && normalizeName(this.place.name) === name && !dirty) return;
    const networkPayloads = this.payloads
      .filter((p) => {
        if (p.kind !== 'place' || this.meta.get(p)?.epoch !== this.epoch) return false;
        const known = this.identity(p).name;
        return known !== undefined && normalizeName(known) === name;
      })
      .map((p) => p.body);
    if (networkPayloads.length === 0) {
      // The search response itself may describe the single place it resolved to.
      const listed = this.searchProfileFromLists(name);
      this.place = listed;
      if (listed) this.report(url, listed, 'network');
      return;
    }
    const result = parsePlace({ networkPayloads, dom: doc }, this.parserMap);
    if (!result.place || result.source !== 'network') {
      this.place = null;
      return;
    }
    this.place = result.place;
    this.report(url, result.place, result.source);
  }

  /** A result list of this page with exactly one place, named like the panel. */
  private searchProfileFromLists(normalizedName: string): PlaceDetails | null {
    for (const payload of this.payloads) {
      if (payload.kind !== 'search' || this.meta.get(payload)?.epoch !== this.epoch) continue;
      const places = this.searchResults(payload);
      const only = places.length === 1 ? places[0] : undefined;
      if (only && normalizeName(only.name) === normalizedName) return only;
    }
    return null;
  }

  private report(url: string, place: PlaceDetails, source: PlaceSource): void {
    const key = `${routeKey(url)}|${JSON.stringify(place)}`;
    if (key === this.lastSentPlace) return;
    this.lastSentPlace = key;
    this.options.messenger.notify({ type: 'place/detected', url, source, place });
  }
}

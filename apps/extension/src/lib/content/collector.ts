import { DOM_REVIEW_SELECTORS, findProfilePanel } from '@gbp/maps-parser';
import type { CollectKind, CollectReason, CollectStatus } from '@gbp/shared';

/**
 * "Load all": after the user clicks the button in the side panel, opens the
 * reviews (or the updates viewer) of the profile on screen and scrolls that
 * pane to the bottom, again and again, so that the PAGE loads the next pages
 * of its own data. The bridge then observes those responses as usual.
 *
 * This module never issues a request, never reads a response and never types
 * or submits anything: it clicks one tab (or one update card) and sets
 * `scrollTop`. It stops by itself; it never retries in a loop.
 */

/** Pause between two scrolls: random, 700 to 1500 ms. */
export const SCROLL_PAUSE_MIN_MS = 700;
export const SCROLL_PAUSE_MAX_MS = 1500;
/** Scrolls in a row that brought nothing new before giving up. */
export const MAX_IDLE_SCROLLS = 3;
/** How long to wait for the pane to render after opening it. */
export const OPEN_WAIT_STEP_MS = 400;
export const OPEN_WAIT_STEPS = 12;
/** Safety net on the number of scrolls of one collection. */
export const MAX_SCROLLS = 3000;

export interface CollectProgress {
  kind: CollectKind;
  status: CollectStatus;
  reason?: CollectReason;
  loaded: number;
  expected?: number;
}

export interface CollectOptions {
  kind: CollectKind;
  /** Stop once this many items are loaded. */
  limit: number;
  /** Total the profile announces (review count), when known. */
  expected?: number;
}

export interface CollectDeps {
  doc: Document;
  win: Window;
  sleep: (ms: number) => Promise<void>;
  /** Uniform in [0, 1). */
  random: () => number;
  /** Parses what arrived and says how many items are loaded and whether more pages exist. */
  measure: () => { loaded: number; hasMore: boolean | undefined };
  /** Why the collection may not continue (tab turned off, another page), or null. */
  blocked: () => 'disabled' | 'navigated' | null;
  report: (progress: CollectProgress) => void;
  /** Moves a pane to its end. Default: `el.scrollTop = el.scrollHeight`. */
  scrollToEnd?: (el: Element) => void;
}

export interface CollectHandle {
  readonly kind: CollectKind;
  /** Asks the loop to stop at its next step. */
  cancel(): void;
  /** Resolves with the final progress. */
  readonly done: Promise<CollectProgress>;
}

const REVIEWS_TAB_LABEL =
  /^\s*(reviews?|avalia[çc][õo]es|rese[ñn]as|opiniones|avis|rezensionen|bewertungen|recensioni)\b/i;
/** An update card on the profile's Overview: clicking it opens the updates viewer. */
const POST_CARD = '[jsaction*="local-post"]';
/** Buttons of each update inside the open viewer (measured on Maps, 2026-11-18). */
const POST_VIEWER_ITEM = '[jsaction*="localPostExpanded"]';

/** The profile panel when there is one, else the whole document. */
function profileScope(doc: Document): ParentNode {
  return findProfilePanel<Element>(doc)?.main ?? doc;
}

/**
 * The "Reviews" tab of the profile: by its label when it is in a language we
 * know, otherwise by position (the tabs end with "... Reviews, About", so
 * the second to last). Null when the profile has no such tab.
 */
export function findReviewsTab(doc: Document): HTMLElement | null {
  const tabs = Array.from(profileScope(doc).querySelectorAll<HTMLElement>('[role="tab"]'));
  const byLabel = tabs.find((tab) =>
    REVIEWS_TAB_LABEL.test(tab.getAttribute('aria-label') ?? tab.textContent ?? ''),
  );
  if (byLabel) return byLabel;
  return tabs.length >= 3 ? (tabs[tabs.length - 2] ?? null) : null;
}

/** First update card of the profile (opens the updates viewer when clicked). */
export function findPostCard(doc: Document): HTMLElement | null {
  return (
    profileScope(doc).querySelector<HTMLElement>(POST_CARD) ??
    doc.querySelector<HTMLElement>(POST_CARD)
  );
}

function isScrollable(el: Element, win: Window): boolean {
  if (el.scrollHeight <= el.clientHeight + 1) return false;
  try {
    const overflow = win.getComputedStyle(el).overflowY;
    return overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay';
  } catch {
    return false;
  }
}

/** Nearest scrollable ancestor of `el` (or `el` itself). */
export function scrollableAncestor(el: Element | null, win: Window): Element | null {
  for (let node = el; node && node !== node.ownerDocument.documentElement;) {
    if (isScrollable(node, win)) return node;
    node = node.parentElement;
  }
  return null;
}

/** Whether the updates viewer is on screen (it replaces the profile, card included). */
export function isPostViewerOpen(doc: Document): boolean {
  return doc.querySelector(POST_VIEWER_ITEM) !== null;
}

/** The first tab of the profile ("Overview"), where the update card lives. */
export function findOverviewTab(doc: Document): HTMLElement | null {
  return profileScope(doc).querySelector<HTMLElement>('[role="tab"]');
}

/**
 * The pane to scroll: the scrollable ancestor of the last review, or of the
 * last update inside the updates viewer. The profile's own update card is
 * never used: its scrollable ancestor is the profile, not the viewer.
 */
export function findScrollPane(doc: Document, win: Window, kind: CollectKind): Element | null {
  const selector = kind === 'reviews' ? DOM_REVIEW_SELECTORS.item : POST_VIEWER_ITEM;
  const scope = kind === 'reviews' ? profileScope(doc) : doc;
  const items = Array.from(scope.querySelectorAll(selector));
  for (let i = items.length - 1; i >= 0; i--) {
    const pane = scrollableAncestor(items[i] ?? null, win);
    if (pane) return pane;
  }
  return null;
}

/**
 * Opens the reviews tab or the updates viewer. False when there is nothing
 * to open. For updates: a viewer already on screen is used as it is; when
 * the profile is on another tab (after loading the reviews, for instance)
 * the Overview tab is selected first, because the card only exists there.
 * `'stopped'` when `shouldStop` said so while waiting: nothing more is clicked.
 */
async function open(
  doc: Document,
  kind: CollectKind,
  sleep: (ms: number) => Promise<void>,
  shouldStop: () => boolean,
): Promise<boolean | 'stopped'> {
  if (kind === 'reviews') {
    const tab = findReviewsTab(doc);
    if (!tab) return false;
    if (tab.getAttribute('aria-selected') !== 'true') tab.click();
    return true;
  }
  if (isPostViewerOpen(doc)) return true;
  let card = findPostCard(doc);
  if (!card) {
    const overview = findOverviewTab(doc);
    if (!overview || overview.getAttribute('aria-selected') === 'true') return false;
    overview.click();
    for (let step = 0; step < OPEN_WAIT_STEPS && !card; step++) {
      await sleep(OPEN_WAIT_STEP_MS);
      // Cancelled or on another page meanwhile: the card found now is not ours to click.
      if (shouldStop()) return 'stopped';
      if (isPostViewerOpen(doc)) return true;
      card = findPostCard(doc);
    }
    if (!card) return false;
  }
  if (shouldStop()) return 'stopped';
  card.click();
  return true;
}

const defaultScrollToEnd = (el: Element) => {
  el.scrollTop = el.scrollHeight;
};

/**
 * Starts a collection. Stops when: everything is loaded (`expected` reached
 * or the page says there is no next page), `limit` is reached,
 * `MAX_IDLE_SCROLLS` scrolls in a row bring nothing new, the user cancels,
 * or the tab navigates away / is turned off.
 */
export function startCollection(options: CollectOptions, deps: CollectDeps): CollectHandle {
  let cancelled = false;
  const { kind, limit, expected } = options;
  const scrollToEnd = deps.scrollToEnd ?? defaultScrollToEnd;

  const final = (status: CollectStatus, reason: CollectReason, loaded: number): CollectProgress => {
    const progress: CollectProgress = {
      kind,
      status,
      reason,
      loaded,
      ...(expected !== undefined ? { expected } : {}),
    };
    deps.report(progress);
    return progress;
  };

  /** A reason to stop before or between scrolls, or null to go on. */
  const verdict = (loaded: number, hasMore: boolean | undefined) => {
    if (cancelled) return final('stopped', 'cancelled', loaded);
    const blocked = deps.blocked();
    if (blocked) return final('stopped', blocked, loaded);
    if (expected !== undefined && expected > 0 && loaded >= expected) {
      return final('complete', 'all_loaded', loaded);
    }
    if (hasMore === false && loaded > 0) {
      // Maps has nothing more to give. The announced total counts rating-only reviews
      // that never appear in the list, so a lower count here is still everything.
      return final('complete', 'no_more_pages', loaded);
    }
    if (loaded >= limit) return final('partial', 'limit', loaded);
    return null;
  };

  async function run(): Promise<CollectProgress> {
    let { loaded, hasMore } = deps.measure();
    deps.report({
      kind,
      status: 'running',
      loaded,
      ...(expected !== undefined ? { expected } : {}),
    });
    const early = verdict(loaded, hasMore);
    if (early) return early;

    const shouldStop = () => cancelled || deps.blocked() !== null;
    const opened = await open(deps.doc, kind, deps.sleep, shouldStop);
    if (opened === 'stopped') {
      return verdict(loaded, hasMore) ?? final('stopped', 'cancelled', loaded);
    }
    if (!opened) return final('error', 'not_found', loaded);

    // Let the page render the pane and load its first page.
    let pane: Element | null = null;
    for (let step = 0; step < OPEN_WAIT_STEPS && !pane; step++) {
      await deps.sleep(OPEN_WAIT_STEP_MS);
      ({ loaded, hasMore } = deps.measure());
      const stop = verdict(loaded, hasMore);
      if (stop) return stop;
      pane = findScrollPane(deps.doc, deps.win, kind);
    }
    if (!pane)
      return final(loaded > 0 ? 'partial' : 'error', loaded > 0 ? 'stalled' : 'not_found', loaded);

    let idle = 0;
    for (let scrolls = 0; scrolls < MAX_SCROLLS; scrolls++) {
      const before = loaded;
      // The page may replace the pane while it renders: look it up again when detached.
      if (!pane.isConnected) pane = findScrollPane(deps.doc, deps.win, kind);
      if (!pane) return final('partial', 'stalled', loaded);
      scrollToEnd(pane);
      const span = SCROLL_PAUSE_MAX_MS - SCROLL_PAUSE_MIN_MS;
      await deps.sleep(SCROLL_PAUSE_MIN_MS + Math.floor(deps.random() * span));

      ({ loaded, hasMore } = deps.measure());
      const stop = verdict(loaded, hasMore);
      if (stop) return stop;
      idle = loaded > before ? 0 : idle + 1;
      // The page stopped loading (end of the list, an error, or throttling): stop and say so.
      if (idle >= MAX_IDLE_SCROLLS) return final('partial', 'stalled', loaded);
      deps.report({
        kind,
        status: 'running',
        loaded,
        ...(expected !== undefined ? { expected } : {}),
      });
    }
    return final('partial', 'limit', loaded);
  }

  const done = run().catch(() => final('error', 'failed', 0));
  return {
    kind,
    cancel() {
      cancelled = true;
    },
    done,
  };
}

import { routeKey } from '../urls';

export interface RouteWatcherOptions {
  win: Window & typeof globalThis;
  /** Called with the new and previous URL when the logical route changes. */
  onRouteChange: (url: string, previousUrl: string) => void;
  /** Coalescing delay for URL checks. */
  delayMs?: number;
  keyOf?: (url: string) => string;
  /**
   * False when the caller already observes the page and calls `notify()` on
   * its mutations (one document-wide observer instead of two). Default true.
   */
  observeDom?: boolean;
}

export interface RouteWatcher {
  /** Checks the URL right away (e.g. after our own UI action). */
  checkNow(): void;
  /** The page changed: schedules a (coalesced) URL check. */
  notify(): void;
  stop(): void;
}

/**
 * Detects SPA navigation without polling: a MutationObserver (Maps and Search
 * rewrite the DOM on every navigation) plus `popstate`/`hashchange` schedule
 * a URL check. Checks are coalesced: at most one per `delayMs` even when the
 * page mutates constantly, and only a change of `routeKey` (not map panning)
 * is reported.
 */
export function createRouteWatcher(options: RouteWatcherOptions): RouteWatcher {
  const { win, onRouteChange, delayMs = 300, keyOf = routeKey } = options;
  let lastUrl = win.location.href;
  let lastKey = keyOf(lastUrl);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const check = () => {
    timer = null;
    if (stopped) return;
    const url = win.location.href;
    const key = keyOf(url);
    if (key === lastKey) {
      lastUrl = url;
      return;
    }
    const previous = lastUrl;
    lastUrl = url;
    lastKey = key;
    onRouteChange(url, previous);
  };

  const schedule = () => {
    if (timer === null && !stopped) timer = setTimeout(check, delayMs);
  };

  const observer = options.observeDom === false ? null : new win.MutationObserver(schedule);
  observer?.observe(win.document.documentElement, { childList: true, subtree: true });
  win.addEventListener('popstate', schedule);
  win.addEventListener('hashchange', schedule);

  return {
    notify: schedule,
    checkNow() {
      if (timer !== null) clearTimeout(timer);
      check();
    },
    stop() {
      stopped = true;
      observer?.disconnect();
      win.removeEventListener('popstate', schedule);
      win.removeEventListener('hashchange', schedule);
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}

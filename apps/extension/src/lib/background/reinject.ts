/**
 * Content scripts for tabs that were already open.
 *
 * Chrome only injects the scripts declared in the manifest into documents
 * that load AFTER the extension was installed, updated or re-enabled. A Maps
 * tab opened before that has no content script (or an orphaned one, cut off
 * from the extension), and the side panel would wait forever for a profile.
 * This module injects the same files the manifest declares into those tabs,
 * with `chrome.scripting` (the reason the `scripting` permission exists).
 *
 * - Which files and which world come from `runtime.getManifest()`, never from
 *   names written here.
 * - Only tabs on our fixed hosts are touched (`tabs.query({ url })` works with
 *   the host permissions; the `tabs` permission is not needed).
 * - Idempotent: a tab whose content script answers the ping is left alone. A
 *   script injected next to an older instance retires it (see main-hooks.ts
 *   and the content entrypoints).
 * - Failures (discarded tab, error page, tab closed meanwhile) are ignored.
 */

export interface ManifestContentScript {
  matches?: string[];
  js?: string[];
  world?: string;
}

export interface OpenTabInfo {
  id?: number;
  url?: string;
  status?: string;
  discarded?: boolean;
}

export interface ScriptInjection {
  target: { tabId: number };
  files: string[];
  world: 'ISOLATED' | 'MAIN';
  injectImmediately: boolean;
}

export interface OpenTabsInjectorDeps {
  /** `runtime.getManifest().content_scripts`. */
  contentScripts: () => readonly ManifestContentScript[] | undefined;
  /** `tabs.query({ url: patterns })`. */
  queryTabs: (urlPatterns: string[]) => Promise<OpenTabInfo[]>;
  /** `tabs.get(tabId)`. */
  getTab: (tabId: number) => Promise<OpenTabInfo>;
  /** True when a content script of this build answers on the tab. */
  ping: (tabId: number) => Promise<boolean>;
  /** `scripting.executeScript`. */
  executeScript: (injection: ScriptInjection) => Promise<unknown>;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * `alive`: a content script already answers. `injected`: files were injected.
 * `loading`: the document is still loading (the manifest's scripts may yet
 * run; nothing was injected). `skipped`: not a tab we may inject into.
 * `failed`: the injection was refused.
 */
export type InjectOutcome = 'alive' | 'injected' | 'loading' | 'skipped' | 'failed';

/** How long a loading tab is given to finish before it is left alone. */
export const LOADING_WAIT_MS = 10_000;
const LOADING_POLL_MS = 500;

/** Match pattern (`https://host/path*`) as a regular expression. `*` matches anything. */
export function matchPatternToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

export function urlMatches(url: string, patterns: readonly string[]): boolean {
  return patterns.some((p) => matchPatternToRegExp(p).test(url));
}

/**
 * The manifest's script entries that apply to `url`, isolated ones first: the
 * isolated script leaves a fresh nonce for the bridge, and the bridge started
 * after it retires the older one and takes that nonce.
 */
export function scriptsFor(
  url: string,
  contentScripts: readonly ManifestContentScript[],
): Array<{ files: string[]; world: 'ISOLATED' | 'MAIN' }> {
  const out: Array<{ files: string[]; world: 'ISOLATED' | 'MAIN' }> = [];
  for (const entry of contentScripts) {
    const files = (entry.js ?? []).filter((f) => typeof f === 'string' && f.length > 0);
    if (files.length === 0 || !urlMatches(url, entry.matches ?? [])) continue;
    out.push({ files, world: entry.world === 'MAIN' ? 'MAIN' : 'ISOLATED' });
  }
  return out.sort((a, b) => Number(a.world === 'MAIN') - Number(b.world === 'MAIN'));
}

export function createOpenTabsInjector(deps: OpenTabsInjectorDeps) {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  /** One injection per tab at a time, whoever asks (install event, startup, the side panel). */
  const running = new Map<number, Promise<InjectOutcome>>();

  const entries = () => deps.contentScripts() ?? [];
  const patterns = () => [...new Set(entries().flatMap((e) => e.matches ?? []))];

  async function ping(tabId: number): Promise<boolean> {
    try {
      return await deps.ping(tabId);
    } catch {
      return false;
    }
  }

  async function inject(tab: OpenTabInfo, wait: boolean): Promise<InjectOutcome> {
    const tabId = tab.id;
    if (typeof tabId !== 'number' || tab.discarded) return 'skipped';
    let current = tab;
    // A document still loading may yet get the manifest's own scripts: let it finish.
    for (let waited = 0; current.status === 'loading'; waited += LOADING_POLL_MS) {
      if (!wait || waited >= LOADING_WAIT_MS) return 'loading';
      await sleep(LOADING_POLL_MS);
      current = await deps.getTab(tabId);
      if (current.discarded) return 'skipped';
    }
    const url = current.url;
    if (!url) return 'skipped';
    const scripts = scriptsFor(url, entries());
    if (scripts.length === 0) return 'skipped';
    if (await ping(tabId)) return 'alive';
    for (const script of scripts) {
      await deps.executeScript({
        target: { tabId },
        files: script.files,
        world: script.world,
        injectImmediately: true,
      });
    }
    return 'injected';
  }

  function once(tab: OpenTabInfo, wait: boolean): Promise<InjectOutcome> {
    const tabId = tab.id;
    if (typeof tabId !== 'number') return Promise.resolve('skipped');
    const pending = running.get(tabId);
    if (pending) return pending;
    const run = inject(tab, wait)
      .catch((): InjectOutcome => 'failed')
      .finally(() => running.delete(tabId));
    running.set(tabId, run);
    return run;
  }

  return {
    /** Every open tab on our hosts: after install, update, re-enable or browser start. */
    async injectAll(): Promise<Map<number, InjectOutcome>> {
      const out = new Map<number, InjectOutcome>();
      const urls = patterns();
      if (urls.length === 0) return out;
      let tabs: OpenTabInfo[];
      try {
        tabs = await deps.queryTabs(urls);
      } catch {
        return out;
      }
      await Promise.all(
        tabs.map(async (tab) => {
          if (typeof tab.id === 'number') out.set(tab.id, await once(tab, true));
        }),
      );
      return out;
    },

    /** One tab, asked for by the side panel. A loading tab is not waited for. */
    async injectTab(tabId: number): Promise<InjectOutcome> {
      let tab: OpenTabInfo;
      try {
        tab = await deps.getTab(tabId);
      } catch {
        return 'failed';
      }
      return once({ ...tab, id: tabId }, false);
    },
  };
}

export type OpenTabsInjector = ReturnType<typeof createOpenTabsInjector>;

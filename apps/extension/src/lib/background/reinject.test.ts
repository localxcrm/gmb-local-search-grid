import { describe, expect, it, vi } from 'vitest';
import {
  createOpenTabsInjector,
  matchPatternToRegExp,
  scriptsFor,
  type OpenTabInfo,
  type ScriptInjection,
} from './reinject';

/** The shape `runtime.getManifest().content_scripts` has in the built extension. */
const MANIFEST = [
  { matches: ['https://www.google.com/maps/*'], js: ['content-scripts/maps.js'] },
  {
    matches: ['https://www.google.com/maps/*', 'https://www.google.com/search*'],
    js: ['content-scripts/network-bridge.js'],
    world: 'MAIN',
  },
  { matches: ['https://www.google.com/search*'], js: ['content-scripts/search.js'] },
];
const MAPS = 'https://www.google.com/maps/place/X/@1,2,15z';
const SEARCH = 'https://www.google.com/search?q=pizza&tbm=lcl';

function setup(tabs: OpenTabInfo[], alive: number[] = []) {
  const injections: ScriptInjection[] = [];
  const answering = new Set(alive);
  const state = new Map(tabs.map((t) => [t.id as number, { ...t }]));
  const deps = {
    contentScripts: vi.fn(() => MANIFEST),
    queryTabs: vi.fn(async () => [...state.values()].map((t) => ({ ...t }))),
    getTab: vi.fn(async (id: number) => {
      const tab = state.get(id);
      if (!tab) throw new Error('No tab with id');
      return { ...tab };
    }),
    ping: vi.fn(async (id: number) => answering.has(id)),
    executeScript: vi.fn(async (injection: ScriptInjection) => {
      const tab = state.get(injection.target.tabId);
      if (tab?.url?.startsWith('chrome-error://') || tab?.status === 'error') {
        throw new Error('Frame with ID 0 is showing error page');
      }
      injections.push(injection);
      // The injected isolated script answers pings from now on.
      if (injection.world === 'ISOLATED') answering.add(injection.target.tabId);
    }),
    sleep: vi.fn(async () => undefined),
  };
  return { injector: createOpenTabsInjector(deps), deps, injections, state, answering };
}

describe('match patterns', () => {
  it('matches our two host patterns and nothing wider', () => {
    const maps = matchPatternToRegExp('https://www.google.com/maps/*');
    expect(maps.test(MAPS)).toBe(true);
    expect(maps.test('https://www.google.com/maps/')).toBe(true);
    expect(maps.test('https://www.google.com/mapsXevil')).toBe(false);
    expect(maps.test('https://wwwXgoogle.com/maps/x')).toBe(false);
    expect(maps.test('https://evil.example/?u=https://www.google.com/maps/x')).toBe(false);
    expect(maps.test('http://www.google.com/maps/x')).toBe(false);
    expect(matchPatternToRegExp('https://www.google.com/search*').test(SEARCH)).toBe(true);
  });

  it('picks the files the manifest declares for a URL, the isolated script before the bridge', () => {
    expect(scriptsFor(MAPS, MANIFEST)).toEqual([
      { files: ['content-scripts/maps.js'], world: 'ISOLATED' },
      { files: ['content-scripts/network-bridge.js'], world: 'MAIN' },
    ]);
    expect(scriptsFor(SEARCH, MANIFEST)).toEqual([
      { files: ['content-scripts/search.js'], world: 'ISOLATED' },
      { files: ['content-scripts/network-bridge.js'], world: 'MAIN' },
    ]);
    expect(scriptsFor('https://www.google.com/travel', MANIFEST)).toEqual([]);
    expect(scriptsFor(MAPS, [{ matches: ['https://www.google.com/maps/*'] }])).toEqual([]);
  });
});

describe('injecting into tabs that were already open', () => {
  it('queries only our hosts and injects the manifest files into tabs without a content script', async () => {
    const { injector, deps, injections } = setup([
      { id: 1, url: MAPS, status: 'complete' },
      { id: 2, url: SEARCH, status: 'complete' },
    ]);
    const result = await injector.injectAll();
    expect(deps.queryTabs).toHaveBeenCalledWith([
      'https://www.google.com/maps/*',
      'https://www.google.com/search*',
    ]);
    expect(Object.fromEntries(result)).toEqual({ 1: 'injected', 2: 'injected' });
    const forTab = (id: number) =>
      injections
        .filter((i) => i.target.tabId === id)
        .map((i) => [i.world, i.files, i.injectImmediately]);
    expect(forTab(1)).toEqual([
      ['ISOLATED', ['content-scripts/maps.js'], true],
      ['MAIN', ['content-scripts/network-bridge.js'], true],
    ]);
    expect(forTab(2)).toEqual([
      ['ISOLATED', ['content-scripts/search.js'], true],
      ['MAIN', ['content-scripts/network-bridge.js'], true],
    ]);
    expect(injections).toHaveLength(4);
  });

  it('is idempotent: a tab whose content script answers the ping is never injected again', async () => {
    const { injector, injections, deps } = setup(
      [
        { id: 1, url: MAPS, status: 'complete' },
        { id: 2, url: MAPS, status: 'complete' },
      ],
      [2],
    );
    expect(Object.fromEntries(await injector.injectAll())).toEqual({ 1: 'injected', 2: 'alive' });
    expect(injections.map((i) => i.target.tabId)).toEqual([1, 1]);
    // Second pass (onInstalled and the worker start both ask): nothing more.
    expect(Object.fromEntries(await injector.injectAll())).toEqual({ 1: 'alive', 2: 'alive' });
    expect(await injector.injectTab(1)).toBe('alive');
    expect(injections).toHaveLength(2);
    expect(deps.executeScript).toHaveBeenCalledTimes(2);
  });

  it('two requests for the same tab at once inject once', async () => {
    const { injector, injections } = setup([{ id: 1, url: MAPS, status: 'complete' }]);
    const [a, b, c] = await Promise.all([
      injector.injectAll(),
      injector.injectTab(1),
      injector.injectAll(),
    ]);
    expect([a.get(1), b, c.get(1)]).toEqual(['injected', 'injected', 'injected']);
    expect(injections).toHaveLength(2);
  });

  it('waits for a loading tab, then injects only if no script showed up', async () => {
    const { injector, state, answering, injections, deps } = setup([
      { id: 1, url: MAPS, status: 'loading' },
      { id: 2, url: MAPS, status: 'loading' },
    ]);
    let polls = 0;
    deps.sleep.mockImplementation(async () => {
      polls++;
      if (polls === 2) {
        // Tab 1 finished loading and the manifest's own script started; tab 2 finished without one.
        state.get(1)!.status = 'complete';
        answering.add(1);
        state.get(2)!.status = 'complete';
      }
    });
    expect(Object.fromEntries(await injector.injectAll())).toEqual({ 1: 'alive', 2: 'injected' });
    expect(injections.map((i) => i.target.tabId)).toEqual([2, 2]);
    // The side panel does not wait for a loading tab.
    state.get(1)!.status = 'loading';
    answering.delete(1);
    expect(await injector.injectTab(1)).toBe('loading');
  });

  it('ignores discarded tabs, error pages, closed tabs and failing queries, silently', async () => {
    const { injector, deps, injections } = setup([
      { id: 1, url: MAPS, status: 'complete', discarded: true },
      { id: 2, url: MAPS, status: 'error' },
      { id: 3, status: 'complete' }, // URL not visible: not ours
      { id: 4, url: 'https://www.google.com/travel', status: 'complete' },
      { url: MAPS, status: 'complete' }, // no id
    ]);
    expect(Object.fromEntries(await injector.injectAll())).toEqual({
      1: 'skipped',
      2: 'failed',
      3: 'skipped',
      4: 'skipped',
    });
    expect(injections).toEqual([]);
    expect(await injector.injectTab(99)).toBe('failed'); // closed meanwhile
    deps.ping.mockRejectedValueOnce(new Error('Could not establish connection'));
    deps.queryTabs.mockRejectedValueOnce(new Error('boom'));
    expect((await injector.injectAll()).size).toBe(0);
  });
});

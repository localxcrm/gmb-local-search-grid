import { DEFAULT_PARSER_MAP } from '@gbp/maps-parser';
import type { BackgroundToContentMessage, PlaceDetails } from '@gbp/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  TEST_EXTENSION_ORIGIN,
  TEST_RUNTIME_ID,
  contentSender,
  createStorageArea,
  extensionPageSender,
} from '@/test/chrome-mock';
import { tabStateKey } from '../messaging/panel';
import { SETTINGS_KEY } from '../settings';
import { BADGE_OFF, createBackground } from './router';
import { TAB_INDEX_KEY, TabStore } from './tab-store';

const PLACE_URL = 'https://www.google.com/maps/place/Example/@1,2,15z';
const place: PlaceDetails = { name: 'Example', primaryCategory: 'Bakery', categories: ['Bakery'] };

function setup(settings?: Record<string, unknown>) {
  const session = createStorageArea();
  const sync = createStorageArea(settings ? { [SETTINGS_KEY]: settings } : {});
  const sent: Array<[number, BackgroundToContentMessage]> = [];
  const badges: Array<[number | undefined, string]> = [];
  const openSidePanel = vi.fn();
  const getParserMap = vi.fn(async () => ({
    map: DEFAULT_PARSER_MAP,
    origin: 'fallback' as const,
  }));
  const bg = createBackground({
    runtimeId: TEST_RUNTIME_ID,
    extensionOrigin: TEST_EXTENSION_ORIGIN,
    session,
    sync,
    now: () => 1_000,
    getParserMap,
    sendToTab: async (tabId, msg) => {
      sent.push([tabId, msg]);
    },
    setBadge: (tabId, text) => badges.push([tabId, text]),
    openSidePanel,
  });
  return { bg, session, sync, sent, badges, openSidePanel, getParserMap };
}

describe('background router', () => {
  it('ignores untrusted senders without replying', () => {
    const { bg } = setup();
    expect(bg.handleMessage({ type: 'ping' }, { id: 'other-extension' })).toBeNull();
    expect(
      bg.handleMessage({ type: 'ping' }, contentSender('https://evil.example/maps/place/x')),
    ).toBeNull();
    expect(bg.handleMessage({ type: 'ping' }, undefined)).toBeNull();
  });

  it('rejects invalid payloads from trusted senders', async () => {
    const { bg } = setup();
    await expect(bg.handleMessage({ type: 'nope' }, contentSender())).resolves.toEqual({
      ok: false,
      error: 'invalid_message',
    });
    // A panel message from a content script is not accepted either.
    await expect(
      bg.handleMessage({ type: 'panel/get-tab-state', tabId: 1 }, contentSender()),
    ).resolves.toMatchObject({ ok: false });
    // Content messages from the panel are rejected.
    await expect(
      bg.handleMessage({ type: 'tab/get-state' }, extensionPageSender()),
    ).resolves.toMatchObject({ ok: false });
  });

  it('serves the parser map and tab runtime state', async () => {
    const { bg, getParserMap } = setup();
    await expect(
      bg.handleMessage({ type: 'config/get-parser-map' }, contentSender()),
    ).resolves.toEqual({ ok: true, data: DEFAULT_PARSER_MAP });
    expect(getParserMap).toHaveBeenCalledOnce();
    await expect(bg.handleMessage({ type: 'tab/get-state' }, contentSender())).resolves.toEqual({
      ok: true,
      data: { enabled: true, clickOnly: false, activated: false, listCategories: 'all' },
    });
  });

  it('stores the detected place per tab, keyed by sender tab id', async () => {
    const { bg, session } = setup();
    const msg = { type: 'place/detected', url: PLACE_URL, source: 'network', place };
    await expect(bg.handleMessage(msg, contentSender(PLACE_URL, 9))).resolves.toEqual({
      ok: true,
      data: null,
    });
    expect(session.data.get(tabStateKey(9))).toMatchObject({ place, placeSource: 'network' });
    const reply = await bg.handleMessage(
      { type: 'panel/get-tab-state', tabId: 9 },
      extensionPageSender(),
    );
    expect(reply).toMatchObject({ ok: true, data: { tabId: 9, state: { place } } });
  });

  it('clears the place when the tab navigates to another route', async () => {
    const { bg, session } = setup();
    await bg.handleMessage(
      { type: 'place/detected', url: PLACE_URL, source: 'dom', place },
      contentSender(),
    );
    const sameRoute = 'https://www.google.com/maps/place/Example/@3,4,12z';
    await bg.handleMessage(
      { type: 'page/navigated', url: sameRoute, pageKind: 'maps_place' },
      contentSender(sameRoute),
    );
    expect(session.data.get(tabStateKey(7))).toMatchObject({ place });
    const other = 'https://www.google.com/maps/place/Other/@3,4,12z';
    await bg.handleMessage(
      { type: 'page/navigated', url: other, pageKind: 'maps_place' },
      contentSender(other),
    );
    expect(session.data.get(tabStateKey(7))).toMatchObject({ place: null, url: other });
  });

  it('refuses page data while click-only mode waits for a click', async () => {
    const { bg, session } = setup({
      version: 1,
      enabled: true,
      clickOnly: true,
      defaultKeyword: '',
    });
    const msg = { type: 'place/detected', url: PLACE_URL, source: 'dom', place };
    await expect(bg.handleMessage(msg, contentSender())).resolves.toEqual({
      ok: false,
      error: 'inactive',
    });
    await expect(bg.handleMessage({ type: 'tab/analyze' }, contentSender())).resolves.toEqual({
      ok: true,
      data: { enabled: true, clickOnly: true, activated: true, listCategories: 'all' },
    });
    await expect(bg.handleMessage(msg, contentSender())).resolves.toMatchObject({ ok: true });
    expect(session.data.get(tabStateKey(7))).toMatchObject({ place, activated: true });
  });

  it('opens the side panel synchronously and records the requested view', async () => {
    const { bg, session, openSidePanel } = setup();
    const reply = bg.handleMessage({ type: 'sidepanel/open', view: 'geogrid' }, contentSender());
    expect(openSidePanel).toHaveBeenCalledWith(7);
    await reply;
    expect(session.data.get(tabStateKey(7))).toMatchObject({
      view: 'geogrid',
      viewRequestedAt: 1_000,
    });
  });

  it('toggles a tab from the panel, updates the badge and notifies the tab', async () => {
    const { bg, sent, badges } = setup();
    const reply = await bg.handleMessage(
      { type: 'panel/set-tab-enabled', tabId: 4, enabled: false },
      extensionPageSender(),
    );
    expect(reply).toMatchObject({ ok: true, data: { runtime: { enabled: false } } });
    expect(badges).toContainEqual([4, BADGE_OFF]);
    expect(sent).toContainEqual([4, { type: 'tab/set-enabled', enabled: false }]);

    await bg.handleMessage({ type: 'panel/activate', tabId: 4 }, extensionPageSender());
    expect(sent).toContainEqual([4, { type: 'tab/activate' }]);
  });

  it('propagates a global switch to known tabs', async () => {
    const { bg, sync, sent, badges } = setup();
    // A tab that only asked for its state is still notified later.
    await bg.handleMessage({ type: 'tab/get-state' }, contentSender(PLACE_URL, 2));
    await sync.set({
      [SETTINGS_KEY]: { version: 1, enabled: false, clickOnly: false, defaultKeyword: '' },
    });
    await bg.onSettingsChanged();
    expect(badges).toContainEqual([undefined, BADGE_OFF]);
    expect(badges).toContainEqual([2, BADGE_OFF]);
    expect(sent).toContainEqual([2, { type: 'tab/set-enabled', enabled: false }]);
  });

  it('reads the settings once per message and once for a settings change', async () => {
    const { bg, sync } = setup();
    for (const tabId of [2, 3, 4]) {
      await bg.handleMessage({ type: 'tab/get-state' }, contentSender(PLACE_URL, tabId));
    }
    const get = vi.spyOn(sync, 'get');
    await bg.onSettingsChanged();
    expect(get).toHaveBeenCalledTimes(1);

    const messages: Array<[unknown, ReturnType<typeof contentSender>]> = [
      [{ type: 'tab/get-state' }, contentSender(PLACE_URL, 2)],
      [{ type: 'tab/analyze' }, contentSender(PLACE_URL, 2)],
      [
        { type: 'place/detected', url: PLACE_URL, source: 'dom', place },
        contentSender(PLACE_URL, 2),
      ],
      [{ type: 'panel/set-tab-enabled', tabId: 2, enabled: false }, extensionPageSender()],
      [{ type: 'panel/activate', tabId: 2 }, extensionPageSender()],
      [{ type: 'panel/get-tab-state', tabId: 2 }, extensionPageSender()],
    ];
    for (const [msg, sender] of messages) {
      get.mockClear();
      await expect(bg.handleMessage(msg, sender)).resolves.toMatchObject({ ok: true });
      expect(get, JSON.stringify(msg)).toHaveBeenCalledTimes(1);
    }
  });

  it('finds known tabs from an index key, without reading the whole session area', async () => {
    const { bg, session, sent } = setup();
    await bg.handleMessage({ type: 'tab/get-state' }, contentSender(PLACE_URL, 2));
    await bg.handleMessage({ type: 'tab/get-state' }, contentSender(PLACE_URL, 5));
    expect(session.data.get(TAB_INDEX_KEY)).toEqual([2, 5]);
    // Other data in the same area (a report, the vault session) is never read for this.
    await session.set({ 'report:entry:abc': { payload: 'x'.repeat(1000) } });
    const get = vi.spyOn(session, 'get');
    await bg.onSettingsChanged();
    expect(get.mock.calls.map(([keys]) => keys)).toEqual([tabStateKey(2), tabStateKey(5)]);
    expect(sent.map(([tabId]) => tabId)).toEqual([2, 5]);

    await bg.onTabRemoved(2);
    expect(session.data.get(TAB_INDEX_KEY)).toEqual([5]);
    expect(session.data.has(tabStateKey(2))).toBe(false);
    sent.length = 0;
    await bg.onSettingsChanged();
    expect(sent.map(([tabId]) => tabId)).toEqual([5]);
  });

  it('tab index: built once from stored state when missing, and kept across restarts', async () => {
    const session = createStorageArea();
    // State written by a version without the index.
    const old = new TabStore(session, () => 1);
    await old.update(8, (s) => s);
    await old.update(9, (s) => s);
    session.data.delete(TAB_INDEX_KEY);

    const get = vi.spyOn(session, 'get');
    const store = new TabStore(session, () => 2);
    expect((await store.knownTabIds()).sort()).toEqual([8, 9]);
    expect(get.mock.calls.filter(([keys]) => keys === null)).toHaveLength(1);
    expect(session.data.get(TAB_INDEX_KEY)).toEqual([8, 9]);

    // A restarted service worker reads the index key only.
    get.mockClear();
    const restarted = new TabStore(session, () => 3);
    expect(await restarted.knownTabIds()).toEqual([8, 9]);
    expect(get.mock.calls.map(([keys]) => keys)).toEqual([TAB_INDEX_KEY]);

    // Tabs added side by side all end up in the index.
    await Promise.all([10, 11, 12].map((id) => restarted.update(id, (s) => s)));
    expect((session.data.get(TAB_INDEX_KEY) as number[]).sort((a, b) => a - b)).toEqual([
      8, 9, 10, 11, 12,
    ]);
    await Promise.all([restarted.remove(8), restarted.update(13, (s) => s), restarted.remove(11)]);
    expect((session.data.get(TAB_INDEX_KEY) as number[]).sort((a, b) => a - b)).toEqual([
      9, 10, 12, 13,
    ]);
    expect(await new TabStore(session, () => 4).knownTabIds()).toHaveLength(4);
  });

  it('hands the "categories on the result list" setting to content scripts', async () => {
    const { bg, sync, sent } = setup();
    await bg.handleMessage({ type: 'tab/get-state' }, contentSender(PLACE_URL, 3));
    await sync.set({ [SETTINGS_KEY]: { listCategories: 'primary' } });
    // The options page changed it: known tabs are told to ask for their state again.
    await bg.onSettingsChanged();
    expect(sent).toContainEqual([3, { type: 'tab/set-enabled', enabled: true }]);
    await expect(
      bg.handleMessage({ type: 'tab/get-state' }, contentSender(PLACE_URL, 3)),
    ).resolves.toMatchObject({ ok: true, data: { enabled: true, listCategories: 'primary' } });
  });

  it('panel ping: answers from the tab, and puts the scripts into a tab that has none', async () => {
    const session = createStorageArea();
    const alive = new Set<number>([1]);
    const injectTab = vi.fn(async (tabId: number) => {
      if (tabId === 2) {
        alive.add(2);
        return 'injected';
      }
      return tabId === 3 ? 'loading' : 'failed';
    });
    const bg = createBackground({
      runtimeId: TEST_RUNTIME_ID,
      extensionOrigin: TEST_EXTENSION_ORIGIN,
      session,
      sync: createStorageArea(),
      now: () => 1_000,
      getParserMap: async () => ({ map: DEFAULT_PARSER_MAP, origin: 'fallback' as const }),
      sendToTab: async () => undefined,
      setBadge: () => undefined,
      openSidePanel: () => undefined,
      pingTab: async (tabId) => {
        if (tabId === 5) throw new Error('Could not establish connection');
        return alive.has(tabId);
      },
      injectTab,
    });
    const ping = (tabId: number) =>
      bg.handleMessage({ type: 'panel/ping-tab', tabId }, extensionPageSender());
    // A healthy tab is left alone.
    await expect(ping(1)).resolves.toEqual({ ok: true, data: { alive: true, loading: false } });
    expect(injectTab).not.toHaveBeenCalled();
    // Opened before the install: fixed from here, no reload needed.
    await expect(ping(2)).resolves.toEqual({ ok: true, data: { alive: true, loading: false } });
    expect(injectTab).toHaveBeenCalledWith(2);
    // Still loading: no verdict yet.
    await expect(ping(3)).resolves.toEqual({ ok: true, data: { alive: false, loading: true } });
    // Could not be fixed (error page, discarded): the panel offers "Reload tab".
    await expect(ping(4)).resolves.toEqual({ ok: true, data: { alive: false, loading: false } });
    await expect(ping(5)).resolves.toEqual({ ok: true, data: { alive: false, loading: false } });
    // Content scripts cannot ask for this.
    await expect(
      bg.handleMessage({ type: 'panel/ping-tab', tabId: 1 }, contentSender()),
    ).resolves.toMatchObject({ ok: false });
  });

  it('opens a listed result on the page only when that tab listed it', async () => {
    const { bg, sent } = setup();
    const listed = {
      name: 'Cafe Cometa',
      primaryCategory: 'Cafe',
      categories: ['Cafe'],
      featureId: '0x1:0xABC',
    };
    await bg.handleMessage(
      {
        type: 'places/listed',
        url: 'https://www.google.com/maps/search/cafe/',
        source: 'network',
        places: [listed],
      },
      contentSender('https://www.google.com/maps/search/cafe/', 6),
    );
    const open = (tabId: number, extra: Record<string, unknown>) =>
      bg.handleMessage({ type: 'panel/open-listed', tabId, ...extra }, extensionPageSender());
    await expect(open(6, { name: 'Cafe Cometa', featureId: '0x1:0xabc' })).resolves.toMatchObject({
      ok: true,
    });
    expect(sent).toContainEqual([
      6,
      { type: 'list/open', name: 'Cafe Cometa', featureId: '0x1:0xabc' },
    ]);
    const before = sent.length;
    // Not on this tab's list, or another tab: refused, nothing sent to the page.
    await expect(open(6, { name: 'Somewhere Else' })).resolves.toEqual({
      ok: false,
      error: 'not_listed',
    });
    await expect(open(6, { name: 'Cafe Cometa' })).resolves.toMatchObject({ ok: false });
    await expect(open(7, { name: 'Cafe Cometa', featureId: '0x1:0xabc' })).resolves.toMatchObject({
      ok: false,
    });
    expect(sent).toHaveLength(before);
    await expect(
      bg.handleMessage(
        { type: 'panel/open-listed', tabId: 6, name: 'Cafe Cometa', featureId: '0x1:0xabc' },
        contentSender(),
      ),
    ).resolves.toMatchObject({ ok: false });
  });

  it('forgets closed tabs', async () => {
    const { bg, session } = setup();
    await bg.handleMessage({ type: 'tab/analyze' }, contentSender(PLACE_URL, 5));
    expect(session.data.has(tabStateKey(5))).toBe(true);
    await bg.onTabRemoved(5);
    expect(session.data.has(tabStateKey(5))).toBe(false);
  });
});

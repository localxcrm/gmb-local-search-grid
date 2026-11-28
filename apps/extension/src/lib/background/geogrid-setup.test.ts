import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GeogridJob } from '../messaging/geogrid-messages';
import { TEST_EXTENSION_ORIGIN, TEST_RUNTIME_ID } from '../../test/chrome-mock';
import { createMemoryHistoryStore } from '../../test/history-store-memory';
import { makeScan } from '../../test/scan-fixture';
import { createGeogridModule, createJobBroadcaster, type PortLike } from './geogrid-setup';
import { createHistoryModule } from './history-setup';
import { createPageModules } from './modules';

function port(sender: PortLike['sender'], name = 'geogrid') {
  const listeners: Array<() => void> = [];
  return {
    name,
    sender,
    postMessage: vi.fn(),
    onDisconnect: { addListener: (cb: () => void) => listeners.push(cb) },
    disconnect: () => listeners.forEach((l) => l()),
  };
}

const job = (id: string, status: GeogridJob['status'] = 'running') =>
  ({ id, status, points: [] }) as unknown as GeogridJob;

function setup() {
  const store = createMemoryHistoryStore();
  const geogrid = createGeogridModule({
    store,
    dataForSeo: async () => {
      throw Object.assign(new Error('x'), { code: 'not_configured' });
    },
    alarms: { create: vi.fn(), clear: vi.fn() },
    now: () => 0,
    newId: () => 'j1',
    runtimeId: TEST_RUNTIME_ID,
    extensionOrigin: TEST_EXTENSION_ORIGIN,
  });
  const history = createHistoryModule({ store, now: () => 42 });
  return { store, geogrid, route: createPageModules([geogrid.pageModule, history]) };
}

afterEach(() => vi.useRealTimers());

describe('geogrid progress port', () => {
  it('only accepts our own extension pages', async () => {
    const { geogrid, store } = setup();
    await store.putJob({ ...job('j0', 'waiting'), params: {}, createdAt: 0 } as GeogridJob);
    const page = port({ id: TEST_RUNTIME_ID, url: `${TEST_EXTENSION_ORIGIN}/sidepanel.html` });
    const content = port({
      id: TEST_RUNTIME_ID,
      url: 'https://www.google.com/maps/',
      tab: { id: 3 },
    });
    const otherExt = port({ id: 'zzzz', url: 'chrome-extension://zzzz/x.html' });
    const web = port({ url: 'https://evil.example/', origin: 'https://evil.example' });
    const wrongName = port(
      { id: TEST_RUNTIME_ID, url: `${TEST_EXTENSION_ORIGIN}/sidepanel.html` },
      'other',
    );
    for (const p of [page, content, otherExt, web, wrongName]) geogrid.onConnect(p);
    await geogrid.engine.cancel('j0');

    expect(page.postMessage).toHaveBeenCalledWith({
      type: 'geogrid/job',
      job: expect.objectContaining({ id: 'j0', status: 'cancelled' }),
    });
    for (const p of [content, otherExt, web, wrongName])
      expect(p.postMessage).not.toHaveBeenCalled();
  });

  it('throttles progress per job and always sends the final state', () => {
    vi.useFakeTimers();
    let now = 1000;
    const b = createJobBroadcaster(250, () => now);
    const p = port(undefined);
    b.ports.add(p);
    b.push(job('a')); // sent
    b.push(job('a')); // queued
    b.push(job('a')); // replaces the queued one
    expect(p.postMessage).toHaveBeenCalledTimes(1);
    now += 250;
    vi.advanceTimersByTime(250);
    expect(p.postMessage).toHaveBeenCalledTimes(2);
    b.push(job('a', 'done')); // finished: immediate
    expect(p.postMessage).toHaveBeenCalledTimes(3);
    p.disconnect();
  });
});

describe('geogrid and history routes', () => {
  it('reports a missing DataForSEO key as an error code', async () => {
    const params = {
      target: { name: 'Joe', lat: 1, lng: 2 },
      keywords: ['pizza'],
      gridSize: 3,
      spacing: { value: 0.5, unit: 'mi' },
      zoom: 15,
      mode: 'live',
      languageCode: 'en',
      device: 'desktop',
      depth: 20,
    };
    const { route } = setup();
    const estimate = await route({ type: 'geogrid/estimate', params });
    expect(estimate).toMatchObject({ ok: true, data: { points: 9 } });
    const cost = (estimate as { data: { estimatedCost: number } }).data.estimatedCost;
    expect(await route({ type: 'geogrid/start', params, confirmedCost: cost })).toEqual({
      ok: false,
      error: 'not_configured',
    });
    expect(await route({ type: 'geogrid/start', params: { ...params, gridSize: 4 } })).toEqual({
      ok: false,
      error: 'invalid_message',
    });
  });

  it('lists, exports and imports scans', async () => {
    const { route, store } = setup();
    await store.putScans([makeScan('a', 1, [1, 2, 3, 4, 5, 6, 7, 8, 9])]);
    const listed = await route({ type: 'history/list' });
    expect(listed).toMatchObject({
      ok: true,
      data: { scans: [{ id: 'a' }], facets: { places: [{ name: 'Joe Pizza' }] } },
    });
    expect((listed as { data: { scans: object[] } }).data.scans[0]).not.toHaveProperty('points');
    const exported = (await route({ type: 'history/export', ids: ['a'] })) as {
      data: { exportedAt: number };
    };
    expect(exported.data.exportedAt).toBe(42);
    await route({ type: 'history/delete', id: 'a' });
    expect(await route({ type: 'history/get', id: 'a' })).toEqual({
      ok: false,
      error: 'not_found',
    });
    expect(await route({ type: 'history/import', text: JSON.stringify(exported.data) })).toEqual({
      ok: true,
      data: { imported: 1 },
    });
    expect(await route({ type: 'history/import', text: '{}' })).toEqual({
      ok: false,
      error: 'invalid_file',
    });
  });
});

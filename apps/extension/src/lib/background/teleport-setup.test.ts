import type { PlaceDetails } from '@gbp/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  TeleportRequestSchema,
  buildTeleportUrl,
  isTeleportSearch,
  type TeleportStatus,
} from '../messaging/teleport-messages';
import { createStorageArea } from '../../test/chrome-mock';
import { createTeleportModule } from './teleport-setup';

const TARGET = { name: 'Joe Pizza', cid: '42', lat: 40.7, lng: -74 };
const start = {
  type: 'teleport/start',
  keyword: 'pizza near me',
  lat: 40.71234567,
  lng: -74.0012,
  zoom: 15,
  target: TARGET,
  tabId: 99,
};

function setup() {
  let now = 1_000_000;
  const session = createStorageArea();
  const createTab = vi.fn(async (_tabId: number, _url: string) => ({ id: 99 }));
  const activateTab = vi.fn(async () => undefined);
  const module = createTeleportModule({
    session,
    createTab,
    activateTab,
    now: () => now,
    newId: () => 's1',
  });
  const send = (msg: unknown) => {
    const parsed = module.pageModule.schema.safeParse(msg);
    if (!parsed.success) throw new Error('bad message');
    return module.pageModule.handle(parsed.data);
  };
  return {
    module,
    createTab,
    activateTab,
    send,
    tick: (ms: number) => (now += ms),
    status: async () =>
      ((await send({ type: 'teleport/status' })) as { data: TeleportStatus }).data,
  };
}

const place = (name: string, extra: Partial<PlaceDetails> = {}): PlaceDetails => ({
  name,
  primaryCategory: 'Pizza',
  categories: ['Pizza'],
  ...extra,
});

describe('teleport', () => {
  it('builds the Maps search URL', () => {
    expect(buildTeleportUrl(' pizza  near me ', 40.71234567, -74.0012, 15)).toBe(
      'https://www.google.com/maps/search/pizza+near+me/@40.7123457,-74.0012000,15z',
    );
    expect(buildTeleportUrl('café & bar/2', 1, 2, 14.6)).toBe(
      'https://www.google.com/maps/search/caf%C3%A9+%26+bar%2F2/@1.0000000,2.0000000,15z',
    );
  });

  it('navigates the tab and pre-activates it', async () => {
    const t = setup();
    const reply = await t.send(start);
    expect(reply.ok).toBe(true);
    expect(t.createTab).toHaveBeenCalledWith(
      99,
      'https://www.google.com/maps/search/pizza+near+me/@40.7123457,-74.0012000,15z',
    );
    expect(t.activateTab).toHaveBeenCalledWith(99);
  });

  it('has no limit: teleports back to back, well past 30 in an hour', async () => {
    const t = setup();
    for (let i = 0; i < 40; i++) {
      expect((await t.send({ ...start, keyword: `pizza ${i}` })).ok).toBe(true);
    }
    expect(t.createTab).toHaveBeenCalledTimes(40);
    // The last one is the session shown in the panel.
    expect((await t.status()).session?.keyword).toBe('pizza 39');
  });

  it('no longer accepts the multi-point queue messages', () => {
    const queueStart = {
      type: 'teleport/queue-start',
      keyword: 'pizza',
      zoom: 15,
      target: TARGET,
      points: [{ lat: 40.7, lng: -74 }],
      tabId: 99,
    };
    expect(TeleportRequestSchema.safeParse(queueStart).success).toBe(false);
    expect(TeleportRequestSchema.safeParse({ type: 'teleport/queue-cancel' }).success).toBe(false);
  });

  it('reads the position from the results the tab loaded, or reports it absent', async () => {
    const t = setup();
    await t.send(start);
    const url = 'https://www.google.com/maps/search/pizza+near+me/@40.71,-74.0,15z';
    t.module.onPlacesListed(5, url, [place('Joe Pizza', { cid: '42' })]); // other tab
    t.module.onPlacesListed(99, url, [place('A'), place('B'), place('Joe', { cid: '42' })]);
    await vi.waitFor(async () => expect((await t.status()).session?.result).toBeDefined());
    expect((await t.status()).session?.result).toMatchObject({
      rank: 3,
      loaded: 3,
      matchedBy: 'cid',
    });

    t.module.onPlacesListed(99, url, [place('A'), place('B')]);
    await vi.waitFor(async () => expect((await t.status()).session?.result?.loaded).toBe(2));
    expect((await t.status()).session?.result?.rank).toBeNull();

    // Ignored on a non-search page of the same tab.
    t.module.onPlacesListed(99, 'https://www.google.com/maps/place/X', [
      place('Joe', { cid: '42' }),
    ]);
    await new Promise((r) => setTimeout(r, 10));
    expect((await t.status()).session?.result?.loaded).toBe(2);
  });

  it('keeps the result when the user searches something else in the same tab afterwards', async () => {
    const t = setup();
    await t.send(start);
    const url = buildTeleportUrl(start.keyword, start.lat, start.lng, start.zoom);
    t.module.onPlacesListed(99, url, [place('A'), place('Joe', { cid: '42' })]);
    await vi.waitFor(async () => expect((await t.status()).session?.result?.rank).toBe(2));

    t.module.onPlacesListed(99, 'https://www.google.com/maps/search/sushi/@40.71,-74.0,15z', [
      place('Joe', { cid: '42' }),
    ]);
    t.module.onPlacesListed(
      99,
      'https://www.google.com/maps/search/pizza+near+me/@48.85,2.35,15z',
      [place('Joe', { cid: '42' })],
    );
    await new Promise((r) => setTimeout(r, 10));
    expect((await t.status()).session?.result).toMatchObject({ rank: 2, loaded: 2 });
  });

  it('recognises the search a teleport asked for', () => {
    const url = buildTeleportUrl('pizza near me', 40.7123457, -74.0012, 15);
    expect(isTeleportSearch(url, 'pizza near me', 40.7123457, -74.0012)).toBe(true);
    // Maps may rewrite the URL a little: case, spaces, a slightly moved center, extra data.
    expect(
      isTeleportSearch(
        'https://www.google.com/maps/search/Pizza%20Near%20Me/@40.714,-74.003,14z/data=!3m1!4b1',
        ' pizza  near me ',
        40.7123457,
        -74.0012,
      ),
    ).toBe(true);
    // No center in the URL: the term alone decides.
    expect(isTeleportSearch('https://www.google.com/maps/search/pizza', 'pizza', 1, 2)).toBe(true);

    expect(isTeleportSearch(url, 'sushi', 40.7123457, -74.0012)).toBe(false);
    expect(isTeleportSearch(url, 'pizza near me', 40.73, -74.0012)).toBe(false);
    expect(isTeleportSearch('https://www.google.com/maps/place/X', 'pizza', 1, 2)).toBe(false);
    expect(isTeleportSearch('https://www.google.com/maps/search/%E0%A4%A', 'pizza', 1, 2)).toBe(
      false,
    );
    expect(isTeleportSearch('not a url', 'pizza', 1, 2)).toBe(false);
  });
});

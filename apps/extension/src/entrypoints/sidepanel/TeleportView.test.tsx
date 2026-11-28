// @vitest-environment happy-dom
import type { PlaceDetails } from '@gbp/shared';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPageModules } from '@/lib/background/modules';
import { createTeleportModule } from '@/lib/background/teleport-setup';
import { createModuleClient } from '@/lib/messaging/module-client';
import { buildTeleportUrl } from '@/lib/messaging/teleport-messages';
import { createStorageArea } from '@/test/chrome-mock';
import { click, mount, settle, submit, typeInto } from '@/test/react';
import { TELEPORT_RANGES_KM, TeleportView, teleportTarget } from './TeleportView';

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

const PLACE = {
  name: 'Joe Pizza',
  primaryCategory: 'Pizza',
  categories: ['Pizza'],
  cid: '42',
  lat: 40.71,
  lng: -73.99,
} as PlaceDetails;
const listed = (name: string, extra: Partial<PlaceDetails> = {}) =>
  ({ name, primaryCategory: 'Pizza', categories: ['Pizza'], ...extra }) as PlaceDetails;

const TAB_ID = 99;

async function setup(opts: { place?: PlaceDetails | null; allowed?: boolean } = {}) {
  let now = 1_000_000;
  const createTab = vi.fn(async (_tabId: number, _url: string) => ({ id: TAB_ID }));
  const module = createTeleportModule({
    session: createStorageArea(),
    createTab,
    activateTab: async () => undefined,
    now: () => now,
    newId: () => 's1',
  });
  const route = createPageModules([module.pageModule]);
  const client = createModuleClient(async (m) => route(m));
  let notify: (() => void) | null = null;
  const render = (place: PlaceDetails | null) => (
    <TeleportView
      place={place}
      tabId={TAB_ID}
      client={client}
      defaultKeyword="pizza"
      subscribe={(cb) => {
        notify = cb;
        return () => undefined;
      }}
    />
  );
  view = mount(render(opts.place === undefined ? PLACE : opts.place));
  await settle();
  return {
    module,
    createTab,
    tick: (ms: number) => (now += ms),
    notify: async () => {
      // onPlacesListed stores the result asynchronously, then storage notifies the panel.
      await settle();
      await act(async () => notify?.());
      await settle();
    },
    /** Simulates the panel losing the live place, as the router does once Teleport navigates the tab. */
    rerenderWithPlace: async (place: PlaceDetails | null) => {
      view!.rerender(render(place));
      await settle();
    },
  };
}

describe('TeleportView', () => {
  it('needs the business open in the tab', async () => {
    expect(teleportTarget(null)).toBeNull();
    expect(teleportTarget({ ...PLACE, lat: undefined } as PlaceDetails)).toBeNull();
    await setup({ place: null });
    expect(view!.container.textContent).toContain('Open the business profile');
  });

  it('opens one Maps search tab at the chosen point and shows the position', async () => {
    const t = await setup();
    await typeInto(view!.$('input[name="lat"]'), '40.72');
    await typeInto(view!.$('input[name="lng"]'), '-74');
    await submit(view!.$('form'));
    expect(t.createTab).toHaveBeenCalledTimes(1);
    expect(t.createTab).toHaveBeenCalledWith(TAB_ID, buildTeleportUrl('pizza', 40.72, -74, 15));
    expect(view!.$('[data-testid="teleport-result"]')?.textContent).toContain('Waiting for Maps');

    const url = 'https://www.google.com/maps/search/pizza/@40.72,-74,15z';
    t.module.onPlacesListed(TAB_ID, url, [listed('A'), listed('B'), listed('Joe', { cid: '42' })]);
    await t.notify();
    expect(view!.$('[data-testid="teleport-result"]')?.textContent).toContain(
      'Position #3 among the first 3 results Maps loaded.',
    );
  });

  it('keeps working after the teleport navigates this tab away from the profile', async () => {
    const t = await setup();
    await submit(view!.$('form'));
    // The router clears the place once the tab lands on the search page.
    await t.rerenderWithPlace(null);
    expect(view!.container.textContent).not.toContain('Open the business profile');
    t.module.onPlacesListed(TAB_ID, 'https://www.google.com/maps/search/pizza', [
      listed('A'),
      listed('Joe', { cid: '42' }),
    ]);
    await t.notify();
    expect(view!.$('[data-testid="teleport-result"]')?.textContent).toContain(
      'Position #2 among the first 2 results Maps loaded.',
    );
  });

  it('opened on the search tab, falls back to the business of the last teleport', async () => {
    const first = await setup();
    await submit(view!.$('form'));
    view!.unmount();
    // A fresh panel on the same service worker, with no profile in the tab.
    view = mount(<></>);
    const client = createModuleClient(async (m) => createPageModules([first.module.pageModule])(m));
    view.rerender(
      <TeleportView
        place={null}
        tabId={TAB_ID}
        client={client}
        defaultKeyword="pizza"
        subscribe={() => () => undefined}
      />,
    );
    await settle();
    expect(view.container.textContent).not.toContain('Open the business profile');
    expect(view.$('[data-testid="teleport-result"]')).not.toBeNull();
  });

  it('says when the business is not among the loaded results', async () => {
    const t = await setup();
    await submit(view!.$('form'));
    t.module.onPlacesListed(TAB_ID, 'https://www.google.com/maps/search/pizza', [listed('A')]);
    await t.notify();
    expect(view!.$('[data-testid="teleport-result"]')?.textContent).toContain(
      'Not in the first 1 loaded results.',
    );
  });

  it('lets the user teleport again right away, with another keyword or range', async () => {
    const t = await setup();
    await submit(view!.$('form'));
    const go = () =>
      [...view!.container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Teleport',
      ) as HTMLButtonElement;
    expect(go().disabled).toBe(false);
    expect(view!.$('[data-testid="teleport-remaining"]')).toBeNull();
    expect(view!.$('input[name="multi"]')).toBeNull();

    await typeInto(view!.$('input[name="keyword"]'), 'pizza delivery');
    await click(view!.$('[data-range="10"]'));
    expect(go().disabled).toBe(false);
    await submit(view!.$('form'));
    await submit(view!.$('form'));
    expect(t.createTab).toHaveBeenCalledTimes(3);
    expect(t.createTab).toHaveBeenLastCalledWith(
      TAB_ID,
      buildTeleportUrl('pizza delivery', PLACE.lat!, PLACE.lng!, 15),
    );
    expect(view!.container.textContent).not.toContain('Wait 20 seconds');
  });

  it('picks the point with a map click (fallback map)', async () => {
    await setup();
    const svg = view!.$('[data-testid="fallback-map"] svg')!;
    svg.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 320, height: 320, right: 320, bottom: 320 }) as DOMRect;
    await act(async () => {
      svg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 160, clientY: 10 }));
    });
    const lat = Number((view!.$('input[name="lat"]') as HTMLInputElement).value);
    expect(lat).toBeGreaterThan(40.71);
    expect(view!.$('[data-testid="map-marker"]')).not.toBeNull();
  });
});

describe('TeleportView: map range', () => {
  const clickTop = async () => {
    const svg = view!.$('[data-testid="fallback-map"] svg')!;
    svg.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 320, height: 320, right: 320, bottom: 320 }) as DOMRect;
    await act(async () => {
      svg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 160, clientY: 0 }));
    });
    return Number((view!.$('input[name="lat"]') as HTMLInputElement).value);
  };
  const kmNorth = (lat: number) => (lat - PLACE.lat!) * 111.32;

  it('opens about 3 km around the business and reaches farther with the range selector', async () => {
    await setup();
    const ranges = [...view!.container.querySelectorAll('[data-range]')];
    expect(TELEPORT_RANGES_KM).toEqual([3, 10, 25, 50]);
    expect(ranges.map((b) => b.textContent)).toEqual(['3 km', '10 km', '25 km', '50 km']);
    expect(view!.$('[data-range="3"]')?.getAttribute('aria-pressed')).toBe('true');
    // The top edge of the map is the range plus the padding around the area.
    const near = kmNorth(await clickTop());
    expect(near).toBeGreaterThan(3);
    expect(near).toBeLessThan(5);

    await click(view!.$('[data-range="25"]'));
    expect(view!.$('[data-range="25"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(view!.$('[data-range="3"]')?.getAttribute('aria-pressed')).toBe('false');
    const far = kmNorth(await clickTop());
    expect(far).toBeGreaterThan(25);
    expect(far).toBeLessThan(40);

    await click(view!.$('[data-range="50"]'));
    expect(kmNorth(await clickTop())).toBeGreaterThan(50);
  });

  it('keeps the point already chosen when the range changes', async () => {
    await setup();
    const lat = await clickTop();
    await click(view!.$('[data-range="10"]'));
    expect(Number((view!.$('input[name="lat"]') as HTMLInputElement).value)).toBe(lat);
    expect(view!.$('[data-testid="map-marker"]')).not.toBeNull();
  });
});

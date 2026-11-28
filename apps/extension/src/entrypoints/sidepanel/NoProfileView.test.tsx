// @vitest-environment happy-dom
import type { PlaceDetails } from '@gbp/shared';
import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, mount } from '@/test/react';
import { NoProfileView, PROFILE_WAIT_MS, StaleTabNotice } from './NoProfileView';

let view: ReturnType<typeof mount> | null = null;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  view?.unmount();
  view = null;
  vi.useRealTimers();
});

const places: PlaceDetails[] = [
  {
    name: 'Padaria Sol',
    primaryCategory: 'Bakery',
    categories: ['Bakery', 'Café', 'Pastry shop'],
    featureId: '0x1:0x2',
    rating: 4.6,
    reviewCount: 120,
  },
  { name: 'Padaria Lua', primaryCategory: 'Bakery', categories: ['Bakery'], rating: 4 },
  { name: 'Ad Bakery', primaryCategory: 'Bakery', categories: ['Bakery'], partial: true },
];

const base = { pageKey: '7:search:bakery', places, onOpen: () => {}, onReadAgain: () => {} };

describe('NoProfileView', () => {
  it('on a result list: the loaded results, to pick one from', async () => {
    const onOpen = vi.fn();
    view = mount(<NoProfileView {...base} pageKind="maps_search" onOpen={onOpen} />);
    expect(view.container.textContent).toContain('Pick a business to see its details');
    expect(view.container.textContent).not.toContain('Waiting');
    const rows = [...view.container.querySelectorAll('[data-testid="listed-place"]')];
    expect(rows.map((r) => r.textContent)).toEqual([
      'Padaria Sol★ Bakery · +2 secondary · 4.6 ★ (120)',
      'Padaria Lua★ Bakery · 4.0 ★',
      'Ad Bakery★ Bakery',
    ]);
    vi.useRealTimers();
    await click(rows[1]!);
    expect(onOpen).toHaveBeenCalledWith(places[1]);
  });

  it('the same on the Local Finder and on a local pack', () => {
    for (const pageKind of ['local_finder', 'serp_pack'] as const) {
      const v = mount(<NoProfileView {...base} pageKind={pageKind} />);
      expect(v.container.querySelectorAll('[data-testid="listed-place"]')).toHaveLength(3);
      v.unmount();
    }
  });

  it('on a list page with nothing read: says so and offers to read the page again', async () => {
    const onReadAgain = vi.fn();
    view = mount(
      <NoProfileView {...base} pageKind="maps_search" places={[]} onReadAgain={onReadAgain} />,
    );
    expect(view.$('[data-testid="list-empty"]')?.textContent).toContain(
      'No business results were read on this page yet.',
    );
    vi.useRealTimers();
    await click(view.$('button'));
    expect(onReadAgain).toHaveBeenCalledOnce();
  });

  it('on the map without a search: a short hint, no list, no waiting', () => {
    view = mount(<NoProfileView {...base} pageKind="other" />);
    expect(view.$('[data-testid="maps-home"]')?.textContent).toBe(
      'Search for a business or open a profile on the map',
    );
    expect(view.$('button')).toBeNull();
    act(() => vi.advanceTimersByTime(PROFILE_WAIT_MS * 2));
    expect(view.$('[data-testid="profile-timeout"]')).toBeNull();
  });

  it('on a profile page: waits about 8 s, then offers "Read this page again"', async () => {
    const onReadAgain = vi.fn();
    view = mount(
      <NoProfileView
        {...base}
        pageKind="maps_place"
        pageKey="7:place:a"
        onReadAgain={onReadAgain}
      />,
    );
    expect(view.$('[data-testid="profile-waiting"]')?.textContent).toBe(
      'Waiting for a business profile…',
    );
    // The loaded results are not offered while a profile is open.
    expect(view.$('[data-testid="listed-places"]')).toBeNull();
    act(() => vi.advanceTimersByTime(PROFILE_WAIT_MS - 1));
    expect(view.$('[data-testid="profile-waiting"]')).not.toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(view.$('[data-testid="profile-waiting"]')).toBeNull();
    expect(view.$('[data-testid="profile-timeout"]')?.textContent).toContain(
      'This profile could not be read yet.',
    );
    vi.useRealTimers();
    await click(view.$('[data-testid="profile-timeout"] button'));
    expect(onReadAgain).toHaveBeenCalledOnce();
  });

  it('the wait starts over when the tab shows another profile', () => {
    function Switcher() {
      const [key, setKey] = useState('7:place:a');
      return (
        <>
          <button id="next" type="button" onClick={() => setKey('7:place:b')} />
          <NoProfileView {...base} pageKind="maps_place" pageKey={key} />
        </>
      );
    }
    view = mount(<Switcher />);
    act(() => vi.advanceTimersByTime(PROFILE_WAIT_MS));
    expect(view.$('[data-testid="profile-timeout"]')).not.toBeNull();
    act(() => view!.$<HTMLButtonElement>('#next')!.click());
    expect(view.$('[data-testid="profile-waiting"]')).not.toBeNull();
    expect(view.$('[data-testid="profile-timeout"]')).toBeNull();
  });
});

describe('StaleTabNotice', () => {
  it('explains the tab predates the install and reloads it on click', async () => {
    const onReload = vi.fn();
    view = mount(<StaleTabNotice onReload={onReload} />);
    expect(view.container.textContent).toContain(
      'This tab was opened before the extension was installed or updated',
    );
    expect(view.$('button')?.textContent).toBe('Reload tab');
    vi.useRealTimers();
    await click(view.$('button'));
    expect(onReload).toHaveBeenCalledOnce();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { isAllowedPageUrl } from '../urls';
import { MAPS_HOME_URL, handleActionClick } from './action-click';

function deps() {
  return {
    openPanel: vi.fn(),
    navigate: vi.fn(async (_tabId: number, _url: string): Promise<unknown> => ({})),
    openTab: vi.fn(async (): Promise<{ id?: number } | undefined> => ({ id: 77 })),
    movePanel: vi.fn(),
  };
}

describe('click on the toolbar icon', () => {
  it('on any other page: opens the panel and sends this same tab to Google Maps', async () => {
    const d = deps();
    // Without the `tabs` permission Chrome hides the URL of pages outside our hosts.
    await handleActionClick({ id: 42, windowId: 7, index: 2 }, d);
    expect(d.openPanel).toHaveBeenCalledExactlyOnceWith(42);
    // The panel belongs to tab 42, so the map must open there for both to show together.
    expect(d.navigate).toHaveBeenCalledExactlyOnceWith(42, MAPS_HOME_URL);
    expect(d.openTab).not.toHaveBeenCalled();
    expect(d.movePanel).not.toHaveBeenCalled();
  });

  it.each([
    'https://www.google.com/maps/place/Padaria/@1,2,17z',
    'https://www.google.com/maps/search/padaria',
    'https://www.google.com/search?q=padaria&tbm=lcl',
  ])('on %s: only opens the panel', async (url) => {
    const d = deps();
    await handleActionClick({ id: 1, url, windowId: 1, index: 0 }, d);
    expect(d.openPanel).toHaveBeenCalledExactlyOnceWith(1);
    expect(d.navigate).not.toHaveBeenCalled();
    expect(d.openTab).not.toHaveBeenCalled();
    expect(d.movePanel).not.toHaveBeenCalled();
  });

  it('opens the panel synchronously, before navigating, inside the click gesture', () => {
    const order: string[] = [];
    void handleActionClick(
      { id: 1, windowId: 1, index: 0 },
      {
        openPanel: () => order.push('panel'),
        navigate: async () => order.push('navigate'),
        openTab: async () => {
          order.push('tab');
          return { id: 2 };
        },
        movePanel: () => order.push('move'),
      },
    );
    expect(order).toEqual(['panel', 'navigate']);
  });

  it('when the tab cannot be navigated, opens Google Maps in a new tab beside it', async () => {
    const d = deps();
    d.navigate.mockRejectedValueOnce(new Error('Cannot access contents of the page'));
    await handleActionClick({ id: 42, windowId: 7, index: 2 }, d);
    expect(d.openTab).toHaveBeenCalledExactlyOnceWith({
      url: MAPS_HOME_URL,
      windowId: 7,
      index: 3,
    });
    expect(d.movePanel).toHaveBeenCalledExactlyOnceWith(42, 77);
  });

  it('leaves the panel where it is when neither works', async () => {
    const d = deps();
    d.navigate.mockRejectedValueOnce(new Error('no'));
    d.openTab.mockResolvedValueOnce(undefined);
    await handleActionClick({ id: 42, windowId: 7, index: 2 }, d);
    expect(d.openPanel).toHaveBeenCalledExactlyOnceWith(42);
    expect(d.movePanel).not.toHaveBeenCalled();
  });

  it('a tab without an id still gets Google Maps, in a new tab', async () => {
    const d = deps();
    await handleActionClick({}, d);
    expect(d.openPanel).not.toHaveBeenCalled();
    expect(d.navigate).not.toHaveBeenCalled();
    expect(d.openTab).toHaveBeenCalledExactlyOnceWith({ url: MAPS_HOME_URL });
    expect(d.movePanel).toHaveBeenCalledExactlyOnceWith(undefined, 77);
  });

  it('the destination is a page the extension runs on', () => {
    expect(MAPS_HOME_URL).toBe('https://www.google.com/maps/');
  });

  it('the destination matches the host permissions and content scripts (trailing slash)', () => {
    // Without it Chrome never injects anything into the tab: regression guard for a
    // bug where the toolbar icon opened a page the extension could not run on,
    // silently, until the user reloaded it by hand.
    expect(isAllowedPageUrl(MAPS_HOME_URL)).toBe(true);
    expect(new URL(MAPS_HOME_URL).pathname.startsWith('/maps/')).toBe(true);
  });
});

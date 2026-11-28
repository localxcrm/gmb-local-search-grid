import { isAllowedPageUrl } from '@/lib/urls';

/**
 * Where the toolbar icon sends a user who is not on a page the extension works on.
 * The trailing slash matters: without it the URL falls outside `host_permissions`
 * and the content scripts' own `matches` (`https://www.google.com/maps/*`), so Chrome
 * never injects anything into the new tab until the user reloads it by hand.
 */
export const MAPS_HOME_URL = 'https://www.google.com/maps/';

export interface ActionClickTab {
  id?: number | undefined;
  /** Only present for pages covered by the host permissions (no `tabs` permission). */
  url?: string | undefined;
  windowId?: number | undefined;
  index?: number | undefined;
}

export interface ActionClickDeps {
  /** Must run synchronously: Chrome only opens the panel inside the click's user gesture. */
  openPanel: (tabId: number) => void;
  /**
   * Sends this tab to Google Maps. Rejects when Chrome refuses (a page no extension
   * may navigate), and a new tab is opened instead.
   */
  navigate: (tabId: number, url: string) => Promise<unknown>;
  /** Fallback only. Resolves with the new tab (undefined when it could not be created). */
  openTab: (options: {
    url: string;
    windowId?: number;
    index?: number;
  }) => Promise<{ id?: number | undefined } | undefined>;
  /**
   * Best effort, outside the gesture: shows the panel on the new Maps tab, which
   * becomes the active one, and only then turns it off on `from`.
   */
  movePanel: (from: number | undefined, to: number) => void;
}

/**
 * A click on the toolbar icon: the side panel opens for this tab only (it
 * does not follow the user to other tabs), and unless the tab already shows
 * Google Maps or a Google search, this same tab goes to Google Maps, so the
 * map and the panel open together. A new tab cannot get the panel: Chrome
 * only opens it inside the click's gesture, which ends before the tab exists.
 * Only when the tab cannot be navigated does Google Maps open in a new tab.
 */
export async function handleActionClick(tab: ActionClickTab, deps: ActionClickDeps): Promise<void> {
  // Before any await: this is the part that needs the click's gesture.
  if (tab.id !== undefined) deps.openPanel(tab.id);
  if (isAllowedPageUrl(tab.url)) return;
  if (tab.id !== undefined) {
    try {
      await deps.navigate(tab.id, MAPS_HOME_URL);
      return;
    } catch {
      // Fall through to a new tab.
    }
  }
  const created = await deps.openTab({
    url: MAPS_HOME_URL,
    ...(tab.windowId !== undefined ? { windowId: tab.windowId } : {}),
    ...(tab.index !== undefined ? { index: tab.index + 1 } : {}),
  });
  if (typeof created?.id === 'number') deps.movePanel(tab.id, created.id);
}

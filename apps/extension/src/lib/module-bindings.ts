import { browser } from 'wxt/browser';
import { loadGeogridPrefs, saveGeogridPrefs, type GeogridPrefs } from './geogrid/radius';
import { loadedDataKey } from './messaging/browser-data-messages';
import { GEOGRID_PORT, GeogridJobSchema, type GeogridJob } from './messaging/geogrid-messages';
import { createModuleClient, type ModuleClient } from './messaging/module-client';
import { TELEPORT_SESSION_KEY } from './messaging/teleport-messages';
import { REPORT_PAGE, createReportOpener, type ReportOpener } from './report/open';
import { loadSettings } from './settings';

/** Real browser bindings of the geogrid, history and teleport routes for the side panel. */

export function browserModuleClient(): ModuleClient {
  return createModuleClient((m) => browser.runtime.sendMessage(m));
}

/**
 * Live job snapshots over a port. The port drops when the service worker
 * restarts; it is opened again after a short pause until unsubscribed.
 */
export function subscribeGeogridJobs(onJob: (job: GeogridJob) => void): () => void {
  let closed = false;
  let port: ReturnType<typeof browser.runtime.connect> | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const open = () => {
    if (closed) return;
    port = browser.runtime.connect({ name: GEOGRID_PORT });
    port.onMessage.addListener((message: unknown) => {
      const job = (message as { type?: string; job?: unknown } | null)?.job;
      if ((message as { type?: string } | null)?.type !== 'geogrid/job') return;
      const parsed = GeogridJobSchema.safeParse(job);
      if (parsed.success) onJob(parsed.data);
    });
    port.onDisconnect.addListener(() => {
      port = null;
      if (!closed) retry = setTimeout(open, 1000);
    });
  };
  open();

  return () => {
    closed = true;
    clearTimeout(retry);
    port?.disconnect();
  };
}

/** Called when the service worker stores new reviews or updates loaded in `tabId`. */
export function subscribeLoadedData(tabId: number, onChange: () => void): () => void {
  const key = loadedDataKey(tabId);
  const listener = (changes: Record<string, unknown>, area: string) => {
    if (area === 'session' && key in changes) onChange();
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

/** Called when the teleport session (stored by the service worker) changes. */
export function subscribeTeleport(onChange: () => void): () => void {
  const listener = (changes: Record<string, unknown>, area: string) => {
    if (area !== 'session') return;
    if (TELEPORT_SESSION_KEY in changes) onChange();
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

export async function loadDefaultKeyword(): Promise<string> {
  return (await loadSettings(browser.storage.sync)).defaultKeyword;
}

/**
 * Radius of the last geogrid scan, in `chrome.storage.local` (this device
 * only). Never throws: without the extension APIs it reads nothing.
 */
export const geogridPrefsStore = {
  async load(): Promise<GeogridPrefs | null> {
    try {
      return await loadGeogridPrefs(browser.storage.local);
    } catch {
      return null;
    }
  },
  async save(prefs: GeogridPrefs): Promise<void> {
    try {
      await saveGeogridPrefs(browser.storage.local, prefs);
    } catch {
      // Only a preference.
    }
  },
};

let reportOpener: ReportOpener | null = null;

/** Size of the report window: wide enough for a Letter or A4 page preview. */
export const REPORT_WINDOW = { width: 980, height: 900 } as const;

/**
 * Opens the PDF report page in its own pop-up window, so the Maps tab stays
 * in front and the side panel keeps working (`windows.create` on our own page
 * needs no permission). A report that only exists in the panel is first
 * handed to the service worker, see `report-messages.ts`.
 */
export const openReport: ReportOpener = (target) => {
  reportOpener ??= createReportOpener(browserModuleClient(), async (hash) => {
    const page = browser.runtime.getURL(
      REPORT_PAGE as Parameters<typeof browser.runtime.getURL>[0],
    );
    await browser.windows.create({
      url: `${page}#${hash}`,
      type: 'popup',
      width: REPORT_WINDOW.width,
      height: REPORT_WINDOW.height,
    });
  });
  return reportOpener(target);
};

/** Saves text as a file through a temporary link (no `downloads` permission). */
export function downloadText(fileName: string, text: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Asks Chrome for access to one website (Website Audit). The origins come
 * from `sitePermissionOrigins`: that site only, never a wildcard. Must be
 * called directly from a click handler, before any other await.
 */
export function requestSitePermission(originPatterns: string[]): Promise<boolean> {
  return browser.permissions.request({ origins: originPatterns });
}

/** Gives back the site access asked by `requestSitePermission` (Website Audit). */
export function releaseSitePermission(originPatterns: string[]): Promise<boolean> {
  return browser.permissions.remove({ origins: originPatterns });
}

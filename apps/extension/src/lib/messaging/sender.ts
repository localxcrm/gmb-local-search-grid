import type { MessageSenderLike } from '../platform';
import { isAllowedPageUrl } from '../urls';

export interface TrustContext {
  /** `chrome.runtime.id`. */
  runtimeId: string;
  /** `chrome.runtime.getURL('')` without the trailing slash, e.g. `chrome-extension://<id>`. */
  extensionOrigin: string;
}

/**
 * A content script of this extension, in the top frame of a tab whose URL is
 * one of our fixed host permissions. Returns the tab id and page URL, or null.
 */
export function trustedContentSender(
  sender: MessageSenderLike | undefined,
  ctx: TrustContext,
): { tabId: number; url: string } | null {
  if (!sender || sender.id !== ctx.runtimeId) return null;
  const tabId = sender.tab?.id;
  if (typeof tabId !== 'number' || tabId < 0) return null;
  if (sender.frameId !== undefined && sender.frameId !== 0) return null;
  const url = sender.tab?.url ?? sender.url;
  if (!url || !isAllowedPageUrl(url)) return null;
  // When both are present they must agree on being an allowed page.
  if (sender.url !== undefined && !isAllowedPageUrl(sender.url)) return null;
  return { tabId, url };
}

/**
 * One of our own extension pages (side panel, options), never a tab content
 * script: the sender URL must be on our extension origin (a content script's
 * is the Google page). The page may also be open as a regular tab (options.html
 * or sidepanel.html opened directly); then it must be that tab's top frame.
 */
export function isTrustedExtensionPage(
  sender: MessageSenderLike | undefined,
  ctx: TrustContext,
): boolean {
  if (!sender || sender.id !== ctx.runtimeId) return false;
  const prefix = `${ctx.extensionOrigin}/`;
  const url = sender.url;
  if (typeof url !== 'string' || !url.startsWith(prefix)) return false;
  if (sender.tab === undefined) return true;
  if (sender.frameId !== undefined && sender.frameId !== 0) return false;
  const tabUrl = sender.tab.url;
  return tabUrl === undefined || tabUrl.startsWith(prefix);
}

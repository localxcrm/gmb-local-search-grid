import { useCallback, useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { createPanelClient, type PanelClient } from '@/lib/messaging/panel-client';
import type { TabContentStatus, TabSnapshot } from '@/lib/messaging/panel';
import { SETTINGS_KEY } from '@/lib/settings';
import { isAllowedPageUrl } from '@/lib/urls';

export interface ActiveTab {
  tabId: number | null;
  /** The tab is a page our content scripts run on (URL visible through host permissions). */
  supported: boolean;
  /** URL of the active tab (visible for the pages our host permissions cover). */
  url: string | undefined;
  snapshot: TabSnapshot | null;
  /**
   * Whether a content script answers on the active tab; null until known.
   * `alive: false` (and not loading) means the tab predates this install.
   */
  content: (TabContentStatus & { tabId: number }) | null;
  client: PanelClient;
  reload: () => void;
}

/**
 * Tracks the active tab of this window and its state from the service
 * worker. Without the `tabs` permission, `tab.url` is only visible for pages
 * covered by our host permissions, which is exactly what we need.
 */
export function useActiveTab(): ActiveTab {
  const client = useRef(createPanelClient((m) => browser.runtime.sendMessage(m))).current;
  const [tabId, setTabId] = useState<number | null>(null);
  const [supported, setSupported] = useState(false);
  const [url, setUrl] = useState<string | undefined>(undefined);
  const [content, setContent] = useState<ActiveTab['content']>(null);
  const pingSeq = useRef(0);
  const [snapshot, setSnapshot] = useState<TabSnapshot | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let cancelled = false;
    /** The tab being followed; undefined while it is being asked (start, activation). */
    let current: number | null | undefined;
    const refreshTab = async () => {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (cancelled) return;
      const id = tab?.id ?? null;
      current = id;
      const allowed = isAllowedPageUrl(tab?.url);
      setTabId(id);
      setSupported(allowed);
      setUrl(tab?.url);
      // Does a content script answer there? (Asked again whenever the tab changes or loads.)
      const seq = ++pingSeq.current;
      if (id === null || !allowed) {
        setContent(null);
        return;
      }
      client.pingTab(id).then(
        (status) => {
          if (!cancelled && seq === pingSeq.current) setContent({ tabId: id, ...status });
        },
        () => undefined,
      );
    };
    const onActivated = () => {
      current = undefined;
      void refreshTab();
    };
    // Fired for every tab of every window: only the one being followed matters here.
    const onUpdated = (id: number, info: { url?: string; status?: string }) => {
      if (typeof current === 'number' && id !== current) return;
      if (info.url !== undefined || info.status === 'complete') void refreshTab();
    };
    void refreshTab();
    browser.tabs.onActivated.addListener(onActivated);
    browser.tabs.onUpdated.addListener(onUpdated);
    return () => {
      cancelled = true;
      browser.tabs.onActivated.removeListener(onActivated);
      browser.tabs.onUpdated.removeListener(onUpdated);
    };
  }, [client]);

  useEffect(() => {
    if (tabId === null) {
      setSnapshot(null);
      return;
    }
    let cancelled = false;
    client
      .getTabState(tabId)
      .then((s) => !cancelled && setSnapshot(s))
      .catch(() => !cancelled && setSnapshot(null));
    return () => {
      cancelled = true;
    };
  }, [client, tabId, version]);

  useEffect(() => {
    const onChanged = (changes: Record<string, unknown>, area: string) => {
      if (
        (area === 'session' && tabId !== null && `tab:${tabId}` in changes) ||
        (area === 'sync' && SETTINGS_KEY in changes)
      ) {
        reload();
      }
    };
    browser.storage.onChanged.addListener(onChanged);
    return () => browser.storage.onChanged.removeListener(onChanged);
  }, [tabId, reload]);

  return { tabId, supported, url, snapshot, content, client, reload };
}

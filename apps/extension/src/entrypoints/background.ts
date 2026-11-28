import { API_BASE } from '@/lib/background/api-base';
import { createAiImageModule } from '@/lib/background/ai-image-setup';
import { createAiModule } from '@/lib/background/ai-setup';
import { createAiVisibilityModule } from '@/lib/background/ai-visibility-setup';
import { createAuditsModule } from '@/lib/background/audits-setup';
import { createBrowserDataModule } from '@/lib/background/browser-data-setup';
import { createByokBackground } from '@/lib/background/byok-setup';
import { createGeogridModule } from '@/lib/background/geogrid-setup';
import { createHistoryModule } from '@/lib/background/history-setup';
import { createTeleportModule } from '@/lib/background/teleport-setup';
import { createSiteFetcher } from '@/lib/background/website-fetch';
import { createWebsiteModule, leftoverSiteOrigins } from '@/lib/background/website-setup';
import { createPageModules } from '@/lib/background/modules';
import { createParserMapProvider } from '@/lib/background/parser-map-cache';
import { createOpenTabsInjector } from '@/lib/background/reinject';
import { createReportModule } from '@/lib/background/report-setup';
import { createBackground, runtimeState } from '@/lib/background/router';
import { createAiHistoryStore } from '@/lib/ai/history';
import { createVisibilityStore } from '@/lib/ai/visibility-store';
import { createAuditStore } from '@/lib/audits/db';
import { createBrowserDataStore } from '@/lib/browser-data/store';
import { AUDITS_ALARM } from '@/lib/audits/engine';
import { GEOGRID_ALARM } from '@/lib/geogrid/engine';
import { createHistoryStore } from '@/lib/history/db';
import { IMAGE_MODEL_KEY } from '@/lib/messaging/ai-image-messages';
import { handleActionClick } from '@/lib/background/action-click';
import { SETTINGS_KEY, loadSettings } from '@/lib/settings';
import { auditBlockedHosts } from '@/lib/website/guard';
import { WEB_ORIGIN } from '@/lib/web-origin';
import { createWebsiteAuditStore } from '@/lib/website/store';
import { removeLegacyLicenseData } from '@/lib/background/legacy-cleanup';
import { createDexieKeyStore } from '@/lib/vault';
import type { PlaceDetails } from '@gbp/shared';
import { browser } from 'wxt/browser';

export default defineBackground(() => {
  // The toolbar icon is handled below (panel plus Google Maps), not by Chrome itself.
  browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch((err: unknown) => {
    console.error('setPanelBehavior failed', err);
  });
  // The panel is per-tab, not per-window: off everywhere except the tab it was opened on.
  browser.sidePanel.setOptions({ enabled: false }).catch((err: unknown) => {
    console.error('sidePanel.setOptions failed', err);
  });
  // Both calls fire synchronously, without awaiting either first: `sidePanel.open` must
  // stay inside the click's user-gesture window, which a preceding `await` would lose.
  const openPanelForTab = (tabId: number) => {
    browser.sidePanel
      .setOptions({ tabId, path: 'sidepanel.html', enabled: true })
      .catch((err: unknown) => console.error('sidePanel.setOptions failed', err));
    return browser.sidePanel.open({ tabId });
  };
  browser.action.onClicked.addListener((tab) => {
    void handleActionClick(tab, {
      openPanel: (tabId) => {
        openPanelForTab(tabId).catch((err: unknown) => {
          console.error('sidePanel.open failed', err);
        });
      },
      navigate: (tabId, url) => browser.tabs.update(tabId, { url }),
      openTab: (options) =>
        browser.tabs.create(options).catch((err: unknown) => {
          console.error('tabs.create failed', err);
          return undefined;
        }),
      movePanel: (from, to) => {
        openPanelForTab(to).then(
          () => {
            if (from === undefined) return;
            browser.sidePanel.setOptions({ tabId: from, enabled: false }).catch(() => undefined);
          },
          // Chrome usually refuses outside the gesture: the panel then stays on the original tab.
          (err: unknown) => console.warn('sidePanel.open on the new Maps tab failed', err),
        );
      },
    });
  });

  // Session storage holds the unlocked vault key: keep it out of content scripts.
  // TRUSTED_CONTEXTS is Chrome's default; setting it explicitly guards against regressions.
  const sessionTrusted = browser.storage.session.setAccessLevel({
    accessLevel: 'TRUSTED_CONTEXTS',
  });
  sessionTrusted.catch(() => console.error('storage.session access level could not be set'));
  // storage.local holds the vault ciphertexts, and no content script
  // reads it: keep it out of the Google pages too (its default level includes them).
  browser.storage.local
    .setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
    .catch(() => console.error('storage.local access level could not be set'));

  // BYOK: the vault is only ever used here, in the service worker.
  const { handleVault, byok, vault } = createByokBackground({
    local: browser.storage.local,
    session: browser.storage.session,
    sessionTrusted,
    keys: createDexieKeyStore(),
    fetch: (input, init) => fetch(input, init),
    apiBase: API_BASE,
    hasHostPermission: (pattern) => browser.permissions.contains({ origins: [pattern] }),
    now: () => Date.now(),
    // A slow provider answer must not let Chrome stop the worker mid-request.
    keepAlive: () => void browser.runtime.getPlatformInfo().catch(() => undefined),
  });

  // Geogrid and local history (own IndexedDB database, separate from the vault).
  const extensionOrigin = browser.runtime.getURL('/').replace(/\/$/, '');
  const historyStore = createHistoryStore();
  const geogridModule = createGeogridModule({
    store: historyStore,
    dataForSeo: () => byok.dataForSeo(),
    alarms: browser.alarms,
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
    keepAlive: () => browser.runtime.getPlatformInfo().catch(() => undefined),
    runtimeId: browser.runtime.id,
    extensionOrigin,
  });
  const historyModule = createHistoryModule({
    store: historyStore,
    now: () => Date.now(),
  });

  // DataForSEO audits (reviews, updates, business info): Standard queue polled by an alarm.
  const auditsModule = createAuditsModule({
    store: createAuditStore(),
    dataForSeo: () => byok.dataForSeo(),
    alarms: browser.alarms,
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
  });

  // Reviews and updates read in the tab: items in their own IndexedDB database, a small
  // status record per tab in storage.session. `tabState` is bound once the router exists.
  let tabState: (tabId: number) => Promise<{
    place: PlaceDetails | null;
    active: boolean;
    url?: string;
  }> = async () => ({ place: null, active: false });
  const browserDataModule = createBrowserDataModule({
    session: browser.storage.session,
    store: createBrowserDataStore(),
    now: () => Date.now(),
    sendToTab: (tabId, message) => browser.tabs.sendMessage(tabId, message),
    tab: (tabId) => tabState(tabId),
    limits: async () => {
      const settings = await loadSettings(browser.storage.sync);
      return { reviews: settings.collectReviewsLimit, posts: settings.collectPostsLimit };
    },
  });

  // AI generators: the user's OpenAI / Anthropic key, called only from here.
  const aiModule = createAiModule({
    store: createAiHistoryStore(),
    generate: (provider, input) => byok.generate(provider, input),
    configured: async () => (await vault.listConfigured()).map((c) => c.provider),
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
  });

  // Image generator: OpenAI only, same key and same guard as the text generators.
  const aiImageModule = createAiImageModule({
    image: (input) => byok.image(input),
    configured: async () => (await vault.listConfigured()).map((c) => c.provider),
    model: async () => (await browser.storage.sync.get(IMAGE_MODEL_KEY))[IMAGE_MODEL_KEY],
    now: () => Date.now(),
    keepAlive: () => void browser.runtime.getPlatformInfo().catch(() => undefined),
  });

  // AI visibility check: the same question asked several times to the configured providers.
  const aiVisibilityModule = createAiVisibilityModule({
    store: createVisibilityStore(),
    generate: (provider, input) => byok.generate(provider, input),
    configured: async () => (await vault.listConfigured()).map((c) => c.provider),
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
  });

  // Website Audit: fetches only the profile's website, after the per-site permission prompt.
  const blockedSiteHosts = auditBlockedHosts([API_BASE, WEB_ORIGIN]);
  const websiteModule = createWebsiteModule({
    store: createWebsiteAuditStore(),
    fetchPage: createSiteFetcher({
      fetch: (input, init) => fetch(input, init),
      hasHostPermission: (pattern) => browser.permissions.contains({ origins: [pattern] }),
      blockedHosts: blockedSiteHosts,
    }),
    blockedHosts: blockedSiteHosts,
    releaseSite: async (origins) => {
      await browser.permissions.remove({ origins });
    },
    generate: (provider, input) => byok.generate(provider, input),
    configured: async () => (await vault.listConfigured()).map((c) => c.provider),
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
  });

  // Teleport: needs the router's tab store (pre-activation), so `background` is bound below.
  let activateTab: (tabId: number) => Promise<void> = async () => undefined;
  const teleportModule = createTeleportModule({
    session: browser.storage.session,
    createTab: async (tabId, url) => {
      await browser.tabs.update(tabId, { url });
      return { id: tabId };
    },
    activateTab: (tabId) => activateTab(tabId),
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
  });

  // Content scripts for tabs that were already open (install, update, re-enable, browser
  // start): Chrome only injects the manifest's scripts into documents loaded afterwards.
  const PING_TIMEOUT_MS = 1500;
  const pingTab = async (tabId: number): Promise<boolean> => {
    const reply: unknown = await Promise.race([
      browser.tabs.sendMessage(tabId, { type: 'tab/ping' }),
      new Promise((resolve) => setTimeout(() => resolve(null), PING_TIMEOUT_MS)),
    ]);
    return (reply as { ok?: unknown; data?: { alive?: unknown } } | null)?.data?.alive === true;
  };
  const injector = createOpenTabsInjector({
    contentScripts: () => browser.runtime.getManifest().content_scripts,
    queryTabs: (url) => browser.tabs.query({ url }),
    getTab: (tabId) => browser.tabs.get(tabId),
    ping: pingTab,
    // The file names come from the manifest at run time, so they are not WXT's literal paths.
    executeScript: ({ target, files, world, injectImmediately }) =>
      browser.scripting.executeScript({
        target,
        files: files as Parameters<typeof browser.scripting.executeScript>[0]['files'] & string[],
        world,
        injectImmediately,
      }),
  });

  const background = createBackground({
    handleVault,
    pingTab,
    injectTab: (tabId) => injector.injectTab(tabId),
    handlePageModule: createPageModules([
      geogridModule.pageModule,
      historyModule,
      teleportModule.pageModule,
      auditsModule.pageModule,
      browserDataModule.pageModule,
      aiModule,
      aiImageModule,
      aiVisibilityModule,
      websiteModule,
      // PDF reports: short-lived hand-over of a report from the side panel to report.html.
      createReportModule({
        session: browser.storage.session,
        now: () => Date.now(),
      }).pageModule,
    ]),
    onPlacesListed: (tabId, url, places) => teleportModule.onPlacesListed(tabId, url, places),
    onReviewsLoaded: (tabId, url, reviews) =>
      browserDataModule.onReviewsLoaded(tabId, url, reviews),
    onPostsLoaded: (tabId, url, posts) => browserDataModule.onPostsLoaded(tabId, url, posts),
    onCollectProgress: (tabId, progress) => browserDataModule.onCollectProgress(tabId, progress),
    runtimeId: browser.runtime.id,
    extensionOrigin,
    session: browser.storage.session,
    sync: browser.storage.sync,
    now: () => Date.now(),
    // The only request to our own API in this phase (see parser-map-cache.ts).
    getParserMap: createParserMapProvider({
      local: browser.storage.local,
      fetch: (input, init) => fetch(input, init),
      apiBase: API_BASE,
      now: () => Date.now(),
    }),
    sendToTab: (tabId, message) => browser.tabs.sendMessage(tabId, message),
    setBadge: (tabId, text) => {
      const details = tabId === undefined ? { text } : { tabId, text };
      browser.action.setBadgeText(details).catch(() => undefined);
      if (text) {
        const color = tabId === undefined ? { color: '#6b7280' } : { tabId, color: '#6b7280' };
        browser.action.setBadgeBackgroundColor(color).catch(() => undefined);
      }
    },
    openSidePanel: (tabId) => {
      // Called synchronously inside the click's user-gesture window.
      openPanelForTab(tabId).catch((err: unknown) => {
        console.error('sidePanel.open failed', err);
      });
    },
  });

  tabState = async (tabId) => {
    const state = await background.tabs.get(tabId);
    const settings = await loadSettings(browser.storage.sync);
    const runtime = runtimeState(settings, state);
    return {
      place: state.place ?? null,
      active: runtime.enabled && (!runtime.clickOnly || runtime.activated),
      ...(state.url ? { url: state.url } : {}),
    };
  };

  activateTab = async (tabId) => {
    await background.tabs.update(tabId, (s) => ({ ...s, activated: true }));
    browser.tabs.sendMessage(tabId, { type: 'tab/activate' }).catch(() => undefined);
  };

  browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    const reply = background.handleMessage(raw, sender);
    if (!reply) return false;
    void reply.then(sendResponse);
    return true; // Keep the channel open for the async reply.
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === GEOGRID_ALARM) void geogridModule.engine.poll();
    if (alarm.name === AUDITS_ALARM) void auditsModule.engine.poll().catch(() => undefined);
  });

  // Tabs that were open before this install or update get their content scripts now.
  browser.runtime.onInstalled.addListener((details) => {
    if (details.reason === 'install' || details.reason === 'update') {
      void injector.injectAll().catch(() => undefined);
    }
    if (details.reason === 'update') {
      // The Citations module was removed: drop the checks and the poll alarm it left behind.
      indexedDB.deleteDatabase('gbp-citations');
      void browser.alarms.clear('citations-poll').catch(() => undefined);
      // The multi-point Teleport queue was removed too: its alarm and the times its limiter kept.
      void browser.alarms.clear('teleport-queue').catch(() => undefined);
      void browser.storage.local.remove('teleport:times').catch(() => undefined);
      // The extension is free now: what the old license system kept is dropped.
      void removeLegacyLicenseData({ local: browser.storage.local, alarms: browser.alarms });
    }
  });
  // The same after the extension was re-enabled or the browser restarted, which fire no
  // install event. Once per session: storage.session is emptied on each of those, so the
  // mark is missing exactly when the tabs may have been left without a script.
  const REINJECT_MARK = 'reinject:done';
  void browser.storage.session
    .get(REINJECT_MARK)
    .then(async (items) => {
      if (items[REINJECT_MARK]) return;
      await browser.storage.session.set({ [REINJECT_MARK]: true });
      await injector.injectAll();
    })
    .catch(() => undefined);

  // Geogrid progress for open side panels.
  browser.runtime.onConnect.addListener((port) => geogridModule.onConnect(port));

  // Unfinished scans continue after a browser or service worker restart.
  browser.runtime.onStartup.addListener(() => {
    void geogridModule.engine.resume().catch(() => undefined);
    // Site access an interrupted Website Audit left behind is given back. Only at browser
    // start: at a plain worker start it could race the audit whose message woke the worker.
    void browser.permissions
      .getAll()
      .then((all) =>
        Promise.all(
          leftoverSiteOrigins(all.origins ?? [], blockedSiteHosts).map((origin) =>
            browser.permissions.remove({ origins: [origin] }).catch(() => false),
          ),
        ),
      )
      .catch(() => undefined);
    void auditsModule.engine.resume().catch(() => undefined);
    // Tab ids start over with the browser: drop what the previous session's tabs loaded.
    void browserDataModule.onStartup().catch(() => undefined);
  });
  void geogridModule.engine.resume().catch(() => undefined);
  void auditsModule.engine.resume().catch(() => undefined);

  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'sync' && SETTINGS_KEY in changes) {
      void background.onSettingsChanged().catch(() => undefined);
    }
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    void background.onTabRemoved(tabId).catch(() => undefined);
    void browserDataModule.onTabRemoved(tabId).catch(() => undefined);
  });

  // Restore the global badge after a browser or service worker restart.
  void background.onSettingsChanged().catch(() => undefined);
});

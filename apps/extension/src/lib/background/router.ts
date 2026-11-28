import {
  parseContentMessage,
  type CollectProgressMessage,
  type PlaceDetails,
  type PostItem,
  type ReviewItem,
  type BackgroundToContentMessage,
  type ContentToBackgroundMessage,
  type MessageResponse,
  type TabRuntimeState,
} from '@gbp/shared';
import {
  MAX_LISTED_PLACES,
  PanelToBackgroundMessageSchema,
  type PanelToBackgroundMessage,
  type TabSnapshot,
  type TabState,
} from '../messaging/panel';
import {
  isTrustedExtensionPage,
  trustedContentSender,
  type TrustContext,
} from '../messaging/sender';
import {
  VaultRequestSchema,
  isVaultMessageType,
  type VaultRequest,
} from '../messaging/vault-messages';
import type { MessageSenderLike, StorageAreaLike } from '../platform';
import { loadSettings, type Settings } from '../settings';
import { detectPageKind, isAllowedPageUrl, routeKey } from '../urls';
import { TabStore } from './tab-store';
import type { ParserMapResult } from './parser-map-cache';

export interface BackgroundDeps extends TrustContext {
  session: StorageAreaLike;
  sync: StorageAreaLike;
  getParserMap: () => Promise<ParserMapResult>;
  now: () => number;
  sendToTab: (tabId: number, message: BackgroundToContentMessage) => Promise<unknown>;
  /** `tabId` undefined sets the default badge for every tab. */
  setBadge: (tabId: number | undefined, text: string) => void;
  /** Must be invoked synchronously while handling the message (user gesture). */
  openSidePanel: (tabId: number) => void;
  /**
   * BYOK vault routes. Only reachable from our extension pages: content
   * scripts never get here (their messages are parsed with the content schema).
   */
  handleVault?: (msg: VaultRequest) => Promise<MessageResponse<unknown>>;
  /**
   * Other page routes (`geogrid/*`, `history/*`, `teleport/*`, ...).
   * Only called for our extension pages; returns null when the type is not
   * one of them.
   */
  handlePageModule?: (raw: unknown) => Promise<MessageResponse<unknown>> | null;
  /** A content script listed the results loaded on its page (used by Teleport). */
  onPlacesListed?: (tabId: number, url: string, places: PlaceDetails[]) => void;
  /** Reviews / updates the page loaded for the place it shows (view-only data). */
  onReviewsLoaded?: (tabId: number, url: string, reviews: ReviewItem[]) => Promise<void>;
  onPostsLoaded?: (tabId: number, url: string, posts: PostItem[]) => Promise<void>;
  /** True when a content script of this build answers on the tab (`tab/ping`). */
  pingTab?: (tabId: number) => Promise<boolean>;
  /**
   * Puts our content scripts into a tab that has none (it was open before the
   * extension was installed or updated). See reinject.ts for the outcomes.
   */
  injectTab?: (tabId: number) => Promise<string>;
  /** Where a user-started "Load all" collection stands on a tab. */
  onCollectProgress?: (tabId: number, progress: CollectProgressMessage) => Promise<void>;
}

export const BADGE_OFF = 'OFF';

function ok<T>(data: T): MessageResponse<T> {
  return { ok: true, data };
}

function fail(error: string): MessageResponse<never> {
  return { ok: false, error };
}

export function runtimeState(settings: Settings, state: TabState): TabRuntimeState {
  return {
    enabled: settings.enabled && state.enabled,
    clickOnly: settings.clickOnly,
    activated: state.activated,
    listCategories: settings.listCategories,
  };
}

/** True when the content script is allowed to process and report page data. */
export function mayProcess(runtime: TabRuntimeState): boolean {
  return runtime.enabled && (!runtime.clickOnly || runtime.activated);
}

export function createBackground(deps: BackgroundDeps) {
  const tabs = new TabStore(deps.session, deps.now);

  /** `loaded`: settings the caller already read (they are not read again). */
  async function snapshot(
    tabId: number,
    state?: TabState,
    loaded?: Settings,
  ): Promise<TabSnapshot> {
    const settings = loaded ?? (await loadSettings(deps.sync));
    const current = state ?? (await tabs.get(tabId));
    return {
      tabId,
      state: current,
      runtime: runtimeState(settings, current),
      globalEnabled: settings.enabled,
    };
  }

  function badgeFor(runtime: TabRuntimeState): string {
    return runtime.enabled ? '' : BADGE_OFF;
  }

  async function refreshBadge(
    tabId: number,
    state?: TabState,
    loaded?: Settings,
  ): Promise<TabRuntimeState> {
    const { runtime } = await snapshot(tabId, state, loaded);
    deps.setBadge(tabId, badgeFor(runtime));
    return runtime;
  }

  function notifyTab(tabId: number, message: BackgroundToContentMessage): void {
    // The tab may have no content script (other site, not loaded yet); ignore.
    deps.sendToTab(tabId, message).catch(() => undefined);
  }

  async function handleContent(
    msg: ContentToBackgroundMessage,
    tabId: number,
  ): Promise<MessageResponse<unknown>> {
    switch (msg.type) {
      case 'ping':
        return ok(null);

      case 'sidepanel/open':
        // openSidePanel already ran synchronously in handleMessage.
        if (msg.view) {
          const view = msg.view;
          await tabs.update(tabId, (s) => ({ ...s, view, viewRequestedAt: deps.now() }));
        }
        return ok(null);

      case 'config/get-parser-map': {
        const { map } = await deps.getParserMap();
        return ok(map);
      }

      case 'tab/get-state': {
        // Persist the tab so later settings changes reach it (see onSettingsChanged).
        const state = await tabs.update(tabId, (s) => s);
        return ok(await refreshBadge(tabId, state));
      }

      case 'tab/analyze': {
        const state = await tabs.update(tabId, (s) => ({ ...s, activated: true }));
        return ok(await refreshBadge(tabId, state));
      }

      case 'page/navigated': {
        if (!isAllowedPageUrl(msg.url)) return fail('url_not_allowed');
        const url = msg.url;
        await tabs.update(tabId, (s) => {
          const sameRoute = s.placeUrl !== undefined && routeKey(s.placeUrl) === routeKey(url);
          return {
            ...s,
            url,
            pageKind: detectPageKind(url),
            ...(sameRoute ? {} : { place: null, placeSource: undefined, placeUrl: undefined }),
          };
        });
        return ok(null);
      }

      case 'place/detected':
      case 'places/listed': {
        if (!isAllowedPageUrl(msg.url)) return fail('url_not_allowed');
        const { runtime } = await snapshot(tabId);
        if (!mayProcess(runtime)) return fail('inactive');
        const url = msg.url;
        if (msg.type === 'place/detected') {
          const { place, source } = msg;
          await tabs.update(tabId, (s) => ({
            ...s,
            url,
            pageKind: detectPageKind(url),
            place,
            placeSource: source,
            placeUrl: url,
          }));
        } else {
          const places = msg.places.slice(0, MAX_LISTED_PLACES);
          await tabs.update(tabId, (s) => ({ ...s, url, pageKind: detectPageKind(url), places }));
          deps.onPlacesListed?.(tabId, url, places);
        }
        return ok(null);
      }

      case 'reviews/loaded':
      case 'posts/loaded': {
        if (!isAllowedPageUrl(msg.url) || detectPageKind(msg.url) !== 'maps_place') {
          return fail('url_not_allowed');
        }
        const { runtime } = await snapshot(tabId);
        if (!mayProcess(runtime)) return fail('inactive');
        if (msg.type === 'reviews/loaded')
          await deps.onReviewsLoaded?.(tabId, msg.url, msg.reviews);
        else await deps.onPostsLoaded?.(tabId, msg.url, msg.posts);
        return ok(null);
      }

      case 'collect/progress': {
        // A status, not page data: also accepted when the tab was just turned off (final state).
        if (!isAllowedPageUrl(msg.url)) return fail('url_not_allowed');
        await deps.onCollectProgress?.(tabId, msg);
        return ok(null);
      }
    }
  }

  async function handlePanel(msg: PanelToBackgroundMessage): Promise<MessageResponse<unknown>> {
    switch (msg.type) {
      case 'panel/get-tab-state':
        return ok(await snapshot(msg.tabId));

      case 'panel/set-tab-enabled': {
        const enabled = msg.enabled;
        const state = await tabs.update(msg.tabId, (s) => ({ ...s, enabled }));
        const settings = await loadSettings(deps.sync);
        const runtime = await refreshBadge(msg.tabId, state, settings);
        notifyTab(msg.tabId, { type: 'tab/set-enabled', enabled: runtime.enabled });
        return ok(await snapshot(msg.tabId, state, settings));
      }

      case 'panel/activate': {
        const state = await tabs.update(msg.tabId, (s) => ({ ...s, activated: true }));
        const settings = await loadSettings(deps.sync);
        await refreshBadge(msg.tabId, state, settings);
        notifyTab(msg.tabId, { type: 'tab/activate' });
        return ok(await snapshot(msg.tabId, state, settings));
      }

      case 'panel/request-place':
        notifyTab(msg.tabId, { type: 'place/request' });
        return ok(await snapshot(msg.tabId));

      case 'panel/ping-tab': {
        const ping = () =>
          deps.pingTab ? deps.pingTab(msg.tabId).catch(() => false) : Promise.resolve(true);
        let alive = await ping();
        let loading = false;
        if (!alive && deps.injectTab) {
          // No content script answers: the tab predates this install. Try to fix it here.
          const outcome = await deps.injectTab(msg.tabId).catch(() => 'failed');
          loading = outcome === 'loading';
          if (outcome === 'injected' || outcome === 'alive') alive = await ping();
        }
        return ok({ alive, loading });
      }

      case 'panel/open-listed': {
        // Only a result this tab's page listed can be opened, named by what the page gave it.
        const state = await tabs.get(msg.tabId);
        const fid = msg.featureId?.toLowerCase();
        const listed = state.places.some(
          (p) =>
            p.name === msg.name &&
            (p.featureId?.toLowerCase() ?? undefined) === fid &&
            p.placeId === msg.placeId &&
            p.cid === msg.cid,
        );
        if (!listed) return fail('not_listed');
        notifyTab(msg.tabId, {
          type: 'list/open',
          name: msg.name,
          ...(msg.featureId ? { featureId: msg.featureId } : {}),
          ...(msg.placeId ? { placeId: msg.placeId } : {}),
          ...(msg.cid ? { cid: msg.cid } : {}),
        });
        return ok(await snapshot(msg.tabId, state));
      }
    }
  }

  /**
   * Entry point for `runtime.onMessage`. Returns null (no reply at all) for
   * untrusted senders; otherwise a promise of the reply envelope.
   */
  function handleMessage(
    raw: unknown,
    sender: MessageSenderLike | undefined,
  ): Promise<MessageResponse<unknown>> | null {
    const content = trustedContentSender(sender, deps);
    if (content) {
      const msg = parseContentMessage(raw);
      if (!msg) return Promise.resolve(fail('invalid_message'));
      if (msg.type === 'sidepanel/open') deps.openSidePanel(content.tabId);
      return handleContent(msg, content.tabId).catch(() => fail('internal_error'));
    }
    if (isTrustedExtensionPage(sender, deps)) {
      if (isVaultMessageType(raw)) {
        const vaultMsg = VaultRequestSchema.safeParse(raw);
        if (!vaultMsg.success || !deps.handleVault) {
          return Promise.resolve(fail('invalid_message'));
        }
        return deps.handleVault(vaultMsg.data).catch(() => fail('internal_error'));
      }
      const moduleReply = deps.handlePageModule?.(raw);
      if (moduleReply) return moduleReply.catch(() => fail('internal_error'));
      const parsed = PanelToBackgroundMessageSchema.safeParse(raw);
      if (!parsed.success) return Promise.resolve(fail('invalid_message'));
      return handlePanel(parsed.data).catch(() => fail('internal_error'));
    }
    return null;
  }

  /** Settings changed (options page): update badges and tell known tabs to re-check. */
  async function onSettingsChanged(): Promise<void> {
    const settings = await loadSettings(deps.sync);
    deps.setBadge(undefined, settings.enabled ? '' : BADGE_OFF);
    for (const tabId of await tabs.knownTabIds()) {
      const runtime = await refreshBadge(tabId, undefined, settings);
      notifyTab(tabId, { type: 'tab/set-enabled', enabled: runtime.enabled });
    }
  }

  async function onTabRemoved(tabId: number): Promise<void> {
    await tabs.remove(tabId);
  }

  return { handleMessage, onSettingsChanged, onTabRemoved, tabs };
}

export type Background = ReturnType<typeof createBackground>;

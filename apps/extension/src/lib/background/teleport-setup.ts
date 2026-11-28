import type { MessageResponse, PlaceDetails } from '@gbp/shared';
import { matchTarget, type RankedCandidate } from '../geogrid/match';
import {
  TELEPORT_SESSION_KEY,
  TeleportRequestSchema,
  TeleportSessionSchema,
  buildTeleportUrl,
  isTeleportSearch,
  type TeleportRequest,
  type TeleportSession,
} from '../messaging/teleport-messages';
import type { StorageAreaLike } from '../platform';
import { detectPageKind } from '../urls';
import { definePageModule } from './modules';

export interface TeleportSetupDeps {
  /** storage.session: the current teleport and its result (cleared with the browser). */
  session: StorageAreaLike;
  /** `chrome.tabs.update` on the given tab, navigating it to `url`. */
  createTab: (tabId: number, url: string) => Promise<{ id?: number }>;
  /** Marks the new tab as activated so "only on click" mode reads it. */
  activateTab: (tabId: number) => Promise<void>;
  now: () => number;
  newId: () => string;
}

function ok<T>(data: T): MessageResponse<T> {
  return { ok: true, data };
}

/** `teleport/*` routes and the hook fed by `places/listed`. */
export function createTeleportModule(deps: TeleportSetupDeps) {
  async function currentSession(): Promise<TeleportSession | null> {
    const raw = (await deps.session.get(TELEPORT_SESSION_KEY))[TELEPORT_SESSION_KEY];
    const parsed = TeleportSessionSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  }

  let queue: Promise<unknown> = Promise.resolve();
  /** Serializes read-modify-write of the session. */
  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = queue.catch(() => undefined).then(fn);
    queue = next;
    return next;
  }

  async function status() {
    return { session: await currentSession() };
  }

  async function handle(msg: TeleportRequest): Promise<MessageResponse<unknown>> {
    if (msg.type === 'teleport/status') return ok(await status());
    return serial(async () => {
      // No limit on single teleports: the user checks as many keywords and points as they like.
      const now = deps.now();
      const url = buildTeleportUrl(msg.keyword, msg.lat, msg.lng, msg.zoom);
      const tab = await deps.createTab(msg.tabId, url).catch(() => ({}) as { id?: number });
      if (typeof tab.id !== 'number') return { ok: false, error: 'tab_failed' };
      const session: TeleportSession = {
        id: deps.newId(),
        tabId: tab.id,
        keyword: msg.keyword,
        lat: msg.lat,
        lng: msg.lng,
        zoom: msg.zoom,
        url,
        target: msg.target,
        startedAt: now,
      };
      await deps.session.set({ [TELEPORT_SESSION_KEY]: session });
      await deps.activateTab(tab.id).catch(() => undefined);
      return ok(await status());
    });
  }

  const candidatesOf = (places: readonly PlaceDetails[]): RankedCandidate[] =>
    places.map((p, i) => ({
      rank: i + 1,
      name: p.name,
      cid: p.cid,
      placeId: p.placeId,
      featureId: p.featureId,
      lat: p.lat,
      lng: p.lng,
    }));

  /**
   * A content script reported the results loaded on its page. When it is the
   * tab of a teleport, compute the position of the business among them.
   */
  function onPlacesListed(tabId: number, url: string, places: readonly PlaceDetails[]): void {
    void serial(async () => {
      if (detectPageKind(url) !== 'maps_search') return;
      const candidates = candidatesOf(places);
      const depth = Math.max(1, candidates.length);

      const session = await currentSession();
      if (
        session &&
        session.tabId === tabId &&
        isTeleportSearch(url, session.keyword, session.lat, session.lng)
      ) {
        const match = matchTarget(candidates, session.target, depth);
        const next: TeleportSession = {
          ...session,
          result: {
            rank: match.rank,
            loaded: places.length,
            matchedBy: match.matchedBy,
            at: deps.now(),
          },
        };
        await deps.session.set({ [TELEPORT_SESSION_KEY]: next });
      }
    }).catch(() => undefined);
  }

  const pageModule = definePageModule({
    prefix: 'teleport/',
    schema: TeleportRequestSchema,
    handle,
  });

  return { pageModule, onPlacesListed };
}

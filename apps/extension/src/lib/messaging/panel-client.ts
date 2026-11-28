import { messageResponseSchema } from '@gbp/shared';
import type { PlaceDetails } from '@gbp/shared';
import {
  TabContentStatusSchema,
  TabSnapshotSchema,
  type PanelToBackgroundMessage,
  type TabContentStatus,
  type TabSnapshot,
} from './panel';

const ReplySchema = messageResponseSchema(TabSnapshotSchema);
const ContentStatusReplySchema = messageResponseSchema(TabContentStatusSchema);

export interface PanelClient {
  getTabState(tabId: number): Promise<TabSnapshot>;
  setTabEnabled(tabId: number, enabled: boolean): Promise<TabSnapshot>;
  activate(tabId: number): Promise<TabSnapshot>;
  requestPlace(tabId: number): Promise<TabSnapshot>;
  /** Is a content script answering on the tab? (The service worker tries to put one there.) */
  pingTab(tabId: number): Promise<TabContentStatus>;
  /** Opens a result of the tab's list on the page, by the result's own link. */
  openListed(tabId: number, place: PlaceDetails): Promise<TabSnapshot>;
}

/** Side panel side of the panel <-> service worker messages; replies are validated with Zod. */
export function createPanelClient(
  sendMessage: (message: unknown) => Promise<unknown>,
): PanelClient {
  async function call(message: PanelToBackgroundMessage): Promise<TabSnapshot> {
    const reply = ReplySchema.safeParse(await sendMessage(message));
    if (!reply.success) throw new Error('invalid_reply');
    if (!reply.data.ok) throw new Error(reply.data.error);
    return reply.data.data;
  }
  return {
    getTabState: (tabId) => call({ type: 'panel/get-tab-state', tabId }),
    setTabEnabled: (tabId, enabled) => call({ type: 'panel/set-tab-enabled', tabId, enabled }),
    activate: (tabId) => call({ type: 'panel/activate', tabId }),
    requestPlace: (tabId) => call({ type: 'panel/request-place', tabId }),
    async pingTab(tabId) {
      const reply = ContentStatusReplySchema.safeParse(
        await sendMessage({ type: 'panel/ping-tab', tabId } satisfies PanelToBackgroundMessage),
      );
      if (!reply.success) throw new Error('invalid_reply');
      if (!reply.data.ok) throw new Error(reply.data.error);
      return reply.data.data;
    },
    openListed: (tabId, place) =>
      call({
        type: 'panel/open-listed',
        tabId,
        name: place.name,
        ...(place.featureId ? { featureId: place.featureId } : {}),
        ...(place.placeId ? { placeId: place.placeId } : {}),
        ...(place.cid ? { cid: place.cid } : {}),
      }),
  };
}

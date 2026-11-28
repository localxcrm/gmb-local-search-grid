import { z } from 'zod';
import {
  PageKindSchema,
  PanelViewSchema,
  PlaceDetailsSchema,
  PlaceSourceSchema,
  TabRuntimeStateSchema,
} from '@gbp/shared';

/**
 * Messages between our extension pages (side panel, options) and the service
 * worker. Internal to the extension, validated on both ends.
 */

const tabId = z.number().int().nonnegative();

export const MAX_LISTED_PLACES = 100;

/** Per-tab state kept by the service worker in `chrome.storage.session`. */
export const TabStateSchema = z.object({
  /** Per-tab switch (the global one lives in settings). */
  enabled: z.boolean(),
  /** Click-only mode: the user already activated this tab. */
  activated: z.boolean(),
  url: z.string().optional(),
  pageKind: PageKindSchema.optional(),
  place: PlaceDetailsSchema.nullable(),
  placeSource: PlaceSourceSchema.optional(),
  placeUrl: z.string().optional(),
  places: z.array(PlaceDetailsSchema).max(MAX_LISTED_PLACES),
  /** Section a content-script button asked the panel to show, with a request time. */
  view: PanelViewSchema.optional(),
  viewRequestedAt: z.number().optional(),
  updatedAt: z.number(),
});
export type TabState = z.infer<typeof TabStateSchema>;

export function emptyTabState(now: number): TabState {
  return { enabled: true, activated: false, place: null, places: [], updatedAt: now };
}

export const PanelGetTabStateSchema = z.object({ type: z.literal('panel/get-tab-state'), tabId });
export const PanelSetTabEnabledSchema = z.object({
  type: z.literal('panel/set-tab-enabled'),
  tabId,
  enabled: z.boolean(),
});
export const PanelActivateSchema = z.object({ type: z.literal('panel/activate'), tabId });
export const PanelRequestPlaceSchema = z.object({ type: z.literal('panel/request-place'), tabId });

/** "Does a content script answer on this tab?" Reply: `TabContentStatus`. */
export const PanelPingTabSchema = z.object({ type: z.literal('panel/ping-tab'), tabId });
/** The user picked a result of the tab's list: open it on the page. */
export const PanelOpenListedSchema = z.object({
  type: z.literal('panel/open-listed'),
  tabId,
  name: z.string().min(1).max(300),
  featureId: z.string().min(1).max(100).optional(),
  placeId: z.string().min(1).max(200).optional(),
  cid: z.string().min(1).max(40).optional(),
});

export const PanelToBackgroundMessageSchema = z.discriminatedUnion('type', [
  PanelGetTabStateSchema,
  PanelSetTabEnabledSchema,
  PanelActivateSchema,
  PanelRequestPlaceSchema,
  PanelPingTabSchema,
  PanelOpenListedSchema,
]);
export type PanelToBackgroundMessage = z.infer<typeof PanelToBackgroundMessageSchema>;

/** Reply to panel requests: the tab's state plus what the content script may do. */
export const TabSnapshotSchema = z.object({
  tabId,
  state: TabStateSchema,
  runtime: TabRuntimeStateSchema,
  globalEnabled: z.boolean(),
});
export type TabSnapshot = z.infer<typeof TabSnapshotSchema>;

/**
 * Whether the tab has a content script of this build. `loading`: the page is
 * still loading, so no answer yet does not mean anything. `alive: false`
 * otherwise means the tab was opened before the extension was installed or
 * updated and could not be fixed from here: it has to be reloaded.
 */
export const TabContentStatusSchema = z.object({ alive: z.boolean(), loading: z.boolean() });
export type TabContentStatus = z.infer<typeof TabContentStatusSchema>;

export function tabStateKey(id: number): string {
  return `tab:${id}`;
}

export function tabIdFromKey(key: string): number | null {
  const m = /^tab:(\d+)$/.exec(key);
  return m ? Number(m[1]) : null;
}

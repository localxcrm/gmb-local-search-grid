import {
  CollectKindSchema,
  CollectReasonSchema,
  CollectStatusSchema,
  PostItemSchema,
  ReviewItemSchema,
} from '@gbp/shared';
import { z } from 'zod';

/**
 * Reviews and updates the Maps page loaded in the user's browser, as
 * reported by the content script: what the user scrolled to, or everything
 * after a "Load all" the user started. The items live in the extension's own
 * IndexedDB (never in storage.session, whose quota is small) and never leave
 * the device; a small status record per tab sits in storage.session so the
 * side panel can follow progress. The user may save a set to the local
 * history and export it; author names and photos are never part of an item.
 */

/** Most items kept per tab (the "Load all" limits of the options page are lower). */
export const MAX_STORED_REVIEWS = 10_000;
export const MAX_STORED_POSTS = 2_000;
/** Default "Load all" limits (configurable on the options page). */
export const DEFAULT_COLLECT_REVIEWS = 2_000;
export const DEFAULT_COLLECT_POSTS = 300;
/** A running collection that reported nothing for this long is considered dead. */
export const COLLECT_STALE_MS = 45_000;
export const MAX_SNAPSHOTS = 200;

const count = z.number().int().nonnegative();

/** Where a "Load all" stands, as stored and shown. */
export const CollectStateSchema = z.object({
  status: CollectStatusSchema,
  reason: CollectReasonSchema.optional(),
  loaded: count,
  expected: count.optional(),
  limit: count.optional(),
  startedAt: z.number(),
  updatedAt: z.number(),
});
export type CollectState = z.infer<typeof CollectStateSchema>;

/** Per-tab status record in storage.session (no items: those are in IndexedDB). */
export const LoadedMetaSchema = z.object({
  /** Route (place) the items belong to; a new route starts over. */
  route: z.string().max(4096),
  url: z.string().max(4096),
  reviewCount: count,
  postCount: count,
  collect: z.object({
    reviews: CollectStateSchema.optional(),
    posts: CollectStateSchema.optional(),
  }),
  updatedAt: z.number(),
});
export type LoadedMeta = z.infer<typeof LoadedMetaSchema>;

export function loadedDataKey(tabId: number): string {
  return `loaded:${tabId}`;
}

/** Place a saved set belongs to (ids only, to group sets over time). */
export const SnapshotPlaceSchema = z.object({
  name: z.string().max(300),
  placeId: z.string().max(200).optional(),
  cid: z.string().max(40).optional(),
  featureId: z.string().max(80).optional(),
});
export type SnapshotPlace = z.infer<typeof SnapshotPlaceSchema>;

export function snapshotPlaceKey(place: SnapshotPlace): string {
  if (place.cid) return `cid:${place.cid}`;
  if (place.placeId) return `pid:${place.placeId}`;
  if (place.featureId) return `fid:${place.featureId.toLowerCase()}`;
  return `name:${place.name.trim().toLowerCase()}`;
}

/** A set of reviews or updates the user saved to the local history. */
export const SnapshotSchema = z.object({
  id: z.string().min(1).max(64),
  kind: CollectKindSchema,
  savedAt: z.number(),
  place: SnapshotPlaceSchema,
  placeKey: z.string().max(400),
  url: z.string().max(4096),
  count,
  /** Review count the profile announced when the set was saved. */
  expected: count.optional(),
  /** How the "Load all" that produced the set ended, when there was one. */
  status: CollectStatusSchema.optional(),
  /** Mean rating of the saved reviews. */
  avgRating: z.number().min(0).max(5).optional(),
  reviews: z.array(ReviewItemSchema).max(MAX_STORED_REVIEWS).optional(),
  posts: z.array(PostItemSchema).max(MAX_STORED_POSTS).optional(),
});
export type Snapshot = z.infer<typeof SnapshotSchema>;

/** Light version for lists (no items). */
export const SnapshotSummarySchema = SnapshotSchema.omit({ reviews: true, posts: true });
export type SnapshotSummary = z.infer<typeof SnapshotSummarySchema>;

export function snapshotSummary(snapshot: Snapshot): SnapshotSummary {
  const { reviews: _reviews, posts: _posts, ...rest } = snapshot;
  return rest;
}

export const EXPORT_FORMATS = ['csv', 'json'] as const;
export const ExportFormatSchema = z.enum(EXPORT_FORMATS);
export type ExportFormat = z.infer<typeof ExportFormatSchema>;

const tabId = z.number().int().nonnegative();
const snapshotId = z.string().min(1).max(64);

export const BrowserDataRequestSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('browser-data/reviews'), tabId }),
  z.object({ type: z.literal('browser-data/posts'), tabId }),
  z.object({ type: z.literal('browser-data/status'), tabId, kind: CollectKindSchema }),
  /** The user clicked "Load all". */
  z.object({ type: z.literal('browser-data/collect'), tabId, kind: CollectKindSchema }),
  /** The user clicked "Cancel". */
  z.object({ type: z.literal('browser-data/cancel'), tabId, kind: CollectKindSchema }),
  /** Saves what the tab loaded as a set in the local history. */
  z.object({ type: z.literal('browser-data/save'), tabId, kind: CollectKindSchema }),
  z.object({
    type: z.literal('browser-data/snapshots'),
    kind: CollectKindSchema,
    placeKey: z.string().max(400).optional(),
  }),
  z.object({ type: z.literal('browser-data/snapshot'), id: snapshotId }),
  z.object({ type: z.literal('browser-data/snapshot-delete'), id: snapshotId }),
  /** Export of what the tab loaded (`tabId`) or of a saved set (`snapshotId`). */
  z.object({
    type: z.literal('browser-data/export'),
    kind: CollectKindSchema,
    format: ExportFormatSchema,
    tabId: tabId.optional(),
    snapshotId: snapshotId.optional(),
  }),
]);
export type BrowserDataRequest = z.infer<typeof BrowserDataRequestSchema>;

/** Counts and "Load all" state of one kind on a tab (cheap: no items). */
export const LoadedStatusSchema = z.object({
  url: z.string().nullable(),
  count,
  collect: CollectStateSchema.nullable(),
  /** Limit a "Load all" started now would use. */
  limit: count,
  /** Review count of the profile, when known (reviews only). */
  expected: count.nullable(),
  placeKey: z.string().nullable(),
});
export type LoadedStatus = z.infer<typeof LoadedStatusSchema>;

export const LoadedReviewsSchema = z.object({
  url: z.string().nullable(),
  reviews: z.array(ReviewItemSchema),
});
export const LoadedPostsSchema = z.object({
  url: z.string().nullable(),
  posts: z.array(PostItemSchema),
});
export type LoadedReviews = z.infer<typeof LoadedReviewsSchema>;
export type LoadedPosts = z.infer<typeof LoadedPostsSchema>;

/** A file for the user to save. */
export const BrowserDataExportSchema = z.object({
  fileName: z.string().max(200),
  mime: z.string().max(80),
  text: z.string(),
});
export type BrowserDataExport = z.infer<typeof BrowserDataExportSchema>;

export const BROWSER_EXPORT_FORMAT = 'gbp-maps-extension.browser-data';

/**
 * JSON export of a set read in the browser. Strict on purpose: an item can
 * only carry the fields of `ReviewItemSchema` / `PostItemSchema`, none of
 * which identifies an author.
 */
export const BrowserDataExportFileSchema = z.strictObject({
  format: z.literal(BROWSER_EXPORT_FORMAT),
  version: z.literal(1),
  exportedAt: z.number(),
  source: z.literal('browser'),
  kind: CollectKindSchema,
  place: SnapshotPlaceSchema.nullable(),
  url: z.string().nullable(),
  savedAt: z.number().optional(),
  count,
  reviews: z.array(ReviewItemSchema.strict()).optional(),
  posts: z.array(PostItemSchema.strict()).optional(),
});
export type BrowserDataExportFile = z.infer<typeof BrowserDataExportFileSchema>;

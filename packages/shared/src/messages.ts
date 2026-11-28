import { z } from 'zod';
import { PlaceDetailsSchema } from './place.js';

/**
 * Messages exchanged between content scripts and the service worker via
 * `chrome.runtime.sendMessage` / `chrome.tabs.sendMessage`.
 * Every message is a discriminated union on `type` and must be validated with
 * the matching schema on receipt (never trust the other side blindly).
 * The tab id comes from `sender.tab.id`, never from the payload.
 */

/** Which Google surface the content script is running on. */
export const PageKindSchema = z.enum([
  'maps_place',
  'maps_search',
  'local_finder',
  'serp_pack',
  'other',
]);
export type PageKind = z.infer<typeof PageKindSchema>;

/** Where extracted place data came from, in priority order. */
export const PlaceSourceSchema = z.enum(['network', 'app_state', 'dom']);
export type PlaceSource = z.infer<typeof PlaceSourceSchema>;

/** Longest page URL accepted in a message (a Maps URL with its `data=` part is far shorter). */
export const MAX_PAGE_URL_CHARS = 8192;
/** Most places one `places/listed` message carries (a result list shows far fewer at a time). */
export const MAX_PLACES_PER_MESSAGE = 200;

const PageUrlSchema = z.url().max(MAX_PAGE_URL_CHARS);

// ---------- content script -> service worker ----------

export const PingMessageSchema = z.object({ type: z.literal('ping') });

export const PageNavigatedMessageSchema = z.object({
  type: z.literal('page/navigated'),
  url: PageUrlSchema,
  pageKind: PageKindSchema,
});

export const PlaceDetectedMessageSchema = z.object({
  type: z.literal('place/detected'),
  url: PageUrlSchema,
  source: PlaceSourceSchema,
  place: PlaceDetailsSchema,
});

export const PlacesListedMessageSchema = z.object({
  type: z.literal('places/listed'),
  url: PageUrlSchema,
  source: PlaceSourceSchema,
  places: z.array(PlaceDetailsSchema).max(MAX_PLACES_PER_MESSAGE),
});

// ---------- reviews and posts read from what the page already loaded ----------

/** `YYYY-MM-DD` or a full ISO 8601 timestamp; month 01-12 and day 01-31 only. */
const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/)
  .max(40);

export const MAX_REVIEW_TEXT_CHARS = 2000;
export const MAX_POST_TEXT_CHARS = 1500;

/**
 * One review, minimized: the author's name, photo and profile link are never
 * part of it (unknown keys are stripped on parse). `dateApproximate` is true
 * when the date was derived from a relative label such as "3 weeks ago".
 */
export const ReviewItemSchema = z.object({
  id: z.string().min(1).max(200),
  rating: z.number().int().min(1).max(5),
  date: IsoDateSchema.optional(),
  dateApproximate: z.boolean(),
  text: z.string().max(MAX_REVIEW_TEXT_CHARS).optional(),
  ownerResponse: z
    .object({
      text: z.string().max(MAX_REVIEW_TEXT_CHARS).optional(),
      date: IsoDateSchema.optional(),
      dateApproximate: z.boolean(),
    })
    .optional(),
  /** Author is a Local Guide (only when shown). */
  localGuide: z.boolean().optional(),
  /** Number of reviews the author wrote (only when shown). */
  authorReviewCount: z.number().int().nonnegative().optional(),
  /** Photos attached to the review (0 when none; absent when the source does not say). */
  photoCount: z.number().int().nonnegative().optional(),
  /** Whether the review has written text (false for rating-only reviews; absent when unknown). */
  hasText: z.boolean().optional(),
});
export type ReviewItem = z.infer<typeof ReviewItemSchema>;

/** Call-to-action button types of a profile update (post). */
export const PostCtaSchema = z.enum([
  'learn_more',
  'book',
  'order',
  'buy',
  'sign_up',
  'call',
  'get_offer',
  'other',
]);
export type PostCta = z.infer<typeof PostCtaSchema>;

/** One profile update ("post"). */
export const PostItemSchema = z.object({
  id: z.string().min(1).max(200).optional(),
  date: IsoDateSchema.optional(),
  dateApproximate: z.boolean(),
  text: z.string().max(MAX_POST_TEXT_CHARS).optional(),
  hasLink: z.boolean(),
  hasMedia: z.boolean(),
  ctaType: PostCtaSchema.optional(),
});
export type PostItem = z.infer<typeof PostItemSchema>;

export const MAX_LOADED_REVIEWS_PER_MESSAGE = 500;
export const MAX_LOADED_POSTS_PER_MESSAGE = 200;

/** Reviews of the open profile found in captured responses or the visible DOM. */
export const ReviewsLoadedMessageSchema = z.object({
  type: z.literal('reviews/loaded'),
  url: z.url(),
  reviews: z.array(ReviewItemSchema).max(MAX_LOADED_REVIEWS_PER_MESSAGE),
});

/** Updates (posts) of the open profile found in captured responses or the visible DOM. */
export const PostsLoadedMessageSchema = z.object({
  type: z.literal('posts/loaded'),
  url: z.url(),
  posts: z.array(PostItemSchema).max(MAX_LOADED_POSTS_PER_MESSAGE),
});

// ---------- "Load all": user-started collection of reviews / updates ----------

/**
 * What a collection gathers. It only ever starts from a click in the side
 * panel: the content script then opens the reviews (or updates) of the
 * profile on screen and scrolls that pane, and the page itself loads the
 * data. The extension issues no request of its own.
 */
export const CollectKindSchema = z.enum(['reviews', 'posts']);
export type CollectKind = z.infer<typeof CollectKindSchema>;

/**
 * `running` while scrolling; then `complete` (everything the profile has),
 * `partial` (stopped early: limit reached or the page stopped loading),
 * `stopped` (the user cancelled, the tab navigated or was turned off) or
 * `error` (could not start, e.g. the profile has no reviews tab).
 */
export const CollectStatusSchema = z.enum(['running', 'complete', 'partial', 'stopped', 'error']);
export type CollectStatus = z.infer<typeof CollectStatusSchema>;

export const CollectReasonSchema = z.enum([
  'all_loaded',
  'no_more_pages',
  'limit',
  'stalled',
  'cancelled',
  'navigated',
  'disabled',
  'not_found',
  'busy',
  'failed',
]);
export type CollectReason = z.infer<typeof CollectReasonSchema>;

/** Hard ceilings of the per-collection limits (the defaults are lower, see the options page). */
export const MAX_COLLECT_REVIEWS = 10_000;
export const MAX_COLLECT_POSTS = 2_000;

const count = z.number().int().nonnegative().max(1_000_000);

/** Content script -> service worker: where a collection stands. */
export const CollectProgressMessageSchema = z.object({
  type: z.literal('collect/progress'),
  url: z.url(),
  kind: CollectKindSchema,
  status: CollectStatusSchema,
  reason: CollectReasonSchema.optional(),
  /** Items read so far for the place on screen. */
  loaded: count,
  /** Total the profile announces (its review count), when known. */
  expected: count.optional(),
});
export type CollectProgressMessage = z.infer<typeof CollectProgressMessageSchema>;

/** Side panel sections a content script button can deep-link into. */
export const PanelViewSchema = z.enum([
  'audit',
  'geogrid',
  'teleport',
  'ai',
  'reviews',
  'posts',
  'local-scan',
  'website',
  'history',
]);
export type PanelView = z.infer<typeof PanelViewSchema>;

export const OpenSidePanelMessageSchema = z.object({
  type: z.literal('sidepanel/open'),
  /** Section to show; the panel keeps its current section when omitted. */
  view: PanelViewSchema.optional(),
});

/** Asks for the parser map (remote `/api/config` cached by the service worker, or the bundled fallback). */
export const GetParserMapMessageSchema = z.object({ type: z.literal('config/get-parser-map') });

/** Asks whether the content script may run on its tab (reply: `TabRuntimeState`). */
export const GetTabStateMessageSchema = z.object({ type: z.literal('tab/get-state') });

/** The user clicked the in-page "Analyze" button (click-only mode). Reply: `TabRuntimeState`. */
export const AnalyzeTabMessageSchema = z.object({ type: z.literal('tab/analyze') });

export const ContentToBackgroundMessageSchema = z.discriminatedUnion('type', [
  PingMessageSchema,
  PageNavigatedMessageSchema,
  PlaceDetectedMessageSchema,
  PlacesListedMessageSchema,
  OpenSidePanelMessageSchema,
  GetParserMapMessageSchema,
  GetTabStateMessageSchema,
  AnalyzeTabMessageSchema,
  ReviewsLoadedMessageSchema,
  PostsLoadedMessageSchema,
  CollectProgressMessageSchema,
]);
export type ContentToBackgroundMessage = z.infer<typeof ContentToBackgroundMessageSchema>;

// ---------- service worker -> content script ----------

export const SetTabEnabledMessageSchema = z.object({
  type: z.literal('tab/set-enabled'),
  enabled: z.boolean(),
});

export const RequestPlaceMessageSchema = z.object({ type: z.literal('place/request') });

/** Start processing now (click-only mode: the user opened the side panel or clicked "Analyze"). */
export const ActivateTabMessageSchema = z.object({ type: z.literal('tab/activate') });

/**
 * The user clicked "Load all" in the side panel: scroll the reviews / updates
 * pane of the profile on screen until everything is loaded or `limit` is hit.
 */
export const CollectStartMessageSchema = z.object({
  type: z.literal('collect/start'),
  kind: CollectKindSchema,
  limit: z.number().int().min(1).max(MAX_COLLECT_REVIEWS),
  expected: count.optional(),
});

/** The user clicked "Cancel" (no `kind`: cancel whatever is running). */
export const CollectCancelMessageSchema = z.object({
  type: z.literal('collect/cancel'),
  kind: CollectKindSchema.optional(),
});

/**
 * "Is a content script of this build alive on the tab?" The content script
 * answers `{ ok: true, data: { alive: true } }` by itself; no answer means the
 * tab was opened before the extension was installed, updated or re-enabled.
 */
export const PingTabMessageSchema = z.object({ type: z.literal('tab/ping') });

/**
 * The user picked a result in the side panel's list: open it by clicking the
 * result's own link on the page (the page then loads the profile itself).
 * The result is named by the ids the page's list gave it.
 */
export const OpenListedMessageSchema = z.object({
  type: z.literal('list/open'),
  name: z.string().min(1).max(300),
  featureId: z.string().min(1).max(100).optional(),
  placeId: z.string().min(1).max(200).optional(),
  cid: z.string().min(1).max(40).optional(),
});
export type OpenListedMessage = z.infer<typeof OpenListedMessageSchema>;

export const BackgroundToContentMessageSchema = z.discriminatedUnion('type', [
  SetTabEnabledMessageSchema,
  RequestPlaceMessageSchema,
  ActivateTabMessageSchema,
  CollectStartMessageSchema,
  CollectCancelMessageSchema,
  PingTabMessageSchema,
  OpenListedMessageSchema,
]);
export type BackgroundToContentMessage = z.infer<typeof BackgroundToContentMessageSchema>;

// ---------- replies ----------

/** What a content script may do on its tab, as decided by the service worker. */
export const TabRuntimeStateSchema = z.object({
  /** Global switch AND the per-tab switch. When false the content script stays idle. */
  enabled: z.boolean(),
  /** "Only on click" mode: wait for an explicit user action before processing anything. */
  clickOnly: z.boolean(),
  /** The user already activated this tab (only meaningful when `clickOnly`). */
  activated: z.boolean(),
  /**
   * What each result of a list gets (a setting): every category plus the
   * shortcuts, the primary category alone, or nothing. Absent means `all`.
   */
  listCategories: z.enum(['all', 'primary', 'off']).optional(),
});
export type TabRuntimeState = z.infer<typeof TabRuntimeStateSchema>;

/** Builds the Zod schema of a `MessageResponse<T>` envelope, to validate replies on receipt. */
export function messageResponseSchema<T extends z.ZodType>(data: T) {
  return z.discriminatedUnion('ok', [
    z.object({ ok: z.literal(true), data }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]);
}

// ---------- generic reply envelope ----------

export type MessageResponse<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

/** Map from message type to its message shape, for typed handlers. */
export type MessageOfType<M extends { type: string }, K extends M['type']> = Extract<
  M,
  { type: K }
>;

export function parseContentMessage(input: unknown): ContentToBackgroundMessage | null {
  const r = ContentToBackgroundMessageSchema.safeParse(input);
  return r.success ? r.data : null;
}

export function parseBackgroundMessage(input: unknown): BackgroundToContentMessage | null {
  const r = BackgroundToContentMessageSchema.safeParse(input);
  return r.success ? r.data : null;
}

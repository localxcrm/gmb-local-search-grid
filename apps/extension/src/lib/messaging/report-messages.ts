import {
  PlaceDetailsSchema,
  PlaceSourceSchema,
  PostCtaSchema,
  PostItemSchema,
  ReviewItemSchema,
} from '@gbp/shared';
import { MAX_GRID_SIZE } from '@gbp/geo';
import { z } from 'zod';
import {
  CompetitorSchema,
  DeviceSchema,
  GeogridModeSchema,
  GridSizeSchema,
  MAX_GRID_INDEX,
  LanguageCodeSchema,
  MAX_DEPTH,
  ScanPlaceSchema,
  SpacingSchema,
} from '../history/schema';
import { MAX_LISTED_PLACES } from './panel';
import { TeleportResultSchema } from './teleport-messages';

/**
 * PDF reports. The report page (`report.html`, an extension page) prints
 * what a tab of the side panel shows.
 *
 * - A report that is already stored (a History scan, a DataForSEO audit, a
 *   saved set of reviews or updates, a Website Audit, an AI visibility check)
 *   travels as an id in the page's URL hash; the page reads it through the
 *   same routes as the side panel, so the checks of those routes apply.
 * - A report that only exists in the side panel (the Basic Audit of the open
 *   profile, a Local Scan, reviews and updates loaded in the browser, a rank
 *   check, a scan still running) is handed to the service worker with
 *   `report/put`, which keeps it in `chrome.storage.session` under a random
 *   key for ten minutes; the page asks for it with `report/get`.
 *
 * Nothing here is sent to any server, and neither route is reachable from a
 * content script (they are extension-page routes, see `background/router.ts`).
 */

/** How long a handed-over report can be opened. */
export const REPORT_TTL_MS = 10 * 60_000;
/** Reports kept at once; the oldest goes when another one arrives. */
export const REPORT_MAX_ENTRIES = 6;
/** Largest payload kept (characters of its JSON): `storage.session` holds 10 MB in all. */
export const REPORT_MAX_CHARS = 2_500_000;
/**
 * Bytes all kept reports may take together (as UTF-8 JSON). `storage.session`
 * holds 10 MB and is shared with the vault session and the tab state, so the
 * oldest reports go first to stay well under it.
 */
export const REPORT_TOTAL_MAX_BYTES = 6_000_000;
/** 128 random bits, hex. */
export const REPORT_KEY_RE = /^[a-f0-9]{32}$/;
export const ReportKeySchema = z.string().regex(REPORT_KEY_RE);

/** Reviews printed in full; above this only the most recent ones are listed. */
export const REPORT_REVIEWS_MAX = 200;
/** Updates printed in full. */
export const REPORT_POSTS_MAX = 100;

const count = z.number().int().nonnegative();
const month = z.string().regex(/^\d{4}-\d{2}$/);

/** Whose report it is: the header of the document. */
export const ReportBusinessSchema = z.strictObject({
  name: z.string().trim().min(1).max(300),
  address: z.string().trim().max(500).optional(),
});
export type ReportBusiness = z.infer<typeof ReportBusinessSchema>;

// ---------- Geogrid ----------

/** One point of a scan as printed (a running scan still has pending points). */
export const ReportScanPointSchema = z.strictObject({
  row: z.number().int().min(0).max(MAX_GRID_INDEX),
  col: z.number().int().min(0).max(MAX_GRID_INDEX),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  status: z.enum(['pending', 'posted', 'done', 'failed', 'cancelled']),
  rank: z.number().int().min(1).max(700).nullable(),
  top3: z.array(CompetitorSchema).max(3),
});
export type ReportScanPoint = z.infer<typeof ReportScanPointSchema>;

/** A scan as printed: a saved one, or the current state of a job for one keyword. */
export const ReportScanSchema = z.strictObject({
  place: ScanPlaceSchema,
  keyword: z.string().trim().min(1).max(200),
  createdAt: z.number().int().nonnegative(),
  gridSize: GridSizeSchema,
  spacing: SpacingSchema,
  zoom: z.number().int().min(3).max(21),
  mode: GeogridModeSchema,
  languageCode: LanguageCodeSchema,
  device: DeviceSchema,
  depth: z.number().int().min(1).max(MAX_DEPTH),
  estimatedCost: z.number().min(0).optional(),
  actualCost: z.number().min(0).optional(),
  /** False for a scan that was still running, or was stopped, when the report was made. */
  complete: z.boolean(),
  points: z
    .array(ReportScanPointSchema)
    .min(1)
    .max(MAX_GRID_SIZE * MAX_GRID_SIZE),
});
export type ReportScan = z.infer<typeof ReportScanSchema>;

// ---------- Reviews and updates ----------

/** Mirror of `ReviewMetrics` (lib/reviews/metrics.ts). */
export const ReviewMetricsSchema = z.strictObject({
  count,
  avgRating: z.number().min(0).max(5).nullable(),
  distribution: z.strictObject({ 1: count, 2: count, 3: count, 4: count, 5: count }),
  dated: count,
  approximateDates: count,
  monthly: z
    .array(z.strictObject({ month, count, avgRating: z.number().min(0).max(5).nullable() }))
    .max(120),
  responded: count,
  responseRate: z.number().min(0).max(100).nullable(),
  avgResponseDays: z.number().min(0).nullable(),
  responseTimeSamples: count,
  velocity: z.strictObject({ m3: z.number(), m6: z.number(), m12: z.number() }),
  recent: z.strictObject({ d30: count, m6: count, m12: count }),
  withPhotos: count,
  photosKnown: count,
  withoutText: count,
  localGuides: count,
  authorsKnown: count,
  avgAuthorReviews: z.number().min(0).nullable(),
  authorCountSamples: count,
  topTerms: z
    .array(
      z.strictObject({
        term: z.string().max(120),
        count,
        n: z.union([z.literal(1), z.literal(2)]),
      }),
    )
    .max(40),
});

/**
 * Reviews as printed: the metrics over every review, plus the most recent
 * ones in full. `ReviewItemSchema` has no author name, photo or profile link,
 * and unknown keys are dropped on parse, so none can ride along.
 */
export const ReviewsReportDataSchema = z.strictObject({
  /** Reviews the metrics were computed over. */
  total: count,
  /** Clock the "last 30 days" style counts refer to. */
  at: z.number().int().nonnegative(),
  metrics: ReviewMetricsSchema,
  /** Most recent first. */
  reviews: z.array(ReviewItemSchema).max(REPORT_REVIEWS_MAX),
});
export type ReviewsReportData = z.infer<typeof ReviewsReportDataSchema>;

/** Mirror of `PostMetrics` (lib/posts/metrics.ts) without its timeline. */
export const PostMetricsSchema = z.strictObject({
  count,
  dated: count,
  approximateDates: count,
  monthly: z
    .array(z.strictObject({ month, count, avgRating: z.number().min(0).max(5).nullable() }))
    .max(120),
  perMonth: z.strictObject({ m3: z.number(), m6: z.number(), m12: z.number() }),
  avgChars: z.number().min(0).nullable(),
  linkRate: z.number().min(0).max(100).nullable(),
  mediaRate: z.number().min(0).max(100).nullable(),
  ctas: z.array(z.strictObject({ cta: PostCtaSchema, count })).max(8),
  daysSinceLast: count.nullable(),
});
export type PostMetricsSummary = z.infer<typeof PostMetricsSchema>;

export const PostsReportDataSchema = z.strictObject({
  total: count,
  at: z.number().int().nonnegative(),
  metrics: PostMetricsSchema,
  /** Most recent first. */
  posts: z.array(PostItemSchema).max(REPORT_POSTS_MAX),
  /** DataForSEO audits with competitors: one row per business. */
  comparison: z
    .array(
      z.strictObject({
        name: z.string().max(300),
        isTarget: z.boolean(),
        metrics: PostMetricsSchema.nullable(),
      }),
    )
    .max(8)
    .optional(),
});
export type PostsReportData = z.infer<typeof PostsReportDataSchema>;

// ---------- Rank check (Teleport) ----------

export const ReportTeleportSchema = z.strictObject({
  target: ScanPlaceSchema,
  /** The single teleport shown in the tab, if any. */
  single: z
    .strictObject({
      keyword: z.string().max(200),
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      startedAt: z.number(),
      result: TeleportResultSchema.optional(),
    })
    .optional(),
});
export type ReportTeleport = z.infer<typeof ReportTeleportSchema>;

// ---------- payloads handed over through the service worker ----------

export const ReportPayloadSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('basic_audit'),
    place: PlaceDetailsSchema,
    source: PlaceSourceSchema.optional(),
  }),
  z.strictObject({ type: z.literal('geogrid'), scan: ReportScanSchema }),
  z.strictObject({ type: z.literal('teleport'), teleport: ReportTeleportSchema }),
  z.strictObject({
    type: z.literal('reviews'),
    business: ReportBusinessSchema,
    data: ReviewsReportDataSchema,
  }),
  z.strictObject({
    type: z.literal('posts'),
    business: ReportBusinessSchema,
    data: PostsReportDataSchema,
  }),
  z.strictObject({
    type: z.literal('local_scan'),
    /** Results of the search the tab loaded, in the order Maps listed them. */
    places: z.array(PlaceDetailsSchema).min(1).max(MAX_LISTED_PLACES),
    url: z.string().max(4096).optional(),
    target: PlaceDetailsSchema.nullable(),
    unit: z.enum(['km', 'mi']),
    /** DataForSEO enrichment shown under the table, read by id on the report page. */
    enrichJobId: z.string().min(1).max(64).optional(),
  }),
]);
export type ReportPayload = z.infer<typeof ReportPayloadSchema>;
export type ReportPayloadType = ReportPayload['type'];

// ---------- routes ----------

export const ReportRequestSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('report/put'), payload: ReportPayloadSchema }),
  z.object({ type: z.literal('report/get'), key: ReportKeySchema }),
]);
export type ReportRequest = z.infer<typeof ReportRequestSchema>;

export const ReportTicketSchema = z.object({
  key: ReportKeySchema,
  expiresAt: z.number(),
});
export type ReportTicket = z.infer<typeof ReportTicketSchema>;

/** What `chrome.storage.session` holds for one report, and what `report/get` returns. */
export const ReportEntrySchema = z.object({
  createdAt: z.number(),
  expiresAt: z.number(),
  payload: ReportPayloadSchema,
});
export type ReportEntry = z.infer<typeof ReportEntrySchema>;

// ---------- what the report page is asked to print (its URL hash) ----------

const id = z.string().min(1).max(64);

export const ReportRefSchema = z.discriminatedUnion('kind', [
  /** A report handed over with `report/put`. */
  z.strictObject({ kind: z.literal('temp'), key: ReportKeySchema }),
  /** A scan of the History. */
  z.strictObject({ kind: z.literal('scan'), id }),
  /** Two scans of the History, compared. */
  z.strictObject({ kind: z.literal('compare'), a: id, b: id }),
  /** A DataForSEO audit: reviews, updates or the Local Scan enrichment. */
  z.strictObject({ kind: z.literal('audit'), id }),
  /** A saved set of reviews or updates read in the browser. */
  z.strictObject({ kind: z.literal('snapshot'), id }),
  z.strictObject({ kind: z.literal('website'), id }),
  z.strictObject({ kind: z.literal('visibility'), id }),
]);
export type ReportRef = z.infer<typeof ReportRefSchema>;

export interface ReportOptions {
  /** Reviews: print the review list too (default), or the metrics only. */
  list: boolean;
}

/** `kind=scan&id=…` (no leading `#`). Ids and keys are URL-safe, encoded anyway. */
export function reportHash(ref: ReportRef, options: Partial<ReportOptions> = {}): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(ref)) params.set(name, String(value));
  if (options.list === false) params.set('list', '0');
  return params.toString();
}

/** The reference and options of a hash, or null when it is not one of ours. */
export function parseReportHash(hash: string): { ref: ReportRef; options: ReportOptions } | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const list = params.get('list') !== '0';
  params.delete('list');
  const ref = ReportRefSchema.safeParse(Object.fromEntries(params));
  return ref.success ? { ref: ref.data, options: { list } } : null;
}

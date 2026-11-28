import {
  DATAFORSEO_PRICING,
  PostItemSchema,
  ReviewItemSchema,
  estimateReviewsCost,
  priceTask,
  roundUsd,
} from '@gbp/shared';
import { z } from 'zod';
import { LanguageCodeSchema } from '../history/schema';

/**
 * DataForSEO audits (Review Audit, Post Audit, Local Scan enrichment) between
 * the side panel and the service worker. Jobs use the Standard queue
 * (task_post, then task_get on an alarm), are kept in their own IndexedDB
 * database and may be exported: they hold only data returned by DataForSEO
 * with the user's key, never data read from the Maps page.
 */

export const AUDIT_KINDS = ['reviews', 'updates', 'business_info'] as const;
export const AuditKindSchema = z.enum(AUDIT_KINDS);
export type AuditKind = z.infer<typeof AuditKindSchema>;

export const DEFAULT_REVIEWS_DEPTH = 100;
export const MAX_REVIEWS_DEPTH = 1000;
export const DEFAULT_UPDATES_DEPTH = 20;
export const MAX_UPDATES_DEPTH = 100;
/** Post Audit: the business plus up to 3 competitors. */
export const MAX_UPDATE_TARGETS = 4;
export const MAX_ENRICH_TARGETS = 20;
export const MAX_ACTIVE_AUDITS = 3;

const LOCATION_RE = /^-?\d{1,2}(\.\d+)?,-?\d{1,3}(\.\d+)?$/;

/** Business to look up: CID when known (most precise), otherwise its name near the location. */
export const AuditTargetSchema = z.strictObject({
  name: z.string().trim().min(1).max(300),
  cid: z
    .string()
    .regex(/^\d{1,30}$/)
    .optional(),
});
export type AuditTarget = z.infer<typeof AuditTargetSchema>;

const maxTargets: Readonly<Record<AuditKind, number>> = {
  reviews: 1,
  updates: MAX_UPDATE_TARGETS,
  business_info: MAX_ENRICH_TARGETS,
};

export const AuditParamsSchema = z
  .strictObject({
    kind: AuditKindSchema,
    targets: z.array(AuditTargetSchema).min(1).max(MAX_ENRICH_TARGETS),
    /** `lat,lng` the search is made around (the business or the map center). */
    locationCoordinate: z.string().regex(LOCATION_RE),
    languageCode: LanguageCodeSchema,
    /** Reviews or updates per business; ignored for business_info. */
    depth: z.number().int().min(10).max(MAX_REVIEWS_DEPTH),
  })
  .refine((p) => p.targets.length <= maxTargets[p.kind], {
    message: 'too many targets',
    path: ['targets'],
  })
  .refine((p) => p.kind !== 'updates' || p.depth <= MAX_UPDATES_DEPTH, {
    message: 'depth too large',
    path: ['depth'],
  });
export type AuditParams = z.infer<typeof AuditParamsSchema>;

/** Estimated cost (USD) before starting. */
export function estimateAuditCost(params: Pick<AuditParams, 'kind' | 'targets' | 'depth'>): number {
  const n = params.targets.length;
  switch (params.kind) {
    case 'reviews':
      return roundUsd(n * estimateReviewsCost(params.depth, 'standard'));
    case 'updates':
      return roundUsd(
        n * priceTask(DATAFORSEO_PRICING.business_data.my_business_updates.standard, params.depth),
      );
    case 'business_info':
      return roundUsd(n * priceTask(DATAFORSEO_PRICING.business_data.my_business_info.standard));
  }
}

/** Business data as returned by my_business_info (no personal data). */
export const BusinessInfoSchema = z.object({
  title: z.string().max(300).optional(),
  category: z.string().max(200).optional(),
  additionalCategories: z.array(z.string().max(200)).max(30),
  cid: z.string().max(40).optional(),
  placeId: z.string().max(200).optional(),
  rating: z.number().min(0).max(5).optional(),
  reviewsCount: z.number().int().nonnegative().optional(),
  website: z.string().max(500).optional(),
  phone: z.string().max(50).optional(),
  address: z.string().max(500).optional(),
  isClaimed: z.boolean().optional(),
  attributes: z.array(z.string().max(120)).max(60),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});
export type BusinessInfo = z.infer<typeof BusinessInfoSchema>;

/** Summary of the profile as returned with reviews or updates. */
export const AuditProfileSchema = z.object({
  title: z.string().max(300).optional(),
  rating: z.number().min(0).max(5).optional(),
  reviewsCount: z.number().int().nonnegative().optional(),
});

export const AuditTaskStatusSchema = z.enum(['pending', 'posted', 'done', 'failed']);
export type AuditTaskStatus = z.infer<typeof AuditTaskStatusSchema>;

export const AuditTaskSchema = z.object({
  /** Index in `params.targets`. */
  index: z
    .number()
    .int()
    .min(0)
    .max(MAX_ENRICH_TARGETS - 1),
  status: AuditTaskStatusSchema,
  taskId: z.string().max(64).optional(),
  error: z.string().max(40).optional(),
  profile: AuditProfileSchema.optional(),
  reviews: z.array(ReviewItemSchema).max(MAX_REVIEWS_DEPTH).optional(),
  posts: z.array(PostItemSchema).max(MAX_UPDATES_DEPTH).optional(),
  info: BusinessInfoSchema.nullable().optional(),
});
export type AuditTask = z.infer<typeof AuditTaskSchema>;

export const AuditStatusSchema = z.enum(['waiting', 'done', 'failed', 'cancelled']);
export type AuditStatus = z.infer<typeof AuditStatusSchema>;

export const AuditJobSchema = z.object({
  id: z.string().min(1).max(64),
  createdAt: z.number(),
  updatedAt: z.number(),
  status: AuditStatusSchema,
  params: AuditParamsSchema,
  estimatedCost: z.number().min(0),
  /** Sum of the `cost` DataForSEO reported (USD). */
  actualCost: z.number().min(0),
  tasks: z.array(AuditTaskSchema),
  /** Job-level error (provider refused the batch, deadline...); blocking errors while waiting. */
  error: z.string().max(40).optional(),
});
export type AuditJob = z.infer<typeof AuditJobSchema>;

/** Light version for lists (no results). */
export const AuditSummarySchema = AuditJobSchema.pick({
  id: true,
  createdAt: true,
  updatedAt: true,
  status: true,
  params: true,
  estimatedCost: true,
  actualCost: true,
  error: true,
});
export type AuditSummary = z.infer<typeof AuditSummarySchema>;

const jobId = z.string().min(1).max(64);

export const AuditRequestSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('audits/estimate'), params: AuditParamsSchema }),
  z.object({
    type: z.literal('audits/start'),
    params: AuditParamsSchema,
    /** The estimate the user confirmed; refused when it no longer matches. */
    confirmedCost: z.number().min(0),
  }),
  z.object({ type: z.literal('audits/get'), jobId }),
  z.object({ type: z.literal('audits/list'), kind: AuditKindSchema.optional() }),
  z.object({ type: z.literal('audits/cancel'), jobId }),
  z.object({ type: z.literal('audits/delete'), jobId }),
  z.object({ type: z.literal('audits/export'), jobId }),
]);
export type AuditRequest = z.infer<typeof AuditRequestSchema>;

export const AuditEstimateSchema = z.object({
  tasks: z.number().int(),
  estimatedCost: z.number(),
});
export type AuditEstimate = z.infer<typeof AuditEstimateSchema>;

export const AUDIT_EXPORT_FORMAT = 'gbp-maps-extension.dataforseo-audit';

/** Export file: DataForSEO data and the request parameters only. */
export const AuditExportSchema = z.strictObject({
  format: z.literal(AUDIT_EXPORT_FORMAT),
  version: z.literal(1),
  exportedAt: z.number(),
  source: z.literal('dataforseo'),
  job: z.strictObject({
    id: z.string(),
    kind: AuditKindSchema,
    createdAt: z.number(),
    params: AuditParamsSchema,
    estimatedCost: z.number(),
    actualCost: z.number(),
    results: z.array(AuditTaskSchema.omit({ taskId: true })),
  }),
});
export type AuditExport = z.infer<typeof AuditExportSchema>;

export function auditSummary(job: AuditJob): AuditSummary {
  const { tasks: _tasks, ...rest } = job;
  return rest;
}

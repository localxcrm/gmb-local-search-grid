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

/**
 * Geogrid routes between the side panel and the service worker, and the job
 * snapshots the service worker pushes on the `geogrid` port.
 */

export const MAX_KEYWORDS = 5;
export const MAX_SCAN_KEYWORD_LENGTH = 100;
export const DEFAULT_DEPTH = 20;
export const DEFAULT_ZOOM = 15;
export const DEFAULT_SPACING = { value: 0.5, unit: 'mi' } as const;
export const GEOGRID_PORT = 'geogrid';

export const ScanParamsSchema = z
  .strictObject({
    target: ScanPlaceSchema,
    keywords: z
      .array(z.string().trim().min(1).max(MAX_SCAN_KEYWORD_LENGTH))
      .min(1)
      .max(MAX_KEYWORDS),
    gridSize: GridSizeSchema,
    spacing: SpacingSchema,
    zoom: z.number().int().min(3).max(21),
    mode: GeogridModeSchema,
    languageCode: LanguageCodeSchema,
    device: DeviceSchema,
    depth: z.number().int().min(1).max(MAX_DEPTH),
  })
  .refine((p) => new Set(p.keywords.map((k) => k.toLowerCase())).size === p.keywords.length, {
    message: 'duplicate keyword',
    path: ['keywords'],
  });
export type ScanParams = z.infer<typeof ScanParamsSchema>;

export const JobPointStatusSchema = z.enum(['pending', 'posted', 'done', 'failed', 'cancelled']);
export type JobPointStatus = z.infer<typeof JobPointStatusSchema>;

export const JobPointSchema = z.object({
  /** Index of the keyword in `params.keywords`. */
  k: z
    .number()
    .int()
    .min(0)
    .max(MAX_KEYWORDS - 1),
  row: z.number().int().min(0).max(MAX_GRID_INDEX),
  col: z.number().int().min(0).max(MAX_GRID_INDEX),
  lat: z.number(),
  lng: z.number(),
  status: JobPointStatusSchema,
  rank: z.number().int().nullable(),
  top3: z.array(CompetitorSchema).max(3),
  cost: z.number().min(0),
  attempts: z.number().int().min(0),
  /** Economic mode: DataForSEO task id once posted. */
  taskId: z.string().optional(),
  /** Error code of the last failure. */
  error: z.string().optional(),
});
export type JobPoint = z.infer<typeof JobPointSchema>;

export const JobStatusSchema = z.enum(['running', 'waiting', 'done', 'failed', 'cancelled']);
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const GeogridJobSchema = z.object({
  id: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  status: JobStatusSchema,
  params: ScanParamsSchema,
  estimatedCost: z.number(),
  /** Sum of every `cost` DataForSEO reported for this job (USD). */
  actualCost: z.number(),
  points: z.array(JobPointSchema),
  /** Job-level error code (fatal provider error, timeout...). */
  error: z.string().optional(),
  /** Short, redacted provider status of that error (e.g. "40104: Please verify your account"). */
  errorDetail: z.string().max(300).optional(),
  /** History scans written when the job finished (one per keyword). */
  scanIds: z.array(z.string()),
  /** Economic mode: when the tasks were queued, and the last time a result arrived. */
  postedAt: z.number().optional(),
  lastProgressAt: z.number().optional(),
});
export type GeogridJob = z.infer<typeof GeogridJobSchema>;

export const GeogridEstimateRequestSchema = z.object({
  type: z.literal('geogrid/estimate'),
  params: ScanParamsSchema,
});
export const GeogridStartRequestSchema = z.object({
  type: z.literal('geogrid/start'),
  params: ScanParamsSchema,
  /** The estimate the user confirmed; refused when it no longer matches. */
  confirmedCost: z.number().min(0),
});
export const GeogridCancelRequestSchema = z.object({
  type: z.literal('geogrid/cancel'),
  jobId: z.string().min(1).max(64),
});
export const GeogridGetRequestSchema = z.object({
  type: z.literal('geogrid/get'),
  jobId: z.string().min(1).max(64),
});
export const GeogridListRequestSchema = z.object({ type: z.literal('geogrid/list') });

export const GeogridRequestSchema = z.discriminatedUnion('type', [
  GeogridEstimateRequestSchema,
  GeogridStartRequestSchema,
  GeogridCancelRequestSchema,
  GeogridGetRequestSchema,
  GeogridListRequestSchema,
]);
export type GeogridRequest = z.infer<typeof GeogridRequestSchema>;

export const GeogridEstimateSchema = z.object({
  points: z.number().int(),
  requests: z.number().int(),
  estimatedCost: z.number(),
});
export type GeogridEstimate = z.infer<typeof GeogridEstimateSchema>;

/** Pushed on the `geogrid` port whenever a job changes. */
export const GeogridPortMessageSchema = z.object({
  type: z.literal('geogrid/job'),
  job: GeogridJobSchema,
});

export function spacingMeters(spacing: { value: number; unit: 'mi' | 'km' }): number {
  return spacing.unit === 'mi' ? spacing.value * 1609.344 : spacing.value * 1000;
}

/** Progress counters of a job. */
export function jobProgress(job: Pick<GeogridJob, 'points'>) {
  let done = 0;
  let failed = 0;
  for (const p of job.points) {
    if (p.status === 'done') done++;
    else if (p.status === 'failed' || p.status === 'cancelled') failed++;
  }
  return { done, failed, total: job.points.length, finished: done + failed };
}

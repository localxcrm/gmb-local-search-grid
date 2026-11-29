import { GRID_SIZES, MAX_GRID_SIZE, isGridSize, type GridSize } from '@gbp/geo';
import { z } from 'zod';

/**
 * Saved geogrid scans (local history) and their JSON export format.
 *
 * A scan only holds what the user typed or confirmed in the scan form (target
 * name, ids and center, keyword, grid settings) and what DataForSEO returned
 * (ranks, top 3, cost). Nothing scraped from the Maps page is stored here, so
 * an export never contains Maps data.
 *
 * Strict objects: unknown fields are refused on import.
 */

export const HISTORY_FORMAT = 'gbp-maps-extension.history';
export const HISTORY_VERSION = 1;
export const MAX_IMPORT_SCANS = 2000;

export { GRID_SIZES };
/** 3×3 to 21×21, odd sizes only (see `@gbp/geo`). */
export const GridSizeSchema = z.custom<GridSize>((v) => isGridSize(v), {
  message: `Grid size must be one of ${GRID_SIZES.join(', ')}`,
});
/** Highest row or column index of the largest grid. */
export const MAX_GRID_INDEX = MAX_GRID_SIZE - 1;
export const SpacingUnitSchema = z.enum(['mi', 'km']);
export const GeogridModeSchema = z.enum(['live', 'standard']);
export const DeviceSchema = z.enum(['desktop', 'mobile']);
export const LanguageCodeSchema = z.string().regex(/^[a-z]{2,3}(-[a-z0-9]{2,4})?$/i);

export const MAX_DEPTH = 100;
export const MIN_SPACING = 0.05;
export const MAX_SPACING = 25;

const id = z.string().trim().min(1).max(200);
const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);

/** The business being scanned (as confirmed in the scan form). */
export const ScanPlaceSchema = z.strictObject({
  name: z.string().trim().min(1).max(300),
  placeId: id.optional(),
  cid: z
    .string()
    .regex(/^\d{1,30}$/)
    .optional(),
  featureId: z
    .string()
    .regex(/^0x[0-9a-f]{1,16}:0x[0-9a-f]{1,16}$/i)
    .optional(),
  lat,
  lng,
});
export type ScanPlace = z.infer<typeof ScanPlaceSchema>;

export const SpacingSchema = z.strictObject({
  value: z.number().min(MIN_SPACING).max(MAX_SPACING),
  unit: SpacingUnitSchema,
});
export type Spacing = z.infer<typeof SpacingSchema>;

/** One of the first three results at a point. `self` marks the scanned business. */
export const CompetitorSchema = z.strictObject({
  id,
  name: z.string().max(300),
  rank: z.number().int().min(1).max(700),
  self: z.boolean().optional(),
});
export type Competitor = z.infer<typeof CompetitorSchema>;

export const ScanPointSchema = z.strictObject({
  row: z.number().int().min(0).max(MAX_GRID_INDEX),
  col: z.number().int().min(0).max(MAX_GRID_INDEX),
  lat,
  lng,
  /** `failed`: DataForSEO gave no result for this point (shown grey, left out of the metrics). */
  status: z.enum(['done', 'failed']),
  /** Rank of the business, null when not found within the depth. */
  rank: z.number().int().min(1).max(700).nullable(),
  top3: z.array(CompetitorSchema).max(3),
  /** USD reported by DataForSEO for this point. */
  cost: z.number().min(0),
});
export type ScanPoint = z.infer<typeof ScanPointSchema>;

export const ScanMetricsSchema = z.strictObject({
  arp: z.number().nullable(),
  atrp: z.number().nullable(),
  solv: z.number().nullable(),
  found: z.number().int().min(0),
  top3: z.number().int().min(0),
  total: z.number().int().min(0),
  depth: z.number().int().min(1),
});
export type ScanMetrics = z.infer<typeof ScanMetricsSchema>;

export const ScanRecordSchema = z
  .strictObject({
    id: z.string().min(1).max(64),
    /** Scans started together (several keywords) share a run id. */
    runId: z.string().min(1).max(64),
    createdAt: z.number().int().nonnegative(),
    place: ScanPlaceSchema,
    keyword: z.string().trim().min(1).max(200),
    gridSize: GridSizeSchema,
    spacing: SpacingSchema,
    zoom: z.number().int().min(3).max(21),
    mode: GeogridModeSchema,
    languageCode: LanguageCodeSchema,
    device: DeviceSchema,
    depth: z.number().int().min(1).max(MAX_DEPTH),
    estimatedCost: z.number().min(0),
    actualCost: z.number().min(0),
    metrics: ScanMetricsSchema,
    points: z.array(ScanPointSchema),
  })
  .refine((s) => s.points.length === s.gridSize * s.gridSize, {
    message: 'points must cover the whole grid',
    path: ['points'],
  })
  .refine(
    (s) =>
      s.points.every((p) => p.row < s.gridSize && p.col < s.gridSize) &&
      new Set(s.points.map((p) => p.row * s.gridSize + p.col)).size === s.points.length,
    { message: 'each grid cell appears exactly once', path: ['points'] },
  );
export type ScanRecord = z.infer<typeof ScanRecordSchema>;

/** Light row for lists (no points). */
export type ScanSummary = Omit<ScanRecord, 'points'>;

export function summarize(scan: ScanRecord): ScanSummary {
  const { points: _points, ...rest } = scan;
  return rest;
}

export const HistoryExportSchema = z.strictObject({
  format: z.literal(HISTORY_FORMAT),
  version: z.literal(HISTORY_VERSION),
  exportedAt: z.number().int().nonnegative(),
  scans: z.array(ScanRecordSchema).max(MAX_IMPORT_SCANS),
});
export type HistoryExport = z.infer<typeof HistoryExportSchema>;

/** Same business: by CID, then place id, then feature id, then name and rounded center. */
export function placeKey(place: ScanPlace): string {
  if (place.cid) return `cid:${place.cid}`;
  if (place.placeId) return `pid:${place.placeId}`;
  if (place.featureId) return `fid:${place.featureId.toLowerCase()}`;
  return `name:${place.name.toLowerCase()}@${place.lat.toFixed(3)},${place.lng.toFixed(3)}`;
}

export function keywordKey(keyword: string): string {
  return keyword.trim().replace(/\s+/g, ' ').toLowerCase();
}

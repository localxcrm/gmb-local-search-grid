import { z } from 'zod';
import { ScanPlaceSchema } from '../history/schema';

/**
 * Teleport: navigates the tab the panel is open on to a normal Maps search
 * centered on a chosen point, and reads the position of the business among
 * the results Maps itself loaded. Nothing is scrolled or clicked; the result
 * is shown, never stored.
 */

export const TELEPORT_DEFAULT_ZOOM = 15;
export const TELEPORT_SESSION_KEY = 'teleport:session';
export const TeleportStartSchema = z.object({
  type: z.literal('teleport/start'),
  keyword: z.string().trim().min(1).max(100),
  lat: z.number().min(-85).max(85),
  lng: z.number().min(-180).max(180),
  zoom: z.number().int().min(3).max(21),
  target: ScanPlaceSchema,
  /** The tab the panel is open on; the search navigates it instead of opening a new one. */
  tabId: z.number().int(),
});
export const TeleportStatusRequestSchema = z.object({ type: z.literal('teleport/status') });

export const TeleportRequestSchema = z.discriminatedUnion('type', [
  TeleportStartSchema,
  TeleportStatusRequestSchema,
]);
export type TeleportRequest = z.infer<typeof TeleportRequestSchema>;

export const TeleportResultSchema = z.object({
  /** 1-based position among the loaded results; null when absent. */
  rank: z.number().int().min(1).nullable(),
  /** How many results Maps had loaded when we read them. */
  loaded: z.number().int().min(0),
  matchedBy: z.enum(['cid', 'place_id', 'feature_id', 'name_distance']).nullable(),
  at: z.number(),
});
export type TeleportResult = z.infer<typeof TeleportResultSchema>;

export const TeleportSessionSchema = z.object({
  id: z.string(),
  tabId: z.number().int(),
  keyword: z.string(),
  lat: z.number(),
  lng: z.number(),
  zoom: z.number().int(),
  url: z.string(),
  target: ScanPlaceSchema,
  startedAt: z.number(),
  result: TeleportResultSchema.optional(),
});
export type TeleportSession = z.infer<typeof TeleportSessionSchema>;

export const TeleportStatusSchema = z.object({
  session: TeleportSessionSchema.nullable(),
});
export type TeleportStatus = z.infer<typeof TeleportStatusSchema>;

/** `https://www.google.com/maps/search/<keyword>/@lat,lng,<zoom>z` */
export function buildTeleportUrl(keyword: string, lat: number, lng: number, zoom: number): string {
  const term = encodeURIComponent(keyword.trim().replace(/\s+/g, ' ')).replace(/%20/g, '+');
  return `https://www.google.com/maps/search/${term}/@${lat.toFixed(7)},${lng.toFixed(7)},${Math.round(zoom)}z`;
}

/** How far (degrees) the center of a reported search may sit from the requested point (~550 m). */
export const TELEPORT_URL_MATCH_DEG = 0.005;

const normalizeTerm = (term: string) => term.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Whether a Maps page reported by the tab is the search a teleport asked for:
 * same term and, when the URL carries a center, one near the requested point.
 * The tab is the user's own, so other searches in it must not count.
 */
export function isTeleportSearch(url: string, keyword: string, lat: number, lng: number): boolean {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return false;
  }
  const m = /^\/maps\/search\/([^/]+)(?:\/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?))?/.exec(path);
  if (!m) return false;
  let term: string;
  try {
    term = decodeURIComponent((m[1] as string).replace(/\+/g, ' '));
  } catch {
    return false;
  }
  if (normalizeTerm(term) !== normalizeTerm(keyword)) return false;
  if (m[2] === undefined || m[3] === undefined) return true;
  return (
    Math.abs(Number(m[2]) - lat) <= TELEPORT_URL_MATCH_DEG &&
    Math.abs(Number(m[3]) - lng) <= TELEPORT_URL_MATCH_DEG
  );
}

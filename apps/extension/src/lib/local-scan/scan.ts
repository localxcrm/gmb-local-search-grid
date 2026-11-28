import { haversineMeters, isValidLatLng, type LatLng } from '@gbp/geo';
import type { PlaceDetails } from '@gbp/shared';
import { foldText } from '../reviews/terms';
import { formatDecimal } from '../i18n/format';

/**
 * Local Scan: compares the search results the page already loaded. Pure
 * functions; the side panel feeds them the tab's listed places, its URL and
 * the target profile. Nothing here is exported or stored.
 */

export const GAP_THRESHOLD = 0.3;

export interface LocalScanRow {
  /** 1-based position in the loaded list. */
  position: number;
  key: string;
  place: PlaceDetails;
  secondary: string[];
  distanceMeters: number | null;
  /** undefined: the result did not say (a sponsored entry carries no website field). */
  hasWebsite: boolean | undefined;
  isTarget: boolean;
}

export interface CategoryGap {
  category: string;
  /** Competitors that have it. */
  count: number;
  /** count / competitors, 0–1. */
  share: number;
}

export interface LocalScan {
  center: LatLng | null;
  centerSource: 'url' | 'results' | null;
  rows: LocalScanRow[];
  /** Position of the target in the loaded list, null when it is not there. */
  targetPosition: number | null;
  /** Number of competitors the gaps are computed over. */
  competitors: number;
  gaps: CategoryGap[];
}

/** Stable identity of a listed place: CID, then Place ID, then feature id, then name. */
export function placeKeyOf(p: Pick<PlaceDetails, 'cid' | 'placeId' | 'featureId' | 'name'>) {
  if (p.cid) return `cid:${p.cid}`;
  if (p.placeId) return `pid:${p.placeId}`;
  if (p.featureId) return `fid:${p.featureId.toLowerCase()}`;
  return `name:${foldText(p.name).replace(/\s+/g, ' ').trim()}`;
}

/**
 * How two records name the same business: `id` when the first kind of id
 * both carry is equal, `name` when they share no kind of id and the names
 * match, null otherwise. Place IDs are case-sensitive; feature ids (hex) are not.
 */
export function placeMatch(a: PlaceDetails, b: PlaceDetails): 'id' | 'name' | null {
  for (const k of ['cid', 'placeId', 'featureId'] as const) {
    const x = a[k];
    const y = b[k];
    if (!x || !y) continue;
    const same = k === 'placeId' ? x === y : x.toLowerCase() === y.toLowerCase();
    return same ? 'id' : null;
  }
  return foldText(a.name).trim() === foldText(b.name).trim() ? 'name' : null;
}

/** Same business when any id matches, or (without ids in common) the names match. */
export function samePlace(a: PlaceDetails, b: PlaceDetails): boolean {
  return placeMatch(a, b) !== null;
}

/**
 * `@lat,lng` of a Maps URL (the map center the user is looking at): the path
 * segment that starts with `@`. Read from the pathname as it is, so an `@` in
 * a business name (percent-decoded or not) is never taken for the center.
 */
export function centerFromUrl(rawUrl: string | undefined): LatLng | null {
  if (!rawUrl) return null;
  let path: string;
  try {
    path = new URL(rawUrl).pathname;
  } catch {
    return null;
  }
  const m = /\/@(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)(?=[,/]|$)/.exec(path);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return isValidLatLng(lat, lng) ? { lat, lng } : null;
}

const RAD = Math.PI / 180;

/**
 * Mean of the results' coordinates, null when none has coordinates.
 * Longitudes are averaged as unit vectors, so results on both sides of the
 * ±180° meridian give a center between them and not on the other side of
 * the globe.
 */
export function meanCenter(places: readonly PlaceDetails[]): LatLng | null {
  const pts = places.filter((p) => p.lat !== undefined && p.lng !== undefined);
  if (pts.length === 0) return null;
  const lat = pts.reduce((s, p) => s + (p.lat as number), 0) / pts.length;
  const x = pts.reduce((s, p) => s + Math.cos((p.lng as number) * RAD), 0);
  const y = pts.reduce((s, p) => s + Math.sin((p.lng as number) * RAD), 0);
  // Opposite longitudes cancel out: no direction to speak of, keep the plain mean.
  if (Math.hypot(x, y) < 1e-9) {
    return { lat, lng: pts.reduce((s, p) => s + (p.lng as number), 0) / pts.length };
  }
  // Rounded to 1e-9° so 0° and 4° give 2 and not 2.0000000000000004.
  return { lat, lng: Math.round((Math.atan2(y, x) / RAD) * 1e9) / 1e9 };
}

/**
 * Categories at least `threshold` of the competitors have and the target
 * lacks (accent/case-insensitive), most common first.
 */
export function categoryGaps(
  targetCategories: readonly string[],
  competitors: ReadonlyArray<{ categories: readonly string[] }>,
  threshold = GAP_THRESHOLD,
): CategoryGap[] {
  if (competitors.length === 0) return [];
  const own = new Set(targetCategories.map((c) => foldText(c).trim()));
  const counts = new Map<string, { category: string; count: number }>();
  for (const c of competitors) {
    for (const key of new Set(c.categories.map((x) => foldText(x).trim()))) {
      if (!key || own.has(key)) continue;
      const label = c.categories.find((x) => foldText(x).trim() === key) as string;
      const entry = counts.get(key) ?? { category: label, count: 0 };
      entry.count++;
      counts.set(key, entry);
    }
  }
  return [...counts.values()]
    .map((e) => ({ ...e, share: e.count / competitors.length }))
    .filter((e) => e.share >= threshold - 1e-9)
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));
}

export interface LocalScanInput {
  places: readonly PlaceDetails[];
  /** URL of the tab (for the `@lat,lng` center). */
  url?: string;
  /** Profile to highlight: picked in the list or open in the tab. */
  target?: PlaceDetails | null;
}

export function buildLocalScan({ places, url, target }: LocalScanInput): LocalScan {
  const fromUrl = centerFromUrl(url);
  const center = fromUrl ?? meanCenter(places);
  const centerSource = fromUrl ? 'url' : center ? 'results' : null;
  const matches = places.map((place) => (target ? placeMatch(place, target) : null));
  // Without an id in common the name is all there is, and several results may
  // share it (chains): only the first of them is taken for the target.
  const byName = matches.includes('id') ? -1 : matches.indexOf('name');
  const rows: LocalScanRow[] = places.map((place, i) => ({
    position: i + 1,
    key: placeKeyOf(place),
    place,
    secondary: place.categories.filter((c) => c !== place.primaryCategory),
    distanceMeters:
      center && place.lat !== undefined && place.lng !== undefined
        ? haversineMeters(center, { lat: place.lat, lng: place.lng })
        : null,
    hasWebsite: place.website ? true : place.partial ? undefined : false,
    isTarget: matches[i] === 'id' || i === byName,
  }));
  const targetRow = rows.find((r) => r.isTarget);
  const competitors = rows.filter((r) => !r.isTarget).map((r) => r.place);
  const targetCategories = targetRow?.place.categories ?? target?.categories ?? [];
  return {
    center,
    centerSource,
    rows,
    targetPosition: targetRow?.position ?? null,
    competitors: competitors.length,
    gaps: target ? categoryGaps(targetCategories, competitors) : [],
  };
}

export function formatDistance(meters: number | null, unit: 'km' | 'mi'): string {
  if (meters === null) return '—';
  const value = unit === 'km' ? meters / 1000 : meters / 1609.344;
  return `${value < 10 ? formatDecimal(value, 1) : Math.round(value)} ${unit}`;
}

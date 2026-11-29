import { rankColorBucket } from '@gbp/geo';
import type { Competitor } from '@/lib/history/schema';
import baseStyle from './basemap-style.json';

/**
 * What the map needs, shared by the MapLibre view and the SVG fallback:
 * pin colors and labels, and the style of our own PMTiles base map. Where the
 * base map comes from is decided in `provider.ts`.
 */

export interface MapPin {
  key: string;
  lat: number;
  lng: number;
  /** pending: not answered yet; failed: no result from DataForSEO. */
  status: 'pending' | 'posted' | 'done' | 'failed' | 'cancelled';
  rank: number | null;
  top3: readonly Competitor[];
  /** Comparison mode: ↑ / ↓ next to the rank. */
  change?: 'up' | 'down' | 'same' | 'na';
}

export type PinTone = 'green' | 'yellow' | 'orange' | 'red' | 'grey' | 'pending';

/**
 * The heat bands as resolved colours, for the places that cannot read a CSS token (the
 * picture of a PDF report). They mirror `--color-heat-*` and `--color-on-heat-*` in
 * `tokens.css` and are the same in the light and dark themes; on screen, use the tokens.
 */
export const PIN_COLORS: Record<PinTone, { fill: string; text: string }> = {
  green: { fill: '#15803d', text: '#ffffff' },
  yellow: { fill: '#facc15', text: '#3a2a00' },
  orange: { fill: '#f97316', text: '#3b1202' },
  red: { fill: '#dc2626', text: '#ffffff' },
  grey: { fill: '#b9c3bf', text: '#161d1b' },
  pending: { fill: '#b9c3bf', text: '#161d1b' },
};

/** Green 1–3, yellow 4–10, orange 11–20, red above 20 or not found; grey when it failed. */
export function pinTone(pin: Pick<MapPin, 'status' | 'rank'>): PinTone {
  if (pin.status === 'failed' || pin.status === 'cancelled') return 'grey';
  if (pin.status !== 'done') return 'pending';
  switch (rankColorBucket(pin.rank)) {
    case 'top3':
      return 'green';
    case 'top10':
      return 'yellow';
    case 'top20':
      return 'orange';
    default:
      return 'red';
  }
}

/** The three states the kit's rank pin draws: an answer, no answer, not answered yet. */
export function pinStatus(pin: Pick<MapPin, 'status'>): 'done' | 'failed' | 'pending' {
  if (pin.status === 'failed' || pin.status === 'cancelled') return 'failed';
  return pin.status === 'done' ? 'done' : 'pending';
}

/** Text inside the pin: the rank, "20+" when not found, "×" failed, "…" pending. */
export function pinLabel(pin: Pick<MapPin, 'status' | 'rank'>, depth: number): string {
  if (pin.status === 'failed' || pin.status === 'cancelled') return '×';
  if (pin.status !== 'done') return '…';
  return pin.rank === null ? `${depth}+` : String(pin.rank);
}

/** Pins of the panel map: 28px when there is room, never under 12px. */
export const PIN_MAX_SIZE = 28;
export const PIN_MIN_SIZE = 12;
/**
 * Below this side the rank number would be under the 11px the design allows: the pin is
 * drawn as its band shape and colour only, and the number is read on the point's card or
 * after zooming in.
 */
export const PIN_LABEL_MIN_SIZE = 20;

/** Points per side of a square grid of `count` pins (49 → 7). */
export function gridSide(count: number): number {
  return Math.max(1, Math.round(Math.sqrt(count)));
}

/**
 * Side of a pin when neighbouring points are `spacingPx` apart on screen: a small gap is
 * kept between pins, within `min` and `max`.
 */
export function pinSizeFor(spacingPx: number, max = PIN_MAX_SIZE, min = PIN_MIN_SIZE): number {
  if (!Number.isFinite(spacingPx) || spacingPx <= 0) return max;
  return Math.max(min, Math.min(max, Math.floor(spacingPx - 3)));
}

export function changeArrow(change: MapPin['change']): string {
  return change === 'up' ? '↑' : change === 'down' ? '↓' : '';
}

/**
 * The minimal style for our own PMTiles file (builds with `WXT_TILES_FILE`).
 * No glyphs or sprites: nothing remote but the tiles.
 */
export function buildMapStyle(tilesUrl: string) {
  const style = structuredClone(baseStyle) as typeof baseStyle;
  style.sources.basemap.url = `pmtiles://${tilesUrl}`;
  return style;
}

export interface Bounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

/** Bounds of the pins (and the extra points), padded by `pad` of their span. */
export function boundsOf(points: ReadonlyArray<{ lat: number; lng: number }>, pad = 0.15): Bounds {
  if (points.length === 0) return { minLat: -1, maxLat: 1, minLng: -1, maxLng: 1 };
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of points) {
    minLat = Math.min(minLat, p.lat);
    maxLat = Math.max(maxLat, p.lat);
    minLng = Math.min(minLng, p.lng);
    maxLng = Math.max(maxLng, p.lng);
  }
  const dLat = Math.max(maxLat - minLat, 0.005) * pad;
  const dLng = Math.max(maxLng - minLng, 0.005) * pad;
  return {
    minLat: minLat - dLat,
    maxLat: maxLat + dLat,
    minLng: minLng - dLng,
    maxLng: maxLng + dLng,
  };
}

/** Kilometres of one degree of latitude. */
const KM_PER_DEGREE = 111.32;

/**
 * Two corners of the square reaching `km` from `center` in every direction
 * (the `area` of a map). Longitudes are widened by the latitude so the square
 * is square on the ground; near the poles the widening is capped.
 */
export function areaAround(
  center: { lat: number; lng: number },
  km: number,
): [{ lat: number; lng: number }, { lat: number; lng: number }] {
  const dLat = km / KM_PER_DEGREE;
  const dLng = dLat / Math.max(0.2, Math.cos((center.lat * Math.PI) / 180));
  return [
    { lat: center.lat - dLat, lng: center.lng - dLng },
    { lat: center.lat + dLat, lng: center.lng + dLng },
  ];
}

/** Round-number steps for the fallback's lat/lng grid lines. */
export function graticuleStep(span: number): number {
  const steps = [0.0005, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10];
  return steps.find((s) => span / s <= 8) ?? 10;
}

export function hasWebGl(doc: Document = document): boolean {
  try {
    const canvas = doc.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

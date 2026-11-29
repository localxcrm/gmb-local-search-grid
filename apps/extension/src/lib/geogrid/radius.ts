import { MAX_GRID_SIZE } from '@gbp/geo';
import { z } from 'zod';
import { MAX_SPACING, MIN_SPACING, SpacingUnitSchema, type Spacing } from '../history/schema';
import type { StorageAreaLike } from '../platform';

/**
 * Coverage radius of a geogrid: the distance from the business (the center
 * point) to the edge of the grid, straight north/south/east/west. A grid of
 * `n × n` points has `n − 1` gaps across its width, so
 *
 *   spacing = 2 · radius / (n − 1)        radius = spacing · (n − 1) / 2
 *
 * The scan itself is still described by its spacing (that is what a saved
 * scan stores); the radius is the way the form asks for it.
 */

export type DistanceUnit = Spacing['unit'];

/** Quick choices of the form, in the unit picked (miles by default). */
export const RADIUS_PRESETS = [1, 2, 3, 5, 10, 15, 20] as const;
/** 5×5 at 0.5 mi between points, the scan the form has always started with. */
export const DEFAULT_RADIUS = Object.freeze({ value: 1, unit: 'mi' as DistanceUnit });

const METERS: Readonly<Record<DistanceUnit, number>> = { mi: 1609.344, km: 1000 };

export function toMeters(value: number, unit: DistanceUnit): number {
  return value * METERS[unit];
}

/** Distance between two neighbouring points for a radius. */
export function spacingFromRadius(radius: number, gridSize: number): number {
  return (2 * radius) / (gridSize - 1);
}

/** Center-to-edge distance of a grid with this spacing. */
export function radiusFromSpacing(spacing: number, gridSize: number): number {
  return (spacing * (gridSize - 1)) / 2;
}

/**
 * Radii a grid size accepts, from the spacing limits of a scan (0.05 to 25 of
 * the unit): 25 for 3×3, 100 for 9×9, 250 for 21×21. Every size therefore
 * takes the largest preset (20).
 */
export function radiusLimits(gridSize: number): { min: number; max: number } {
  return {
    min: radiusFromSpacing(MIN_SPACING, gridSize),
    max: radiusFromSpacing(MAX_SPACING, gridSize),
  };
}

export function isRadiusAllowed(radius: number, gridSize: number): boolean {
  if (!Number.isFinite(radius)) return false;
  const { min, max } = radiusLimits(gridSize);
  // The form keeps four decimals; allow for that rounding at the limits.
  return radius >= min - 1e-4 && radius <= max + 1e-4;
}

/** Number kept in a form field: at most four decimals, no trailing zeros. */
export function fieldNumber(value: number): string {
  if (!Number.isFinite(value)) return '';
  return String(Math.round(value * 1e4) / 1e4);
}

/** Number shown in a sentence: at most two decimals, no trailing zeros ("1.67", "10", "0.5"). */
export function shortNumber(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return String(Math.round(value * 100) / 100);
}

/**
 * Zoom sent to DataForSEO with each point (`lat,lng,<zoom>z`). It sets how
 * wide an area the search of one point looks at, so it should follow the
 * distance between points: a street-level zoom on points 5 miles apart only
 * samples a few blocks around each point, and a wide zoom on points 300 m
 * apart makes every point return the same list.
 *
 * Rule (each zoom level shows twice the width of the next one; 15z is the
 * default of a neighbourhood scan):
 *
 *   spacing under 1 mi (1.6 km)  → 15z
 *   1 mi and over                → 14z
 *   2 mi (3.2 km) and over       → 13z
 *   5 mi (8 km) and over         → 12z
 *   10 mi (16 km) and over       → 11z
 *
 * It is a suggestion only: the form lets the user type another zoom.
 */
export const ZOOM_RULE: ReadonlyArray<{ minMiles: number; zoom: number }> = Object.freeze([
  { minMiles: 10, zoom: 11 },
  { minMiles: 5, zoom: 12 },
  { minMiles: 2, zoom: 13 },
  { minMiles: 1, zoom: 14 },
  { minMiles: 0, zoom: 15 },
]);

export function suggestZoom(spacing: number, unit: DistanceUnit): number {
  // Compared in miles with a hair of tolerance so "2 mi" typed as 3.2187 km still reads as 2 mi.
  const miles = toMeters(spacing, unit) / METERS.mi + 1e-6;
  if (!Number.isFinite(miles) || miles <= 0) return 15;
  return (ZOOM_RULE.find((r) => miles >= r.minMiles) ?? { zoom: 15 }).zoom;
}

export interface CoverageSummary {
  gridSize: number;
  points: number;
  /** Distance between neighbouring points, as shown ("1.67"). */
  spacing: string;
  /** Width (and height) of the square the grid covers, as shown ("10"). */
  side: string;
  unit: DistanceUnit;
}

/** The numbers of "7×7 grid · points every 1.67 mi · covers 10 × 10 mi". */
export function coverageSummary(
  gridSize: number,
  radius: number,
  unit: DistanceUnit,
): CoverageSummary | null {
  if (!Number.isFinite(radius) || radius <= 0 || gridSize < 2) return null;
  return {
    gridSize,
    points: gridSize * gridSize,
    spacing: shortNumber(spacingFromRadius(radius, gridSize)),
    side: shortNumber(radius * 2),
    unit,
  };
}

/** Radius of a saved scan, as shown ("10 mi"). */
export function scanRadiusText(spacing: Spacing, gridSize: number): string {
  return `${shortNumber(radiusFromSpacing(spacing.value, gridSize))} ${spacing.unit}`;
}

// ---------- preferred radius, remembered on this device ----------

/** `chrome.storage.local` key of the radius of the last scan started. */
export const GEOGRID_PREFS_KEY = 'geogrid:prefs';

export const GeogridPrefsSchema = z.strictObject({
  radius: z.number().positive().max(radiusLimits(MAX_GRID_SIZE).max),
  unit: SpacingUnitSchema,
});
export type GeogridPrefs = z.infer<typeof GeogridPrefsSchema>;

/** The saved radius, or null when nothing valid is stored. Never throws. */
export async function loadGeogridPrefs(area: StorageAreaLike): Promise<GeogridPrefs | null> {
  try {
    const parsed = GeogridPrefsSchema.safeParse(
      (await area.get(GEOGRID_PREFS_KEY))[GEOGRID_PREFS_KEY],
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Remembers the radius for the next scan. Invalid values are ignored; never throws. */
export async function saveGeogridPrefs(area: StorageAreaLike, prefs: GeogridPrefs): Promise<void> {
  const parsed = GeogridPrefsSchema.safeParse(prefs);
  if (!parsed.success) return;
  try {
    await area.set({ [GEOGRID_PREFS_KEY]: parsed.data });
  } catch {
    // A preference: losing it only means the form starts from its default.
  }
}

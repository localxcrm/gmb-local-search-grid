import { assertValidLatLng, offsetMeters, type LatLng } from './distance.js';

/** Odd sizes only, so the business sits on the middle point. 21×21 is 441 points. */
export const GRID_SIZES = [3, 5, 7, 9, 11, 13, 15, 17, 19, 21] as const;
export type GridSize = (typeof GRID_SIZES)[number];
export const MAX_GRID_SIZE = 21;

/**
 * Grids are limited to the Web Mercator latitude range that map tiles can render. Near the poles
 * a square grid in meters stops making sense anyway.
 */
export const MAX_GRID_LATITUDE = 85;

export interface GridOptions {
  center: LatLng;
  size: GridSize;
  /** Distance between adjacent points (both rows and columns), in meters. */
  spacingMeters: number;
}

export interface GridPoint extends LatLng {
  /** 0-based row, 0 = northernmost. */
  row: number;
  /** 0-based column, 0 = westernmost. */
  col: number;
}

export function isGridSize(value: unknown): value is GridSize {
  return (GRID_SIZES as readonly unknown[]).includes(value);
}

/**
 * Builds a `size` x `size` grid centered on `center`, in row-major order (north to south, west to
 * east). The middle point (row = col = (size - 1) / 2) is exactly `center`.
 *
 * Each row is placed by moving north/south from the center, then each column by moving east/west
 * using that row's own latitude, so horizontal spacing stays accurate on every row.
 */
export function generateGrid(options: GridOptions): GridPoint[] {
  const { center, size, spacingMeters } = options;
  if (!isGridSize(size)) {
    throw new RangeError(`Grid size must be one of ${GRID_SIZES.join(', ')} (got ${String(size)})`);
  }
  if (typeof spacingMeters !== 'number' || !Number.isFinite(spacingMeters) || spacingMeters <= 0) {
    throw new RangeError(
      `spacingMeters must be a finite number > 0 (got ${String(spacingMeters)})`,
    );
  }
  assertValidLatLng(center.lat, center.lng, 'grid center');

  const half = (size - 1) / 2;
  const points: GridPoint[] = [];
  for (let row = 0; row < size; row++) {
    const rowAnchor = offsetMeters(center, (half - row) * spacingMeters, 0);
    if (Math.abs(rowAnchor.lat) > MAX_GRID_LATITUDE) {
      throw new RangeError(
        `Grid extends beyond ±${MAX_GRID_LATITUDE}° latitude; use a smaller spacing or size`,
      );
    }
    for (let col = 0; col < size; col++) {
      const point =
        row === half && col === half
          ? { lat: center.lat, lng: center.lng }
          : offsetMeters(rowAnchor, 0, (col - half) * spacingMeters);
      points.push({ row, col, lat: point.lat, lng: point.lng });
    }
  }
  return points;
}

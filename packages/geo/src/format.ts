import { assertValidLatLng } from './distance.js';

export const MIN_MAPS_ZOOM = 3;
export const MAX_MAPS_ZOOM = 21;

function fixed7(value: number): string {
  const text = value.toFixed(7);
  // Avoid "-0.0000000" for tiny negative values.
  return /^-0\.0+$/.test(text) ? text.slice(1) : text;
}

/**
 * Formats a coordinate as Maps' `location_coordinate` string: "lat,lng,zoomz" with 7 decimals,
 * e.g. "41.7637110,-72.6850930,15z". Zoom must be an integer between 3 and 21.
 */
export function formatLocationCoordinate(lat: number, lng: number, zoom: number): string {
  assertValidLatLng(lat, lng);
  if (!Number.isInteger(zoom) || zoom < MIN_MAPS_ZOOM || zoom > MAX_MAPS_ZOOM) {
    throw new RangeError(
      `zoom must be an integer between ${MIN_MAPS_ZOOM} and ${MAX_MAPS_ZOOM} (got ${zoom})`,
    );
  }
  return `${fixed7(lat)},${fixed7(lng)},${zoom}z`;
}

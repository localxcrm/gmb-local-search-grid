/** A WGS84 coordinate in decimal degrees. */
export interface LatLng {
  lat: number;
  lng: number;
}

/** Mean Earth radius (IUGG) in meters, used for every spherical calculation here. */
export const EARTH_RADIUS_METERS = 6_371_008.8;

/** Meters in one international mile. */
export const METERS_PER_MILE = 1609.344;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;
const toDegrees = (radians: number): number => (radians * 180) / Math.PI;

export function milesToMeters(miles: number): number {
  return miles * METERS_PER_MILE;
}

export function metersToMiles(meters: number): number {
  return meters / METERS_PER_MILE;
}

/** True when `lat` is in [-90, 90] and `lng` in [-180, 180], both finite. */
export function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/** Throws a RangeError when the coordinate is not a valid lat/lng pair. */
export function assertValidLatLng(lat: number, lng: number, label = 'coordinate'): void {
  if (!isValidLatLng(lat, lng)) {
    throw new RangeError(
      `Invalid ${label}: lat must be in [-90, 90] and lng in [-180, 180] (got ${lat}, ${lng})`,
    );
  }
}

/** Wraps a longitude into [-180, 180). */
export function normalizeLng(lng: number): number {
  // Leave in-range values untouched so the modulo math adds no floating point noise.
  if (lng >= -180 && lng < 180) return lng;
  const wrapped = (((lng + 180) % 360) + 360) % 360;
  return wrapped - 180;
}

/** Great-circle distance between two coordinates, in meters (haversine formula). */
export function haversineMeters(a: LatLng, b: LatLng): number {
  assertValidLatLng(a.lat, a.lng, 'point a');
  assertValidLatLng(b.lat, b.lng, 'point b');
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Moves a point `dNorth` meters north and `dEast` meters east (negative values go south/west),
 * converting meters to degrees with the local latitude scale. Accurate for the short offsets used
 * by geogrids (well under 1% error for tens of kilometers away from the poles).
 *
 * The longitude is wrapped into [-180, 180). Throws a RangeError if the resulting latitude would
 * leave [-90, 90] or the start point is at a pole (east offsets are undefined there).
 */
export function offsetMeters(point: LatLng, dNorth: number, dEast: number): LatLng {
  assertValidLatLng(point.lat, point.lng, 'point');
  if (!Number.isFinite(dNorth) || !Number.isFinite(dEast)) {
    throw new RangeError('Offsets must be finite numbers');
  }
  const lat = point.lat + toDegrees(dNorth / EARTH_RADIUS_METERS);
  if (lat < -90 || lat > 90) {
    throw new RangeError(`Offset moves latitude out of range (${lat})`);
  }
  const cosLat = Math.cos(toRadians(point.lat));
  if (dEast !== 0 && cosLat < 1e-12) {
    throw new RangeError('Cannot offset east/west from a pole');
  }
  const lng =
    dEast === 0 ? point.lng : point.lng + toDegrees(dEast / (EARTH_RADIUS_METERS * cosLat));
  return { lat, lng: normalizeLng(lng) };
}

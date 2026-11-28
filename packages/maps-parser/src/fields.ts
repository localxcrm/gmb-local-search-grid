import type { PlaceDetails } from '@gbp/shared';
import { cidFromFeatureId } from './derive.js';
import { isFeatureId, isKgId, isPlaceId } from './ids.js';

/** Every PlaceDetails field, in display order. */
export const PLACE_FIELDS = [
  'name',
  'primaryCategory',
  'categories',
  'placeId',
  'cid',
  'featureId',
  'kgId',
  'lat',
  'lng',
  'address',
  'phone',
  'website',
  'rating',
  'reviewCount',
  'claimed',
] as const satisfies ReadonlyArray<keyof PlaceDetails>;

export type PlaceField = (typeof PLACE_FIELDS)[number];
export type PartialPlace = Partial<PlaceDetails>;

function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function finiteIn(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : undefined;
}

function categories(value: unknown): string[] | undefined {
  const single = text(value);
  if (single) return [single];
  if (!Array.isArray(value)) return undefined;
  const list = value.map(text).filter((v): v is string => v !== undefined);
  return list.length > 0 ? [...new Set(list)] : undefined;
}

function reviewCount(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  }
  if (typeof value === 'string' && /^\d{1,15}$/.test(value.trim())) return Number(value.trim());
  return undefined;
}

function cid(value: unknown): string | undefined {
  if (typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value.trim())) return value.trim();
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  return undefined;
}

function claimed(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (value === 1) return true;
  if (value === 0) return false;
  return undefined;
}

/** Converts a raw payload value into a valid value for `field`, or `undefined`. */
export function sanitizeField(field: PlaceField, value: unknown): PartialPlace[PlaceField] {
  switch (field) {
    case 'name':
    case 'primaryCategory':
    case 'address':
    case 'phone':
    case 'website':
      return text(value);
    case 'categories':
      return categories(value);
    case 'placeId':
      return isPlaceId(value) ? value : undefined;
    case 'featureId':
      return isFeatureId(value) ? value : undefined;
    case 'kgId':
      return isKgId(value) ? value : undefined;
    case 'cid':
      return cid(value);
    case 'lat':
      return finiteIn(value, -90, 90);
    case 'lng':
      return finiteIn(value, -180, 180);
    case 'rating':
      return finiteIn(value, 0, 5);
    case 'reviewCount':
      return reviewCount(value);
    case 'claimed':
      return claimed(value);
  }
}

/** Sets `place[field]` when the sanitized value is defined. */
export function assignField(place: PartialPlace, field: PlaceField, value: unknown): void {
  const clean = sanitizeField(field, value);
  if (clean !== undefined) (place as Record<string, unknown>)[field] = clean;
}

/**
 * Fills derivable fields: CID from the feature id, primary category from the
 * category list, and keeps the primary category first in `categories`.
 */
export function deriveFields(place: PartialPlace): PartialPlace {
  const out: PartialPlace = { ...place };
  if (out.cid === undefined && out.featureId) {
    const derived = cidFromFeatureId(out.featureId);
    if (derived) out.cid = derived;
  }
  if (out.primaryCategory === undefined && out.categories?.[0]) {
    out.primaryCategory = out.categories[0];
  }
  if (out.primaryCategory) {
    const rest = (out.categories ?? []).filter((c) => c !== out.primaryCategory);
    out.categories = [out.primaryCategory, ...rest];
  }
  // Latitude and longitude only make sense as a pair.
  if ((out.lat === undefined) !== (out.lng === undefined)) {
    delete out.lat;
    delete out.lng;
  }
  return out;
}

/** Fields of the full PlaceDetails contract that `place` does not have. */
export function missingFields(place: PartialPlace): PlaceField[] {
  return PLACE_FIELDS.filter((field) => {
    const value = place[field];
    return value === undefined || (Array.isArray(value) && value.length === 0);
  });
}

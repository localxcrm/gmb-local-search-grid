import { findFirstString, type WalkLimits } from './path.js';

/** Exact Place ID (`ChIJ` + at least 20 url-safe base64 chars). */
const PLACE_ID_EXACT = /^ChIJ[0-9A-Za-z_-]{20,}$/;
/** Place ID embedded anywhere in a string (e.g. inside a URL). */
const PLACE_ID_IN_TEXT = /(?<![0-9A-Za-z_-])ChIJ[0-9A-Za-z_-]{20,}/;

/** Exact feature id `0x<hex>:0x<hex>`, each half at most 64 bits. */
const FEATURE_ID_EXACT = /^0x[0-9a-f]{1,16}:0x[0-9a-f]{1,16}$/;
// Not preceded/followed by a hex digit, so `!1s0x..:0x..!8m2` URL fragments still match.
const FEATURE_ID_IN_TEXT = /(?<![0-9a-f])0x[0-9a-f]{1,16}:0x[0-9a-f]{1,16}(?![0-9a-f])/;

/**
 * Knowledge Graph id: `/g/...` or legacy Freebase `/m/...`. Only matched as a
 * whole string, because `/g/` and `/m/` also occur inside unrelated URL paths.
 */
const KG_ID_EXACT = /^\/[gm]\/[0-9a-z_]+$/;

export function isPlaceId(value: unknown): value is string {
  return typeof value === 'string' && PLACE_ID_EXACT.test(value);
}

export function isFeatureId(value: unknown): value is string {
  return typeof value === 'string' && FEATURE_ID_EXACT.test(value);
}

export function isKgId(value: unknown): value is string {
  return typeof value === 'string' && KG_ID_EXACT.test(value);
}

/** Recursively finds the first Place ID in a payload (also inside URLs). */
export function findPlaceId(root: unknown, limits?: WalkLimits): string | undefined {
  return findFirstString(root, (s) => PLACE_ID_IN_TEXT.exec(s)?.[0], limits);
}

/** Recursively finds the first feature id (`0x...:0x...`) in a payload (also inside URLs). */
export function findFeatureId(root: unknown, limits?: WalkLimits): string | undefined {
  return findFirstString(root, (s) => FEATURE_ID_IN_TEXT.exec(s)?.[0], limits);
}

/** Recursively finds the first string that is exactly a KG id (`/g/...` or `/m/...`). */
export function findKgId(root: unknown, limits?: WalkLimits): string | undefined {
  return findFirstString(root, (s) => (KG_ID_EXACT.test(s) ? s : undefined), limits);
}

import type { ParserMap } from '@gbp/shared';
import { assignField, deriveFields, PLACE_FIELDS, type PartialPlace } from './fields.js';
import { findFeatureId, findKgId, findPlaceId } from './ids.js';
import { DEFAULT_PARSER_MAP, PARSER_MAP_KEYS, pathFor } from './parser-map.js';
import { getAtPath, type WalkLimits } from './path.js';

export interface ArrayParseOptions {
  /** Run regex heuristics for ids whose path failed. Default true. */
  heuristics?: boolean;
  /** Limits for the heuristic recursive search. */
  limits?: WalkLimits;
  /** Prefix for per-field override keys (e.g. `search.` reads `search.name` before `name`). */
  overridePrefix?: string;
}

/**
 * Extracts a partial PlaceDetails from a place node (a nested positional array)
 * using the field paths in `parserMap`. Paths are relative to `placeNode`.
 * Missing or invalid values are skipped; never throws.
 *
 * When `placeId`, `featureId` or `kgId` paths fail, falls back to a bounded
 * regex search inside `placeNode` only (not the whole response, which may
 * contain other places). Then derives CID and the primary category.
 */
export function parsePlaceFromArray(
  placeNode: unknown,
  parserMap: ParserMap = DEFAULT_PARSER_MAP,
  options: ArrayParseOptions = {},
): PartialPlace {
  const place: PartialPlace = {};
  if (!Array.isArray(placeNode)) return place;
  const prefix = options.overridePrefix;

  for (const field of PLACE_FIELDS) {
    const path =
      (prefix ? pathFor(parserMap, prefix + field) : undefined) ?? pathFor(parserMap, field);
    if (path) assignField(place, field, getAtPath(placeNode, path));
  }
  if (place.reviewCount === undefined) {
    const alt = PARSER_MAP_KEYS.reviewCountAlt;
    const path = (prefix ? pathFor(parserMap, prefix + alt) : undefined) ?? pathFor(parserMap, alt);
    if (path) assignField(place, 'reviewCount', getAtPath(placeNode, path));
  }

  if (options.heuristics !== false) {
    const limits = options.limits;
    if (place.placeId === undefined) assignField(place, 'placeId', findPlaceId(placeNode, limits));
    if (place.featureId === undefined) {
      assignField(place, 'featureId', findFeatureId(placeNode, limits));
    }
    if (place.kgId === undefined) assignField(place, 'kgId', findKgId(placeNode, limits));
  }

  return deriveFields(place);
}

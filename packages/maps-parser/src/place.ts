import {
  PlaceDetailsSchema,
  type ParserMap,
  type PlaceDetails,
  type PlaceSource,
} from '@gbp/shared';
import { extractAppInitializationState } from './app-state.js';
import { parsePlaceFromArray } from './array-parser.js';
import { parsePlaceFromDom, type DomRootLike } from './dom.js';
import {
  deriveFields,
  missingFields,
  PLACE_FIELDS,
  type PartialPlace,
  type PlaceField,
} from './fields.js';
import { safeJsonParse } from './json.js';
import { PARSER_MAP_KEYS, pathFor, resolveParserMap } from './parser-map.js';
import { getAtPath } from './path.js';

export interface PlaceInputs {
  /** Raw network response bodies (XSSI prefix allowed), most relevant first. */
  networkPayloads?: string[];
  /** HTML/script text containing `APP_INITIALIZATION_STATE=[...]`, or that array as JSON text. */
  appInitState?: string;
  /** Rendered page root (Document, Element or ShadowRoot). */
  dom?: DomRootLike;
}

export interface PlaceParseResult {
  /** Valid PlaceDetails, or null when name or primary category could not be found. */
  place: PlaceDetails | null;
  /** Source that provided the base record (the first one, in priority order, with a name). */
  source: PlaceSource | null;
  /** PlaceDetails fields still absent after merging every source. */
  missing: PlaceField[];
  /** Merged data even when it is not a valid PlaceDetails (e.g. no category). */
  partial: PartialPlace;
}

/** Locates the place node inside a parsed network response. */
export function placeNodeFromNetwork(root: unknown, map: ParserMap): unknown {
  return getAtPath(root, pathFor(map, PARSER_MAP_KEYS.networkPlace) ?? []);
}

/**
 * Locates the place node inside APP_INITIALIZATION_STATE. The value at
 * `appState.place` may be the node's container itself or a string holding an
 * embedded JSON response (XSSI prefix allowed).
 */
export function placeNodeFromAppState(state: unknown, map: ParserMap): unknown {
  const outer = pathFor(map, PARSER_MAP_KEYS.appStatePlace);
  if (!outer) return undefined;
  let value = getAtPath(state, outer);
  if (typeof value === 'string') value = safeJsonParse(value);
  return getAtPath(value, pathFor(map, PARSER_MAP_KEYS.appStatePlaceInner) ?? []);
}

function normalizeName(name: string): string {
  return name.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Two partial records describe the same place unless their ids disagree, or,
 * with no id to compare, their names disagree.
 */
function samePlace(a: PartialPlace, b: PartialPlace): boolean {
  let compared = false;
  for (const key of ['placeId', 'featureId', 'cid'] as const) {
    const x = a[key];
    const y = b[key];
    if (x !== undefined && y !== undefined) {
      if (x !== y) return false;
      compared = true;
    }
  }
  if (compared) return true;
  if (a.name && b.name) return normalizeName(a.name) === normalizeName(b.name);
  return true;
}

function fillMissing(base: PartialPlace, extra: PartialPlace): PartialPlace {
  const out: Record<string, unknown> = { ...base };
  for (const field of PLACE_FIELDS) {
    const current = out[field];
    const empty = current === undefined || (Array.isArray(current) && current.length === 0);
    if (empty && extra[field] !== undefined) out[field] = extra[field];
  }
  // Extra categories from a lower-priority source are appended, not substituted.
  if (base.categories?.length && extra.categories?.length) {
    out.categories = [...new Set([...base.categories, ...extra.categories])];
  }
  return out as PartialPlace;
}

function toPlaceDetails(partial: PartialPlace): PlaceDetails | null {
  const result = PlaceDetailsSchema.safeParse(partial);
  return result.success ? result.data : null;
}

/**
 * Builds PlaceDetails from what the page already loaded, trying sources in
 * order network -> app_state -> dom. The first source with a name is the base;
 * later sources only fill fields still missing, and are ignored when they
 * describe a different place (conflicting ids or names). Never throws.
 */
export function parsePlace(inputs: PlaceInputs, parserMap?: ParserMap): PlaceParseResult {
  const map = resolveParserMap(parserMap);
  const candidates: Array<{ source: PlaceSource; partial: PartialPlace }> = [];

  for (const payload of inputs.networkPayloads ?? []) {
    const root = safeJsonParse(payload);
    if (root === undefined) continue;
    const partial = parsePlaceFromArray(placeNodeFromNetwork(root, map), map);
    if (partial.name) candidates.push({ source: 'network', partial });
  }

  if (typeof inputs.appInitState === 'string') {
    const state =
      extractAppInitializationState(inputs.appInitState) ?? safeJsonParse(inputs.appInitState);
    if (state !== undefined) {
      const partial = parsePlaceFromArray(placeNodeFromAppState(state, map), map);
      if (partial.name) candidates.push({ source: 'app_state', partial });
    }
  }

  if (inputs.dom) {
    const partial = parsePlaceFromDom(inputs.dom);
    if (partial.name) candidates.push({ source: 'dom', partial });
  }

  const [base, ...rest] = candidates;
  if (!base) return { place: null, source: null, missing: [...PLACE_FIELDS], partial: {} };

  let merged = base.partial;
  for (const candidate of rest) {
    if (samePlace(merged, candidate.partial)) merged = fillMissing(merged, candidate.partial);
  }
  merged = deriveFields(merged);

  return {
    place: toPlaceDetails(merged),
    source: base.source,
    missing: missingFields(merged),
    partial: merged,
  };
}

import { PlaceDetailsSchema, type ParserMap, type PlaceDetails } from '@gbp/shared';
import { extractAppInitializationState } from './app-state.js';
import { parsePlaceFromArray } from './array-parser.js';
import { responseRoots } from './batchexecute.js';
import { safeJsonParse } from './json.js';
import { PARSER_MAP_KEYS, pathFor, resolveParserMap } from './parser-map.js';
import { getAtPath } from './path.js';

/** Upper bound on result entries read from one response. */
const MAX_RESULTS = 200;

function idKeys(place: PlaceDetails): string[] {
  return [place.placeId, place.featureId, place.cid].filter((k): k is string => k !== undefined);
}

function placeAt(
  entry: unknown,
  path: readonly number[],
  map: ParserMap,
  reduced = false,
): PlaceDetails | null {
  const node = getAtPath(entry, path);
  if (!Array.isArray(node)) return null;
  const partial = parsePlaceFromArray(node, map, { overridePrefix: 'search.' });
  // A sponsored entry is a reduced record: what it lacks is unknown, not empty.
  const parsed = PlaceDetailsSchema.safeParse(reduced ? { ...partial, partial: true } : partial);
  return parsed.success ? parsed.data : null;
}

function parseList(
  list: unknown,
  map: ParserMap,
  paths?: { item: readonly number[]; alt?: readonly number[] },
): PlaceDetails[] {
  if (!Array.isArray(list)) return [];
  const itemPath = paths?.item ?? pathFor(map, PARSER_MAP_KEYS.searchItemPlace) ?? [];
  const altPath = paths ? paths.alt : pathFor(map, PARSER_MAP_KEYS.searchItemPlaceAlt);
  const results: Array<{ place: PlaceDetails; alt: boolean }> = [];

  for (const entry of list.slice(0, MAX_RESULTS)) {
    let place = placeAt(entry, itemPath, map);
    let alt = false;
    if (!place && altPath) {
      place = placeAt(entry, altPath, map, true);
      alt = true;
    }
    if (!place) continue;
    const keys = new Set(idKeys(place));
    const known = results.findIndex((r) => idKeys(r.place).some((k) => keys.has(k)));
    if (known === -1) {
      results.push({ place, alt });
      continue;
    }
    // Same place twice. A sponsored entry (alt path) usually carries only the
    // primary category: the organic entry replaces it, at its organic position.
    if (results[known]?.alt && !alt) {
      results.splice(known, 1);
      results.push({ place, alt });
    }
  }
  return results.map((r) => r.place);
}

/**
 * Parses a search results response (parsed JSON, or raw text with optional
 * XSSI prefix) into PlaceDetails, in list order, for Local Scan and the
 * category badges on the result list.
 *
 * Each entry's place node is found via `search.itemPlace`, or
 * `search.itemPlaceAlt` when that gives no usable place (sponsored entries);
 * fields use `search.<field>` when present, else the plain `<field>` path.
 * Entries without a name or a category (required by PlaceDetails) are
 * skipped. Duplicates (same Place ID, feature id or CID) are dropped, keeping
 * the organic entry over a sponsored one. Places read from a sponsored entry
 * are marked `partial`. Never throws.
 */
export function parseSearchResults(root: unknown, parserMap?: ParserMap): PlaceDetails[] {
  try {
    const map = resolveParserMap(parserMap);
    const listPath = pathFor(map, PARSER_MAP_KEYS.searchList);
    if (!listPath) return [];
    const roots = responseRoots(root);
    for (const data of roots) {
      const places = parseList(getAtPath(data, listPath), map);
      if (places.length > 0) return places;
    }
    // Other layout of the same endpoint (a search that resolves to one place).
    const altList = pathFor(map, PARSER_MAP_KEYS.searchListAlt);
    if (altList) {
      const item = pathFor(map, PARSER_MAP_KEYS.searchListAltItemPlace) ?? [];
      for (const data of roots) {
        const places = parseList(getAtPath(data, altList), map, { item });
        if (places.length > 0) return places;
      }
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * Result list embedded in APP_INITIALIZATION_STATE (HTML/script text holding
 * the assignment, or the state array as JSON text). Optional source: the
 * `appState.list` locator is not confirmed against real pages. Never throws.
 */
export function parseSearchResultsFromAppState(
  appInitState: unknown,
  parserMap?: ParserMap,
): PlaceDetails[] {
  try {
    if (typeof appInitState !== 'string') return [];
    const map = resolveParserMap(parserMap);
    const outer = pathFor(map, PARSER_MAP_KEYS.appStateList);
    if (!outer) return [];
    const state = extractAppInitializationState(appInitState) ?? safeJsonParse(appInitState);
    let value = getAtPath(state, outer);
    if (typeof value === 'string') value = safeJsonParse(value);
    const inner =
      pathFor(map, PARSER_MAP_KEYS.appStateListInner) ?? pathFor(map, PARSER_MAP_KEYS.searchList);
    return inner ? parseList(getAtPath(value, inner), map) : [];
  } catch {
    return [];
  }
}

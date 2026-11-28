import { ParserMapSchema, type ParserMap, type ParserPath } from '@gbp/shared';

/**
 * Keys understood by this parser inside `ParserMap.paths`.
 *
 * Field keys (`name`, `categories`, ...) are paths RELATIVE TO A PLACE NODE.
 * Locator keys say where the place node sits in each source:
 * - `network.place`: place node inside a parsed network response (default: root).
 * - `appState.place`: value inside APP_INITIALIZATION_STATE holding the place
 *   data; may be an array or a string with an embedded (XSSI-prefixed) JSON.
 * - `appState.placeInner`: place node inside that embedded JSON (default: root).
 * - `appState.list` / `appState.listInner`: same idea for a result list; the
 *   inner value is read like a search response (default inner: `search.list`).
 * - `search.list`: array of results inside a parsed search response.
 * - `search.itemPlace`: place node inside each result entry (default: the entry).
 * - `search.itemPlaceAlt`: where the node sits when `search.itemPlace` does not
 *   resolve to a usable place (sponsored entries).
 * - `search.<field>`: optional per-field override for search results; falls back
 *   to the plain `<field>` path.
 * - `reviewCountAlt` (and `search.reviewCountAlt`): optional second position of
 *   the review count, read only when `reviewCount` gives nothing. Not set in
 *   the bundled map (see below); a remote map can add it without a release.
 *
 * Review keys (`reviews.*`) and update keys (`posts.*`) are documented next to
 * `REVIEW_KEYS` and `POST_KEYS`.
 */
export const PARSER_MAP_KEYS = {
  networkPlace: 'network.place',
  appStatePlace: 'appState.place',
  appStatePlaceInner: 'appState.placeInner',
  appStateList: 'appState.list',
  appStateListInner: 'appState.listInner',
  searchList: 'search.list',
  searchItemPlace: 'search.itemPlace',
  searchItemPlaceAlt: 'search.itemPlaceAlt',
  searchListAlt: 'search.listAlt',
  searchListAltItemPlace: 'search.listAltItemPlace',
  reviewCountAlt: 'reviewCountAlt',
} as const;

/** Identifier of the bundled map, for logs/diagnostics. */
export const DEFAULT_PARSER_MAP_ID = '1-2026-11';

/**
 * Bundled parser map (id "1-2026-11", version 1), calibrated against the
 * structure of real Google Maps traffic measured on 2026-11-18 (hl=en):
 *
 * - profile: `GET /maps/preview/place`, place node at `root[6]`;
 * - result list: `GET /search?tbm=map`, list at `root[64]`, place node at
 *   `entry[1]` (organic) or `entry[5][15]` (sponsored);
 * - reviews: `POST /maps/_/MapsWizUi/data/batchexecute` (rpc `qv9Egd`), inner
 *   payload `[null, nextPageToken, [entries]]`;
 * - updates: `GET /maps/preview/localposts`, `[[?, [posts]], nextPageToken]`.
 *
 * Review count without a Google login (measured 2026-11-18, two searches and
 * two profiles): Maps serves a reduced view where most places come with the
 * rating at `[4,7]` and NO review count anywhere in the node (`[4]` ends at
 * index 7), and the page shows the stars without a count. The few entries
 * that do carry it use the same `[4,8]`. So there is no second position to
 * map: `reviewCountAlt` stays unset here.
 *
 * NOT confirmed (kept as optional sources, nothing depends on them): the
 * `appState.*` locators (the state came empty on the observed direct load)
 * and `claimed`, which has no known path and is left unmapped on purpose.
 *
 * A valid map from `/api/config` with the same or a higher `version` replaces
 * this one entirely. The fixtures in `fixtures/` are synthetic data laid out
 * in this structure.
 */
export const DEFAULT_PARSER_MAP: ParserMap = Object.freeze({
  version: 1,
  paths: Object.freeze({
    'network.place': [6],
    // Unconfirmed: historical layout of APP_INITIALIZATION_STATE.
    'appState.place': [3, 6],
    'appState.placeInner': [6],
    'appState.list': [3, 2],
    'appState.listInner': [64],
    'search.list': [64],
    'search.itemPlace': [1],
    'search.itemPlaceAlt': [5, 15],
    // A search that resolves to a single place answers in this other layout
    // (measured 2026-11-18): the list at [0,1], the place node at entry[14].
    'search.listAlt': [0, 1],
    'search.listAltItemPlace': [14],
    // Place fields, relative to the place node.
    name: [11],
    categories: [13],
    // [18] carries "Name, address"; [39] is the address alone.
    address: [39],
    lat: [9, 2],
    lng: [9, 3],
    featureId: [10],
    placeId: [78],
    kgId: [89],
    website: [7, 0],
    phone: [178, 0, 0],
    rating: [4, 7],
    reviewCount: [4, 8],
    // `reviews.list`/`reviews.nextToken` are relative to the RPC payload, the
    // rest to one list entry. Author name ([0,1,4,5,0]) and photo
    // ([0,1,4,5,1]) are never mapped.
    'reviews.list': [2],
    'reviews.nextToken': [1],
    'reviews.id': [0, 0],
    'reviews.rating': [0, 2, 0, 0],
    'reviews.text': [0, 2, 15, 0, 0],
    'reviews.photos': [0, 2, 2],
    'reviews.time': [0, 1, 2],
    'reviews.relativeDate': [0, 1, 6],
    'reviews.ownerText': [0, 3, 14, 0, 0],
    'reviews.ownerTime': [0, 3, 1],
    'reviews.ownerRelativeDate': [0, 3, 3],
    'reviews.authorReviewCount': [0, 1, 4, 5, 5],
    'reviews.authorLabel': [0, 1, 4, 5, 10, 0],
    // `posts.list`/`posts.nextToken` are relative to the response root.
    'posts.list': [0, 1],
    'posts.nextToken': [1],
    'posts.id': [6],
    'posts.text': [1, 0, 0, 0],
    'posts.time': [2, 0],
    'posts.relativeDate': [12],
    'posts.link': [4, 1],
    'posts.cta': [4, 2],
    'posts.media': [5],
  }) as Record<string, ParserPath>,
}) as ParserMap;

export type ParserMapValidation = { ok: true; map: ParserMap } | { ok: false; error: string };

/** Validates an untrusted parser map (e.g. from `/api/config`) with the shared Zod schema. */
export function validateParserMap(input: unknown): ParserMapValidation {
  const result = ParserMapSchema.safeParse(input);
  if (result.success) return { ok: true, map: result.data };
  return { ok: false, error: result.error.issues.map((i) => i.message).join('; ') };
}

/**
 * Returns a usable map: the given one if valid and not older than the bundled
 * fallback, otherwise `DEFAULT_PARSER_MAP`. Never throws.
 */
export function resolveParserMap(input?: unknown): ParserMap {
  if (input === undefined || input === null) return DEFAULT_PARSER_MAP;
  const validation = validateParserMap(input);
  if (!validation.ok || validation.map.version < DEFAULT_PARSER_MAP.version) {
    return DEFAULT_PARSER_MAP;
  }
  return validation.map;
}

/** Path for a key, or `undefined` when the map does not define it. */
export function pathFor(map: ParserMap, key: string): ParserPath | undefined {
  return Object.prototype.hasOwnProperty.call(map.paths, key) ? map.paths[key] : undefined;
}

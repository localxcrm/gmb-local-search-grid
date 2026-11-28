/**
 * Bridge between the MAIN-world network hook and the isolated content script.
 * This file has no dependencies: it is bundled into the MAIN-world script.
 */

/** `source` tag of the handshake message posted with `window.postMessage`. */
export const BRIDGE_SOURCE = 'gme-bridge';
/**
 * Event the MAIN-world bridge dispatches on `document` when it starts
 * listening, so an isolated script that started earlier offers its port again.
 * It carries nothing.
 */
export const BRIDGE_READY_EVENT = 'gme-bridge-ready';
/** Largest response body forwarded (characters), about 5 MB. */
export const MAX_BRIDGE_BODY_CHARS = 5 * 1024 * 1024;
/** Longest URL forwarded. */
export const MAX_BRIDGE_URL_CHARS = 4096;
/** Nonce format: 128 random bits as lowercase hex. */
export const BRIDGE_NONCE_PATTERN = /^[0-9a-f]{32}$/;

/** What a captured response is expected to contain. */
export type CaptureKind = 'place' | 'search' | 'any';

export interface CaptureRule {
  kind: CaptureKind;
  /** Pathname to match. */
  path: string;
  match: 'exact' | 'prefix';
  /** When set, each listed query parameter must have one of the listed values. */
  params?: Readonly<Record<string, readonly string[]>>;
  /**
   * Like `params`, for parameters holding a comma-separated list (and possibly
   * repeated): the parameter must be present and EVERY item must be one of the
   * listed values. One item outside the list and the response is not observed.
   */
  listParams?: Readonly<Record<string, readonly string[]>>;
}

/** Only same-origin responses from this origin are ever observed. */
export const CAPTURE_ORIGIN = 'https://www.google.com';

/** RPC id of the reviews list on Maps' batchexecute endpoint. */
export const REVIEWS_RPC_ID = 'qv9Egd';
export const BATCH_EXECUTE_PATH = '/maps/_/MapsWizUi/data/batchexecute';
export const LOCAL_POSTS_PATH = '/maps/preview/localposts';

/**
 * Responses the MAIN-world hook observes (configurable list), calibrated with
 * real Maps traffic on 2026-11-18. Everything else is ignored without being
 * read.
 *
 * - profile: `GET /maps/preview/place` (XHR);
 * - result list: `GET /search?tbm=map` (XHR), `tbm=lcl` or `udm=1` on the
 *   Local Finder (the same values `detectPageKind` calls `local_finder`);
 * - updates: `GET /maps/preview/localposts` (XHR);
 * - reviews: `POST /maps/_/MapsWizUi/data/batchexecute?rpcids=qv9Egd` (fetch).
 *   That endpoint serves every Maps RPC, so the rule is restricted to
 *   requests whose `rpcids` are ALL on the list: no other RPC is ever read.
 *
 * `/maps/preview/entity`, `/maps/preview/search`, `/maps/preview/review` and
 * `/maps/rpc/listugcposts` (the reviews list of older pages) were not seen in
 * that capture; they stay as legacy rules for older or regional variants of
 * the page. No other `/maps/rpc/*` endpoint is read.
 *
 * A `prefix` rule matches the path itself and anything under it (`path` or
 * `path/...`), never a longer name: `/maps/preview/entity` does not match
 * `/maps/preview/entitylist`. Write prefix paths without a trailing slash.
 */
export const CAPTURE_RULES: readonly CaptureRule[] = Object.freeze<CaptureRule[]>([
  { kind: 'place', path: '/maps/preview/place', match: 'prefix' },
  { kind: 'place', path: '/maps/preview/entity', match: 'prefix' },
  { kind: 'any', path: LOCAL_POSTS_PATH, match: 'prefix' },
  {
    kind: 'any',
    path: BATCH_EXECUTE_PATH,
    match: 'exact',
    listParams: { rpcids: [REVIEWS_RPC_ID] },
  },
  { kind: 'search', path: '/search', match: 'exact', params: { tbm: ['map', 'lcl'] } },
  { kind: 'search', path: '/search', match: 'exact', params: { udm: ['1'] } },
  { kind: 'search', path: '/maps/preview/search', match: 'prefix' },
  { kind: 'any', path: '/maps/rpc/listugcposts', match: 'exact' },
  { kind: 'any', path: '/maps/preview/review', match: 'prefix' },
]);

/** Path test of one rule; a prefix must end at a segment boundary. */
function pathMatches(pathname: string, rule: CaptureRule): boolean {
  if (rule.match === 'exact') return pathname === rule.path;
  const base = rule.path.endsWith('/') ? rule.path.slice(0, -1) : rule.path;
  return pathname === base || pathname.startsWith(`${base}/`);
}

function listParamOk(url: URL, name: string, allowed: readonly string[]): boolean {
  const items = url.searchParams
    .getAll(name)
    .flatMap((value) => value.split(','))
    .map((item) => item.trim());
  return items.length > 0 && items.every((item) => allowed.includes(item));
}

/**
 * Returns the matching rule's kind when `rawUrl` (absolute or relative to
 * `base`) is a response we may observe, or null. Never throws.
 */
export function captureKind(
  rawUrl: string,
  base: string = CAPTURE_ORIGIN,
  rules: readonly CaptureRule[] = CAPTURE_RULES,
): CaptureKind | null {
  if (typeof rawUrl !== 'string' || rawUrl.length > MAX_BRIDGE_URL_CHARS) return null;
  let url: URL;
  try {
    url = new URL(rawUrl, base);
  } catch {
    return null;
  }
  if (url.origin !== CAPTURE_ORIGIN) return null;
  for (const rule of rules) {
    if (!pathMatches(url.pathname, rule)) continue;
    const params = rule.params;
    if (params) {
      const allMatch = Object.entries(params).every(([name, values]) => {
        const value = url.searchParams.get(name);
        return value !== null && values.includes(value);
      });
      if (!allMatch) continue;
    }
    const lists = rule.listParams;
    if (lists && !Object.entries(lists).every(([n, allowed]) => listParamOk(url, n, allowed))) {
      continue;
    }
    return rule.kind;
  }
  return null;
}

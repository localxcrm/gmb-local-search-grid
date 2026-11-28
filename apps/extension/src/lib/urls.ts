import type { PageKind } from '@gbp/shared';

const GOOGLE_ORIGIN = 'https://www.google.com';

function parseUrl(rawUrl: string | undefined): URL | null {
  if (typeof rawUrl !== 'string') return null;
  try {
    return new URL(rawUrl);
  } catch {
    return null;
  }
}

/**
 * Classifies a Google URL into the surface the content script is running on.
 * The Local Finder is `tbm=lcl` or `udm=1` ("Places"); other `udm` values are
 * other result types (2 is image search). Keep in step with the `/search`
 * capture rules in `bridge/constants.ts`.
 */
export function detectPageKind(rawUrl: string): PageKind {
  const url = parseUrl(rawUrl);
  if (!url || url.origin !== GOOGLE_ORIGIN) return 'other';
  if (url.pathname.startsWith('/maps/place/')) return 'maps_place';
  if (url.pathname.startsWith('/maps/search/')) return 'maps_search';
  if (url.pathname === '/search') {
    return url.searchParams.get('tbm') === 'lcl' || url.searchParams.get('udm') === '1'
      ? 'local_finder'
      : 'serp_pack';
  }
  return 'other';
}

/**
 * True for the pages our host permissions cover: `https://www.google.com/maps/*`
 * and `https://www.google.com/search*` (the latter narrowed to `/search` itself).
 */
export function isAllowedPageUrl(rawUrl: string | undefined): boolean {
  const url = parseUrl(rawUrl);
  if (!url || url.origin !== GOOGLE_ORIGIN || url.username || url.password) return false;
  return url.pathname.startsWith('/maps/') || url.pathname === '/search';
}

const FEATURE_ID_IN_URL = /!1s(0x[0-9a-f]{1,16}:0x[0-9a-f]{1,16})/i;

/** Feature id (`0x...:0x...`) embedded in a Maps URL's `data=` segment, if any. */
export function featureIdFromUrl(rawUrl: string): string | undefined {
  let text = rawUrl;
  try {
    text = decodeURIComponent(rawUrl);
  } catch {
    // Keep the raw text.
  }
  return FEATURE_ID_IN_URL.exec(text)?.[1]?.toLowerCase();
}

function pathSegment(url: URL, index: number): string {
  const raw = url.pathname.split('/')[index] ?? '';
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' '));
  } catch {
    return raw;
  }
}

/**
 * Identity of the "logical page" for SPA navigation detection. Map panning and
 * zooming only change the `@lat,lng,zoom` part of Maps URLs, so it is ignored:
 * the key changes only when the user opens another place, runs another search
 * or changes the local search query.
 */
export function routeKey(rawUrl: string): string {
  const url = parseUrl(rawUrl);
  if (!url) return 'invalid';
  const kind = detectPageKind(rawUrl);
  switch (kind) {
    case 'maps_place':
      return `place:${pathSegment(url, 3)}:${featureIdFromUrl(rawUrl) ?? ''}`;
    case 'maps_search':
      return `search:${pathSegment(url, 3)}`;
    case 'local_finder':
    case 'serp_pack': {
      const p = url.searchParams;
      return `serp:${p.get('q') ?? ''}|${p.get('tbm') ?? ''}|${p.get('udm') ?? ''}|${p.get('start') ?? ''}`;
    }
    case 'other': {
      const at = url.pathname.indexOf('/@');
      return `other:${at === -1 ? url.pathname : url.pathname.slice(0, at)}`;
    }
  }
}

/**
 * True when two URLs show the same logical page. Like comparing `routeKey`s,
 * except that two place URLs are the same page when their feature ids are
 * equal, or, when one of them has none yet, when their name segments are:
 * Maps rewrites a freshly loaded place URL to add its `data=` segment.
 */
export function samePage(a: string, b: string): boolean {
  if (a === b) return true;
  if (detectPageKind(a) !== 'maps_place' || detectPageKind(b) !== 'maps_place') {
    return routeKey(a) === routeKey(b);
  }
  const fa = featureIdFromUrl(a);
  const fb = featureIdFromUrl(b);
  if (fa && fb) return fa === fb;
  const ua = parseUrl(a);
  const ub = parseUrl(b);
  return ua !== null && ub !== null && pathSegment(ua, 3) === pathSegment(ub, 3);
}

import { MAX_PAGE_BYTES, PAGE_TIMEOUT_MS } from '../messaging/website-messages';
import { SiteUrlError, parseSiteUrl, siteHosts } from '../website/guard';

/**
 * The only way the Website Audit reaches the network (service worker only).
 *
 * It fetches one page of the business website with a plain GET: no cookies,
 * no credentials, no referrer, no cache. The URL must pass the site guard
 * (public http(s) name, default port) and Chrome must already hold the
 * optional host permission for that origin, which is asked per site from a
 * user click. Redirects are followed by the browser (http and https only)
 * and the final URL is checked again: it must stay on the same site (or its
 * www / non-www twin) and pass the guard, otherwise the body is cancelled
 * unread. Only `text/html` is accepted, up to 2 MB, within a timeout. The
 * body is returned as text and is never executed or rendered.
 *
 * Known limit: only the URL the redirects END on is checked. A service
 * worker cannot read `Location` with `redirect: 'manual'` (the response is an
 * opaque redirect), so the hops in between are followed by the browser
 * before this code sees anything. An intermediate hop to another host does
 * receive one plain GET (no cookies, no credentials, no referrer); nothing
 * of its answer is read here unless the chain ends back on the audited site.
 * Chrome still limits those hops to hosts the extension may reach: a
 * cross-origin hop to a host without a granted permission fails the fetch.
 */

export type SiteFetchCode =
  | 'invalid_url'
  | 'blocked_host'
  | 'permission_required'
  | 'redirect_blocked'
  | 'timeout'
  | 'network'
  | 'http_error'
  | 'not_html'
  | 'too_large';

export class SiteFetchError extends Error {
  constructor(
    readonly code: SiteFetchCode,
    readonly status?: number,
  ) {
    super(code);
    this.name = 'SiteFetchError';
  }
}

export interface SiteFetchDeps {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  /** `permissions.contains` for an origin pattern such as `https://example.com/*`. */
  hasHostPermission: (originPattern: string) => Promise<boolean>;
  /** Hosts never audited: our own API and panel, the BYOK providers. */
  blockedHosts?: readonly string[];
  timeoutMs?: number;
  maxBytes?: number;
}

export interface FetchedPage {
  /** URL the page was finally read from (after redirects). */
  url: string;
  html: string;
  bytes: number;
  xRobotsTag: string | null;
}

export type SiteFetcher = (rawUrl: string) => Promise<FetchedPage>;

function guard(rawUrl: string, blocked: readonly string[]): URL {
  try {
    return parseSiteUrl(rawUrl, blocked);
  } catch (err) {
    throw new SiteFetchError(err instanceof SiteUrlError ? err.code : 'invalid_url');
  }
}

function charsetOf(contentType: string, head: Uint8Array): string {
  const fromHeader = /charset\s*=\s*"?([\w-]+)/i.exec(contentType)?.[1];
  if (fromHeader) return fromHeader;
  // `<meta charset="...">` within the first bytes (ASCII-compatible encodings only).
  const start = new TextDecoder('latin1').decode(head.subarray(0, 2048));
  return /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(start)?.[1] ?? 'utf-8';
}

function decode(bytes: Uint8Array, charset: string): string {
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (!reader) {
    const all = new Uint8Array(await response.arrayBuffer());
    if (all.byteLength > maxBytes) throw new SiteFetchError('too_large', response.status);
    return all;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new SiteFetchError('too_large', response.status);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export function createSiteFetcher(deps: SiteFetchDeps): SiteFetcher {
  const blocked = deps.blockedHosts ?? [];
  const maxBytes = deps.maxBytes ?? MAX_PAGE_BYTES;
  const timeoutMs = deps.timeoutMs ?? PAGE_TIMEOUT_MS;

  return async function fetchSitePage(rawUrl) {
    const url = guard(rawUrl, blocked);
    if (!(await deps.hasHostPermission(`${url.protocol}//${url.hostname}/*`))) {
      throw new SiteFetchError('permission_required');
    }

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      let response: Response;
      try {
        response = await deps.fetch(url.href, {
          method: 'GET',
          headers: { Accept: 'text/html,application/xhtml+xml' },
          signal: controller.signal,
          // The browser only follows http(s) redirects; where it ended is checked below.
          redirect: 'follow',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          cache: 'no-store',
        });
      } catch {
        throw new SiteFetchError(timedOut ? 'timeout' : 'network');
      }

      try {
        // Where the redirects ended: still this site, still public, still allowed by Chrome.
        let final: URL;
        try {
          final = guard(response.url || url.href, blocked);
        } catch {
          throw new SiteFetchError('redirect_blocked');
        }
        if (!siteHosts(url).includes(final.hostname.toLowerCase())) {
          throw new SiteFetchError('redirect_blocked');
        }
        if (
          final.origin !== url.origin &&
          !(await deps.hasHostPermission(`${final.protocol}//${final.hostname}/*`))
        ) {
          throw new SiteFetchError('redirect_blocked');
        }

        if (!response.ok) throw new SiteFetchError('http_error', response.status);
        const contentType = response.headers.get('content-type') ?? '';
        if (!/^\s*(text\/html|application\/xhtml\+xml)\b/i.test(contentType)) {
          throw new SiteFetchError('not_html', response.status);
        }
        const declared = Number(response.headers.get('content-length'));
        if (Number.isFinite(declared) && declared > maxBytes) {
          throw new SiteFetchError('too_large', response.status);
        }

        let bytes: Uint8Array;
        try {
          bytes = await readCapped(response, maxBytes);
        } catch (err) {
          if (err instanceof SiteFetchError) throw err;
          throw new SiteFetchError(timedOut ? 'timeout' : 'network', response.status);
        }
        return {
          url: final.href,
          html: decode(bytes, charsetOf(contentType, bytes)),
          bytes: bytes.byteLength,
          xRobotsTag: response.headers.get('x-robots-tag'),
        };
      } catch (err) {
        // A refused answer is dropped unread (a no-op once the body is read or locked).
        await response.body?.cancel().catch(() => undefined);
        throw err;
      }
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  };
}

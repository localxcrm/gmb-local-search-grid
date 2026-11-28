import type { BrowserContext, Request, Route } from '@playwright/test';

/** One request that left the browser for the network layer (and was answered by a fixture). */
export interface LoggedRequest {
  url: string;
  host: string;
  method: string;
  /** All headers, as sent (`request.allHeaders()`). */
  headers: Record<string, string>;
  body: string;
  /** Issued by the extension's service worker. */
  fromServiceWorker: boolean;
  /** URL of the page that issued it, when it came from a page or frame. */
  initiator: string | null;
}

export type FixtureHandler = (route: Route, request: Request) => Promise<void>;

export interface NetworkHarness {
  /** Every http(s) request seen by the routes, in order. */
  readonly log: LoggedRequest[];
  /** Requests to hosts without a fixture: aborted, and the test fails at teardown. */
  readonly unexpected: string[];
  /** Serves `pattern` (string glob or predicate) with `handler`. Later registrations win. */
  serve(pattern: string | RegExp | ((url: URL) => boolean), handler: FixtureHandler): Promise<void>;
}

async function describe(request: Request): Promise<LoggedRequest> {
  const url = new URL(request.url());
  let initiator: string | null = null;
  try {
    initiator = request.frame().url();
  } catch {
    // Service worker requests have no frame.
  }
  return {
    url: url.href,
    host: url.host,
    method: request.method(),
    headers: await request.allHeaders(),
    body: request.postDataBuffer()?.toString('utf8') ?? '',
    fromServiceWorker: request.serviceWorker() !== null,
    initiator,
  };
}

/**
 * Installs the network rules for a context: a catch-all registered first (so
 * it runs last) aborts anything no fixture claimed, and every http(s) request
 * is logged with its full headers and body before it is answered.
 */
export async function installNetwork(context: BrowserContext): Promise<NetworkHarness> {
  const log: LoggedRequest[] = [];
  const unexpected: string[] = [];

  await context.route('**/*', async (route, request) => {
    const url = new URL(request.url());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      await route.fallback();
      return;
    }
    log.push(await describe(request));
    unexpected.push(`${request.method()} ${url.href}`);
    await route.abort('blockedbyclient');
  });

  return {
    log,
    unexpected,
    async serve(pattern, handler) {
      const matcher =
        typeof pattern === 'function' ? (url: URL) => pattern(url) : (pattern as string | RegExp);
      await context.route(matcher, async (route, request) => {
        log.push(await describe(request));
        await handler(route, request);
      });
    },
  };
}

/** Requests whose URL, header names/values or body contain any of `needles`. */
export function requestsContaining(
  log: readonly LoggedRequest[],
  needles: readonly string[],
): LoggedRequest[] {
  return log.filter((entry) => {
    const haystacks = [
      entry.url,
      safeDecode(entry.url),
      entry.body,
      ...Object.entries(entry.headers).flatMap(([k, v]) => [k, v]),
    ];
    return needles.some((n) => n.length > 0 && haystacks.some((h) => h.includes(n)));
  });
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** The forms a secret could take on the wire: raw, URL-encoded, JSON-escaped, base64. */
export function secretVariants(...secrets: string[]): string[] {
  const out = new Set<string>();
  for (const s of secrets) {
    out.add(s);
    out.add(encodeURIComponent(s));
    out.add(JSON.stringify(s).slice(1, -1));
    out.add(Buffer.from(s, 'utf8').toString('base64'));
    out.add(Buffer.from(s, 'utf8').toString('base64url'));
  }
  return [...out];
}

import { PROVIDER_HOSTS } from '../byok/provider-meta';
import { NetworkGuardError, ProviderError } from './errors';

/**
 * The only way provider clients reach the network. It refuses any host
 * outside the provider allowlist, refuses to send credentials to our own API,
 * never follows redirects, omits cookies and referrer, enforces a timeout and
 * checks the optional host permission first. It never logs.
 */

export const ALLOWED_PROVIDER_HOSTS: ReadonlySet<string> = new Set(Object.values(PROVIDER_HOSTS));
export const DEFAULT_TIMEOUT_MS = 30_000;
/** Largest response body read (bytes); the download is cancelled past it. */
export const MAX_BODY_BYTES = 20_000_000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface FetchProviderDeps {
  fetch: FetchLike;
  /** Base URL of our own API; requests carrying credentials there are refused. */
  apiBase: string;
  /** `permissions.contains` for an origin pattern such as `https://api.openai.com/*`. */
  hasHostPermission: (originPattern: string) => Promise<boolean>;
  defaultTimeoutMs?: number;
}

export interface ProviderRequestInit {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface ProviderResponse {
  status: number;
  /** Parsed JSON body, or null when the body is empty or not JSON. */
  body: unknown;
}

export type FetchProvider = (url: string, init?: ProviderRequestInit) => Promise<ProviderResponse>;

const CREDENTIAL_HEADERS = new Set(['authorization', 'x-api-key', 'proxy-authorization', 'cookie']);

function carriesCredential(url: URL, init: ProviderRequestInit | undefined): boolean {
  if (url.username || url.password) return true;
  return Object.keys(init?.headers ?? {}).some((h) => CREDENTIAL_HEADERS.has(h.toLowerCase()));
}

function hostnameOf(base: string): string | null {
  try {
    return new URL(base).hostname;
  } catch {
    return null;
  }
}

/**
 * Body text of a response, read chunk by chunk. Returns null and cancels the
 * download as soon as more than `maxBytes` arrived, so an oversized body is
 * never held in memory.
 */
export async function readBodyCapped(response: Response, maxBytes: number): Promise<string | null> {
  if (!response.body) return response.text();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/** Throws `NetworkGuardError` when the request must not be sent. */
export function assertAllowedRequest(
  rawUrl: string,
  init: ProviderRequestInit | undefined,
  apiBase: string,
): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new NetworkGuardError('invalid_url');
  }
  // Same host as our API, whatever the scheme or port.
  if (url.hostname === hostnameOf(apiBase)) {
    throw new NetworkGuardError(
      carriesCredential(url, init) ? 'credential_to_own_api' : 'host_not_allowed',
    );
  }
  if (
    url.protocol !== 'https:' ||
    url.port !== '' ||
    url.username !== '' ||
    url.password !== '' ||
    !ALLOWED_PROVIDER_HOSTS.has(url.hostname)
  ) {
    throw new NetworkGuardError('host_not_allowed');
  }
  return url;
}

export function createFetchProvider(deps: FetchProviderDeps): FetchProvider {
  return async function fetchProvider(rawUrl, init) {
    const url = assertAllowedRequest(rawUrl, init, deps.apiBase);
    if (!(await deps.hasHostPermission(`https://${url.hostname}/*`))) {
      throw new ProviderError('permission_required');
    }

    const controller = new AbortController();
    const timeoutMs = init?.timeoutMs ?? deps.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      let response: Response;
      try {
        response = await deps.fetch(url.href, {
          method: init?.method ?? 'GET',
          headers: init?.headers,
          body: init?.body,
          signal: controller.signal,
          redirect: 'error',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          cache: 'no-store',
        });
      } catch {
        throw new ProviderError(timedOut ? 'timeout' : 'network');
      }

      let text: string | null;
      try {
        text = await readBodyCapped(response, MAX_BODY_BYTES);
      } catch {
        throw new ProviderError(timedOut ? 'timeout' : 'network', undefined, response.status);
      }
      if (text === null) {
        throw new ProviderError('bad_response', 'response too large', response.status);
      }
      let body: unknown = null;
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = null;
        }
      }
      return { status: response.status, body };
    } finally {
      clearTimeout(timer);
    }
  };
}

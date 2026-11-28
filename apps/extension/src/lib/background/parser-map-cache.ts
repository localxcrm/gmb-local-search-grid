import { DEFAULT_PARSER_MAP, resolveParserMap, validateParserMap } from '@gbp/maps-parser';
import { ParserMapSchema, type ParserMap } from '@gbp/shared';
import { z } from 'zod';
import type { StorageAreaLike } from '../platform';
import { readBodyCapped } from '../providers/fetch-provider';

/** Key of the cached remote parser map in `chrome.storage.local`. */
export const PARSER_MAP_CACHE_KEY = 'parserMapCache';
/** A fetched map is fresh for 24 hours. */
export const PARSER_MAP_TTL_MS = 24 * 60 * 60 * 1000;
/** After a failed fetch, wait this long before trying the API again. */
export const PARSER_MAP_RETRY_MS = 10 * 60 * 1000;
/** Abort the config request after this long. */
export const PARSER_MAP_TIMEOUT_MS = 5_000;
/** Ignore config responses larger than this (bytes); the download stops there. */
export const MAX_CONFIG_BYTES = 512 * 1024;

const CacheSchema = z.object({
  map: ParserMapSchema.optional(),
  version: z.number().int().nonnegative().optional(),
  fetchedAt: z.number().optional(),
  lastFailureAt: z.number().optional(),
});
type ParserMapCache = z.infer<typeof CacheSchema>;

export type ParserMapOrigin = 'cache' | 'remote' | 'stale' | 'fallback';

export interface ParserMapResult {
  map: ParserMap;
  origin: ParserMapOrigin;
}

export interface ParserMapDeps {
  local: StorageAreaLike;
  fetch: typeof fetch;
  apiBase: string;
  now: () => number;
}

/** Accepts `{ parserMap }`, `{ parser_map }` or a bare parser map as the `/api/config` body. */
export function extractParserMap(body: unknown): unknown {
  if (typeof body !== 'object' || body === null) return undefined;
  const record = body as Record<string, unknown>;
  if ('parserMap' in record) return record.parserMap;
  if ('parser_map' in record) return record.parser_map;
  return body;
}

async function readCache(local: StorageAreaLike): Promise<ParserMapCache> {
  try {
    const items = await local.get(PARSER_MAP_CACHE_KEY);
    const parsed = CacheSchema.safeParse(items[PARSER_MAP_CACHE_KEY]);
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

async function fetchRemote(deps: ParserMapDeps): Promise<ParserMap | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PARSER_MAP_TIMEOUT_MS);
  try {
    const res = await deps.fetch(`${deps.apiBase}/api/config`, {
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      // The config comes from our API only: a redirect elsewhere is refused.
      redirect: 'error',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const text = await readBodyCapped(res, MAX_CONFIG_BYTES);
    if (text === null) return null;
    const validation = validateParserMap(extractParserMap(JSON.parse(text) as unknown));
    return validation.ok ? resolveParserMap(validation.map) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Parser map for content scripts: the cached remote map while fresh (24 h),
 * otherwise a new copy from `${apiBase}/api/config` validated with
 * `resolveParserMap`. When offline or the response is invalid it falls back to
 * the stale cached map, then to the bundled `DEFAULT_PARSER_MAP`, and waits
 * `PARSER_MAP_RETRY_MS` before calling the API again. Never throws.
 */
export async function getParserMap(deps: ParserMapDeps): Promise<ParserMapResult> {
  const cache = await readCache(deps.local);
  const now = deps.now();
  const cached = cache.map ? resolveParserMap(cache.map) : null;

  if (cached && cache.fetchedAt !== undefined && now - cache.fetchedAt < PARSER_MAP_TTL_MS) {
    return { map: cached, origin: 'cache' };
  }
  const recentlyFailed =
    cache.lastFailureAt !== undefined && now - cache.lastFailureAt < PARSER_MAP_RETRY_MS;

  if (!recentlyFailed) {
    const remote = await fetchRemote(deps);
    if (remote) {
      const record: ParserMapCache = { map: remote, version: remote.version, fetchedAt: now };
      await deps.local.set({ [PARSER_MAP_CACHE_KEY]: record }).catch(() => undefined);
      return { map: remote, origin: 'remote' };
    }
    await deps.local
      .set({ [PARSER_MAP_CACHE_KEY]: { ...cache, lastFailureAt: now } })
      .catch(() => undefined);
  }

  return cached
    ? { map: cached, origin: 'stale' }
    : { map: DEFAULT_PARSER_MAP, origin: 'fallback' };
}

/** Wraps `getParserMap` so concurrent callers share one in-flight request. */
export function createParserMapProvider(deps: ParserMapDeps): () => Promise<ParserMapResult> {
  let inFlight: Promise<ParserMapResult> | null = null;
  return () => {
    inFlight ??= getParserMap(deps).finally(() => {
      inFlight = null;
    });
    return inFlight;
  };
}

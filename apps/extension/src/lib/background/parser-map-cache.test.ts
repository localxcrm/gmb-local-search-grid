import { DEFAULT_PARSER_MAP } from '@gbp/maps-parser';
import { describe, expect, it, vi } from 'vitest';
import { createStorageArea } from '@/test/chrome-mock';
import {
  MAX_CONFIG_BYTES,
  PARSER_MAP_CACHE_KEY,
  PARSER_MAP_RETRY_MS,
  PARSER_MAP_TTL_MS,
  createParserMapProvider,
  extractParserMap,
  getParserMap,
} from './parser-map-cache';

const REMOTE = { version: 3, paths: { ...DEFAULT_PARSER_MAP.paths, name: [12] } };
const API = 'https://api.test';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function setup(initial: Record<string, unknown> = {}) {
  const local = createStorageArea(initial);
  let now = 1_000_000;
  const fetchMock = vi.fn(async () => jsonResponse({ parserMap: REMOTE }));
  const deps = {
    local,
    fetch: fetchMock as unknown as typeof fetch,
    apiBase: API,
    now: () => now,
  };
  return { local, deps, fetchMock, advance: (ms: number) => (now += ms) };
}

describe('parser map cache', () => {
  it('fetches /api/config once, caches with version, and serves the cache for 24h', async () => {
    const { deps, fetchMock, local, advance } = setup();
    await expect(getParserMap(deps)).resolves.toEqual({ map: REMOTE, origin: 'remote' });
    expect(fetchMock).toHaveBeenCalledWith(
      `${API}/api/config`,
      expect.objectContaining({ credentials: 'omit' }),
    );
    expect(local.data.get(PARSER_MAP_CACHE_KEY)).toMatchObject({
      version: 3,
      fetchedAt: 1_000_000,
    });

    advance(PARSER_MAP_TTL_MS - 1);
    await expect(getParserMap(deps)).resolves.toEqual({ map: REMOTE, origin: 'cache' });
    expect(fetchMock).toHaveBeenCalledOnce();

    advance(2);
    await getParserMap(deps);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('a cached or served provisional map (version 0) never replaces the calibrated default', async () => {
    const provisional = { version: 0, paths: { 'network.place': [1, 1], name: [11] } };
    // Still "fresh" in the cache from before the update: not used.
    const cached = setup({
      [PARSER_MAP_CACHE_KEY]: { map: provisional, version: 0, fetchedAt: 1_000_000 },
    });
    await expect(getParserMap(cached.deps)).resolves.toEqual({
      map: DEFAULT_PARSER_MAP,
      origin: 'cache',
    });
    // An API that still answers with it: the bundled default is what gets stored and used.
    const served = setup();
    served.fetchMock.mockResolvedValue(jsonResponse({ parserMap: provisional }));
    await expect(getParserMap(served.deps)).resolves.toEqual({
      map: DEFAULT_PARSER_MAP,
      origin: 'remote',
    });
  });

  it('falls back to the bundled map when offline, then backs off', async () => {
    const { deps, fetchMock, advance } = setup();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(getParserMap(deps)).resolves.toEqual({
      map: DEFAULT_PARSER_MAP,
      origin: 'fallback',
    });
    await getParserMap(deps);
    expect(fetchMock).toHaveBeenCalledOnce();
    advance(PARSER_MAP_RETRY_MS + 1);
    await getParserMap(deps);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps using a stale cached map when the refresh fails', async () => {
    const { deps, fetchMock } = setup({
      [PARSER_MAP_CACHE_KEY]: { map: REMOTE, version: 3, fetchedAt: -PARSER_MAP_TTL_MS },
    });
    fetchMock.mockResolvedValue(jsonResponse({ error: 'down' }, 503));
    await expect(getParserMap(deps)).resolves.toEqual({ map: REMOTE, origin: 'stale' });
  });

  it('rejects invalid remote maps', async () => {
    const { deps, fetchMock, local } = setup();
    fetchMock.mockResolvedValue(jsonResponse({ parserMap: { version: 'x', paths: {} } }));
    await expect(getParserMap(deps)).resolves.toEqual({
      map: DEFAULT_PARSER_MAP,
      origin: 'fallback',
    });
    expect(local.data.get(PARSER_MAP_CACHE_KEY)).toMatchObject({ lastFailureAt: 1_000_000 });
    expect(local.data.get(PARSER_MAP_CACHE_KEY)).not.toHaveProperty('map');
  });

  it('refuses redirects and stops reading a body past the size cap', async () => {
    const { deps, fetchMock } = setup();
    const seen = { pulls: 0, cancelled: false };
    const chunk = 64 * 1024;
    fetchMock.mockImplementation(
      async () =>
        new Response(
          new ReadableStream<Uint8Array>(
            {
              pull(controller) {
                seen.pulls++;
                controller.enqueue(new Uint8Array(chunk).fill(0x20));
              },
              cancel() {
                seen.cancelled = true;
              },
            },
            { highWaterMark: 0 },
          ),
        ),
    );
    await expect(getParserMap(deps)).resolves.toEqual({
      map: DEFAULT_PARSER_MAP,
      origin: 'fallback',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      `${API}/api/config`,
      expect.objectContaining({ redirect: 'error' }),
    );
    expect(seen.cancelled).toBe(true);
    expect(seen.pulls).toBeLessThanOrEqual(MAX_CONFIG_BYTES / chunk + 2);
  });

  it('ignores a corrupted cache record', async () => {
    const { deps } = setup({ [PARSER_MAP_CACHE_KEY]: { map: 'garbage', fetchedAt: 'yesterday' } });
    await expect(getParserMap(deps)).resolves.toEqual({ map: REMOTE, origin: 'remote' });
  });

  it('accepts several config body shapes', () => {
    expect(extractParserMap({ parserMap: REMOTE })).toBe(REMOTE);
    expect(extractParserMap({ parser_map: REMOTE })).toBe(REMOTE);
    expect(extractParserMap(REMOTE)).toBe(REMOTE);
    expect(extractParserMap(null)).toBeUndefined();
  });

  it('shares one in-flight request between concurrent callers', async () => {
    const { deps, fetchMock } = setup();
    const provider = createParserMapProvider(deps);
    await Promise.all([provider(), provider(), provider()]);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

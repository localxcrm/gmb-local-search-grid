import { describe, expect, it, vi } from 'vitest';
import { createFetchMock, jsonResponse } from '@/test/fetch-mock';
import { NetworkGuardError, ProviderError, redact } from './errors';
import {
  MAX_BODY_BYTES,
  assertAllowedRequest,
  createFetchProvider,
  readBodyCapped,
} from './fetch-provider';

const API_BASE = 'https://api.example.test';

function setup(handler?: Parameters<typeof createFetchMock>[0], granted = true) {
  const mock = createFetchMock(handler);
  const hasHostPermission = vi.fn(async () => granted);
  const fetchProvider = createFetchProvider({
    fetch: mock.fetch,
    apiBase: API_BASE,
    hasHostPermission,
  });
  return { ...mock, hasHostPermission, fetchProvider };
}

describe('network guard', () => {
  it('only allows the provider hosts over https', () => {
    for (const url of [
      'https://api.openai.com/v1/models',
      'https://api.anthropic.com/v1/messages',
      'https://api.dataforseo.com/v3/appendix/user_data',
    ]) {
      expect(assertAllowedRequest(url, undefined, API_BASE).href).toBe(url);
    }
    for (const url of [
      'http://api.openai.com/v1/models',
      'https://api.openai.com:8443/v1/models',
      'https://user:pass@api.openai.com/v1/models',
      'https://evil.example/v1/models',
      'https://api.openai.com.evil.example/v1',
      'not a url',
    ]) {
      expect(() => assertAllowedRequest(url, undefined, API_BASE)).toThrow(NetworkGuardError);
    }
  });

  it('refuses to send credentials to our own API', () => {
    const withKey = { headers: { Authorization: 'Bearer sk-secret-123456' } };
    expect(() => assertAllowedRequest(`${API_BASE}/api/config`, withKey, API_BASE)).toThrow(
      expect.objectContaining({ reason: 'credential_to_own_api' }),
    );
    expect(() =>
      assertAllowedRequest(
        'http://api.example.test:8787/x',
        { headers: { 'X-Api-Key': 'k' } },
        API_BASE,
      ),
    ).toThrow(expect.objectContaining({ reason: 'credential_to_own_api' }));
    expect(() => assertAllowedRequest(`${API_BASE}/api/config`, {}, API_BASE)).toThrow(
      expect.objectContaining({ reason: 'host_not_allowed' }),
    );
  });

  it('checks the optional host permission before any request', async () => {
    const { fetchProvider, requests, hasHostPermission } = setup(undefined, false);
    await expect(fetchProvider('https://api.openai.com/v1/models')).rejects.toMatchObject({
      code: 'permission_required',
    });
    expect(hasHostPermission).toHaveBeenCalledWith('https://api.openai.com/*');
    expect(requests).toHaveLength(0);
  });

  it('never follows redirects and sends no cookies or referrer', async () => {
    const { fetchProvider, requests } = setup(() => jsonResponse({ ok: 1 }));
    await expect(fetchProvider('https://api.openai.com/v1/models')).resolves.toEqual({
      status: 200,
      body: { ok: 1 },
    });
    expect(requests[0]?.init).toMatchObject({
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    });
  });

  it('maps network failures, timeouts and non-JSON bodies', async () => {
    const failing = setup(() => {
      throw new TypeError('Failed to fetch');
    });
    await expect(failing.fetchProvider('https://api.openai.com/v1/models')).rejects.toMatchObject({
      code: 'network',
    });

    const hanging = setup(
      (req) =>
        new Promise<Response>((_resolve, reject) => {
          req.init.signal?.addEventListener('abort', () =>
            reject(new DOMException('', 'AbortError')),
          );
        }),
    );
    await expect(
      hanging.fetchProvider('https://api.openai.com/v1/models', { timeoutMs: 5 }),
    ).rejects.toMatchObject({ code: 'timeout' });

    const html = setup(() => new Response('<html>oops</html>', { status: 502 }));
    await expect(html.fetchProvider('https://api.openai.com/v1/models')).resolves.toEqual({
      status: 502,
      body: null,
    });
  });
});

/** A body that never ends: `chunkBytes` per read, counting reads and the cancel. */
function endlessBody(chunkBytes: number) {
  const seen = { pulls: 0, cancelled: false };
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        seen.pulls++;
        controller.enqueue(new Uint8Array(chunkBytes).fill(0x20));
      },
      cancel() {
        seen.cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { body, seen };
}

describe('response size cap', () => {
  it('stops the download once the body is past the cap', async () => {
    const { body, seen } = endlessBody(1024);
    await expect(readBodyCapped(new Response(body), 10 * 1024)).resolves.toBeNull();
    expect(seen.cancelled).toBe(true);
    expect(seen.pulls).toBeLessThanOrEqual(12);
  });

  it('reads a body up to the cap, multi-byte characters split across chunks included', async () => {
    const bytes = new TextEncoder().encode('{"name":"Padaria São João ☕"}');
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const b of bytes) controller.enqueue(Uint8Array.of(b));
        controller.close();
      },
    });
    await expect(readBodyCapped(new Response(body), bytes.length)).resolves.toBe(
      '{"name":"Padaria São João ☕"}',
    );
    await expect(readBodyCapped(new Response(null, { status: 204 }), 10)).resolves.toBe('');
  });

  it('refuses an oversized provider response without reading all of it', async () => {
    const { body, seen } = endlessBody(1024 * 1024);
    const { fetchProvider } = setup(() => new Response(body, { status: 200 }));
    await expect(fetchProvider('https://api.openai.com/v1/models')).rejects.toMatchObject({
      code: 'bad_response',
      status: 200,
    });
    expect(seen.cancelled).toBe(true);
    expect(seen.pulls).toBeLessThanOrEqual(MAX_BODY_BYTES / (1024 * 1024) + 2);
  });
});

describe('redact', () => {
  it('removes keys, auth headers and given secrets', () => {
    const out = redact(
      'Incorrect API key provided: sk-proj-abc***xyz. Bearer abc.def pw=hunter22',
      ['hunter22'],
    );
    expect(out).not.toContain('sk-proj');
    expect(out).not.toContain('abc.def');
    expect(out).not.toContain('hunter22');
    expect(redact('x'.repeat(500)).length).toBeLessThanOrEqual(201);
  });

  it('is what ProviderError details are made of', () => {
    expect(new ProviderError('unauthorized', 'HTTP 401').message).toBe('unauthorized');
  });
});

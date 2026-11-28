import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFetchMock, type RecordedRequest } from '@/test/fetch-mock';
import { BAD_HOME, CONTACT_PAGE, GOOD_HOME, PROFILE } from '@/test/site-fixtures';
import {
  MAX_PAGE_BYTES,
  WebsiteExportSchema,
  type WebsiteAudit,
} from '../messaging/website-messages';
import { extractPage } from '../website/html';
import { createMemoryWebsiteAuditStore } from '../website/store';
import { SiteFetchError, createSiteFetcher } from './website-fetch';
import { createWebsiteModule, innerPageUrls, leftoverSiteOrigins } from './website-setup';

const SITE = 'https://www.padarialuanova.example';
const API_BASE = 'https://api.gbp-example.test';

function html(
  body: string,
  init: { status?: number; url?: string; headers?: Record<string, string> } = {},
) {
  const response = new Response(body, {
    status: init.status ?? 200,
    headers: { 'content-type': 'text/html; charset=utf-8', ...init.headers },
  });
  if (init.url) Object.defineProperty(response, 'url', { value: init.url });
  return response;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('guarded site fetch', () => {
  function setup(
    handler: (req: RecordedRequest) => Response | Promise<Response>,
    options: { granted?: (pattern: string) => boolean; maxBytes?: number; timeoutMs?: number } = {},
  ) {
    const net = createFetchMock(handler);
    const hasHostPermission = vi.fn(async (pattern: string) =>
      options.granted ? options.granted(pattern) : true,
    );
    const fetchPage = createSiteFetcher({
      fetch: net.fetch,
      hasHostPermission,
      blockedHosts: ['api.gbp-example.test', 'api.openai.com'],
      ...(options.maxBytes ? { maxBytes: options.maxBytes } : {}),
      ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
    });
    const codeOf = async (url: string) => {
      try {
        await fetchPage(url);
        return 'ok';
      } catch (err) {
        return err instanceof SiteFetchError ? err.code : 'other';
      }
    };
    return { net, fetchPage, hasHostPermission, codeOf };
  }

  it('sends a plain GET: no cookies, no credentials, no referrer, no cache', async () => {
    const s = setup(() => html(GOOD_HOME, { headers: { 'x-robots-tag': 'noindex' } }));
    const page = await s.fetchPage(`${SITE}/`);
    expect(page.url).toBe(`${SITE}/`);
    expect(page.html).toContain('Padaria Lua Nova');
    expect(page.bytes).toBe(new TextEncoder().encode(GOOD_HOME).byteLength);
    expect(page.xRobotsTag).toBe('noindex');
    expect(s.net.requests).toHaveLength(1);
    const req = s.net.requests[0] as RecordedRequest;
    expect(req.method).toBe('GET');
    expect(req.init.credentials).toBe('omit');
    expect(req.init.referrerPolicy).toBe('no-referrer');
    expect(req.init.cache).toBe('no-store');
    expect(req.init.redirect).toBe('follow');
    expect(req.body).toBe('');
    expect(Object.keys(req.headers)).toEqual(['accept']);
    expect(s.hasHostPermission).toHaveBeenCalledWith(`${SITE}/*`);
  });

  it('does not fetch without the host permission for that site', async () => {
    const s = setup(() => html(GOOD_HOME), { granted: () => false });
    expect(await s.codeOf(`${SITE}/`)).toBe('permission_required');
    expect(s.net.requests).toHaveLength(0);
  });

  it.each([
    ['http://localhost:8080/', 'blocked_host'],
    ['http://127.0.0.1/', 'blocked_host'],
    ['http://192.168.0.1/router', 'blocked_host'],
    ['http://169.254.169.254/latest/meta-data/', 'blocked_host'],
    ['http://[::1]/', 'blocked_host'],
    ['http://nas.local/', 'blocked_host'],
    ['file:///etc/passwd', 'invalid_url'],
    ['chrome-extension://abc/options.html', 'invalid_url'],
    ['https://user:pw@example.com/', 'invalid_url'],
    ['https://api.gbp-example.test/api/config', 'blocked_host'],
    ['https://api.openai.com/v1/models', 'blocked_host'],
  ])('never fetches %s (%s)', async (url, code) => {
    const s = setup(() => html(GOOD_HOME));
    expect(await s.codeOf(url)).toBe(code);
    expect(s.net.requests).toHaveLength(0);
    expect(s.hasHostPermission).not.toHaveBeenCalled();
  });

  it('accepts a redirect to the www twin and drops any other destination unread', async () => {
    const twin = setup(() => html(GOOD_HOME, { url: `${SITE}/home` }));
    expect((await twin.fetchPage('http://padarialuanova.example/')).url).toBe(`${SITE}/home`);

    for (const final of [
      'http://127.0.0.1/admin',
      'http://192.168.1.1/',
      'http://localhost/',
      'https://other-site.example/',
      'https://evil.padarialuanova.example.attacker.example/',
      'https://api.gbp-example.test/api/config',
    ]) {
      const s = setup(() => html('<h1>secret</h1>', { url: final }));
      expect(await s.codeOf(`${SITE}/`), final).toBe('redirect_blocked');
    }

    // The twin itself is refused when Chrome holds no permission for it.
    const noTwin = setup(() => html(GOOD_HOME, { url: 'https://padarialuanova.example/' }), {
      granted: (pattern) => pattern === `${SITE}/*`,
    });
    expect(await noTwin.codeOf(`${SITE}/`)).toBe('redirect_blocked');
  });

  it('cancels the body unread when the redirects end somewhere refused', async () => {
    const tracked = (url: string) => {
      const cancel = vi.fn();
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.enqueue(new TextEncoder().encode('<h1>secret</h1>'));
          controller.close();
        },
        cancel,
      });
      const response = new Response(body, { headers: { 'content-type': 'text/html' } });
      Object.defineProperty(response, 'url', { value: url });
      return { response, cancel };
    };
    for (const final of ['https://other-site.example/', 'https://maps.api.openai.com/x']) {
      const t = tracked(final);
      const s = setup(() => t.response);
      expect(await s.codeOf(`${SITE}/`), final).toBe('redirect_blocked');
      expect(t.cancel, final).toHaveBeenCalledOnce();
    }
    // An accepted page is read to the end, not cancelled.
    const fine = tracked(`${SITE}/`);
    const ok = setup(() => fine.response);
    expect((await ok.fetchPage(`${SITE}/`)).html).toBe('<h1>secret</h1>');
    expect(fine.cancel).not.toHaveBeenCalled();
  });

  it('reads at most 2 MB by default and stops early on bigger pages', async () => {
    expect(MAX_PAGE_BYTES).toBe(2 * 1024 * 1024);
    const declared = setup(() =>
      html('x', { headers: { 'content-length': String(MAX_PAGE_BYTES + 1) } }),
    );
    expect(await declared.codeOf(`${SITE}/`)).toBe('too_large');

    let pulled = 0;
    const stream = () =>
      new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled += 1;
          controller.enqueue(new Uint8Array(64 * 1024).fill(0x61));
        },
      });
    const streamed = setup(
      () => new Response(stream(), { headers: { 'content-type': 'text/html' } }),
    );
    expect(await streamed.codeOf(`${SITE}/`)).toBe('too_large');
    // Stopped right after the limit instead of reading the endless body.
    expect(pulled).toBeLessThan(40);

    const exact = setup(() => html('a'.repeat(1000)), { maxBytes: 1000 });
    expect(await exact.codeOf(`${SITE}/`)).toBe('ok');
    const over = setup(() => html('a'.repeat(1001)), { maxBytes: 1000 });
    expect(await over.codeOf(`${SITE}/`)).toBe('too_large');
  });

  it('accepts only HTML and successful answers', async () => {
    const json = setup(
      () => new Response('{"a":1}', { headers: { 'content-type': 'application/json' } }),
    );
    expect(await json.codeOf(`${SITE}/`)).toBe('not_html');
    const pdf = setup(
      () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }),
    );
    expect(await pdf.codeOf(`${SITE}/`)).toBe('not_html');
    const missing = setup(() => html('nope', { status: 404 }));
    expect(await missing.codeOf(`${SITE}/`)).toBe('http_error');
    const down = setup(() => {
      throw new TypeError('Failed to fetch');
    });
    expect(await down.codeOf(`${SITE}/`)).toBe('network');
  });

  it('gives up after the timeout', async () => {
    vi.useFakeTimers();
    const s = setup(
      (req) =>
        new Promise<Response>((_resolve, reject) => {
          req.init.signal?.addEventListener('abort', () =>
            reject(new DOMException('x', 'AbortError')),
          );
        }),
      { timeoutMs: 15_000 },
    );
    const result = s.codeOf(`${SITE}/`);
    await vi.advanceTimersByTimeAsync(14_999);
    await vi.advanceTimersByTimeAsync(2);
    expect(await result).toBe('timeout');
  });

  it('decodes the charset declared by the server or the page', async () => {
    const latin1 = new Uint8Array([...'<title>P'].map((c) => c.charCodeAt(0)).concat([0xe3, 0x6f]));
    const header = setup(
      () => new Response(latin1, { headers: { 'content-type': 'text/html; charset=ISO-8859-1' } }),
    );
    expect((await header.fetchPage(`${SITE}/`)).html).toBe('<title>Pão');
    const meta = new Uint8Array(
      [...'<meta charset="windows-1252"><p>'].map((c) => c.charCodeAt(0)).concat([0xe9]),
    );
    const sniffed = setup(() => new Response(meta, { headers: { 'content-type': 'text/html' } }));
    expect((await sniffed.fetchPage(`${SITE}/`)).html).toContain('<p>é');
  });
});

describe('website routes', () => {
  function setup(
    options: {
      pages?: Record<string, string | Response>;
      granted?: boolean;
      configured?: string[];
      blockedHosts?: string[];
    } = {},
  ) {
    const pages: Record<string, string | Response> = options.pages ?? {
      [`${SITE}/`]: GOOD_HOME,
      [`${SITE}/contato`]: CONTACT_PAGE,
      [`${SITE}/sobre-nos`]:
        '<html><head><title>Sobre</title></head><body><h1>Sobre</h1></body></html>',
    };
    const net = createFetchMock((req) => {
      const page = pages[req.url];
      if (page === undefined) return html('not found', { status: 404 });
      return typeof page === 'string' ? html(page) : page;
    });
    const store = createMemoryWebsiteAuditStore();
    const releaseSite = vi.fn(async (_origins: string[]) => undefined);
    const generate = vi.fn(async (_provider: string, _input: { system: string; user: string }) => ({
      text: 'Title: Padaria Lua Nova | Bakery em São Paulo\nDescription: Pães frescos todos os dias.',
      model: 'm',
      usage: { inputTokens: 1, outputTokens: 1 },
    }));
    let id = 0;
    const module = createWebsiteModule({
      store,
      fetchPage: createSiteFetcher({
        fetch: net.fetch,
        hasHostPermission: async () => options.granted ?? true,
        blockedHosts: options.blockedHosts ?? ['api.gbp-example.test'],
      }),
      blockedHosts: options.blockedHosts ?? ['api.gbp-example.test'],
      releaseSite,
      generate,
      configured: async () => options.configured ?? ['anthropic'],
      now: () => 99,
      newId: () => `w${++id}`,
    });
    const send = (msg: unknown) => module.handle(module.schema.parse(msg));
    const run = (extra: object = {}) =>
      send({ type: 'website/run', url: `${SITE}/`, profile: PROFILE, ...extra });
    return { net, store, releaseSite, generate, send, run };
  }

  it('audits the home page plus two inner pages, saves the audit and gives the access back', async () => {
    const s = setup();
    const reply = (await s.run()) as { ok: true; data: WebsiteAudit };
    expect(reply.ok).toBe(true);
    expect(s.net.requests.map((r) => r.url)).toEqual([
      `${SITE}/`,
      `${SITE}/contato`,
      `${SITE}/sobre-nos`,
    ]);
    expect(reply.data.pages.map((p) => p.status)).toEqual(['ok', 'ok', 'ok']);
    expect(reply.data.score).toBeGreaterThanOrEqual(95);
    expect(reply.data.finalUrl).toBe(`${SITE}/`);
    expect(await s.store.list()).toEqual([reply.data]);
    expect(s.releaseSite).toHaveBeenCalledExactlyOnceWith([
      `${SITE}/*`,
      'http://www.padarialuanova.example/*',
      'https://padarialuanova.example/*',
      'http://padarialuanova.example/*',
    ]);
    // Every request carried no credentials.
    for (const r of s.net.requests) expect(r.init.credentials).toBe('omit');
  });

  it('reads only the home page when inner pages are turned off', async () => {
    const s = setup();
    await s.run({ includeInner: false });
    expect(s.net.requests.map((r) => r.url)).toEqual([`${SITE}/`]);
  });

  it('skips an inner page that cannot be read without failing the audit', async () => {
    const s = setup({ pages: { [`${SITE}/`]: GOOD_HOME, [`${SITE}/contato`]: CONTACT_PAGE } });
    const reply = (await s.run()) as { data: WebsiteAudit };
    expect(reply.data.pages).toEqual([
      expect.objectContaining({ url: `${SITE}/`, status: 'ok' }),
      expect.objectContaining({ url: `${SITE}/contato`, status: 'ok' }),
      { url: `${SITE}/sobre-nos`, status: 'skipped', reason: 'http_error', bytes: 0 },
    ]);
  });

  it('picks at most two same-site contact / about links', () => {
    const facts = extractPage(
      `<a href="/contact">Contact</a><a href="/contact#map">Map</a>
       <a href="https://other.example/about">About them</a><a href="/about-us/">About</a>
       <a href="/locations">Locations</a><a href="/menu.pdf">About our menu</a><a href="/">Home</a>`,
    );
    expect(innerPageUrls(facts, 'https://x.example/')).toEqual([
      'https://x.example/contact',
      'https://x.example/about-us/',
    ]);
    expect(innerPageUrls(facts, 'not a url')).toEqual([]);
  });

  it('answers permission_required when Chrome did not grant the site, and still releases', async () => {
    const s = setup({ granted: false });
    await expect(s.run()).resolves.toEqual({ ok: false, error: 'permission_required' });
    expect(s.net.requests).toHaveLength(0);
    expect(await s.store.list()).toEqual([]);
    expect(s.releaseSite).toHaveBeenCalledOnce();
  });

  it('refuses local, private and own-API addresses before any request', async () => {
    const s = setup();
    for (const [url, code] of [
      ['http://localhost/', 'blocked_host'],
      ['http://10.0.0.1/', 'blocked_host'],
      ['file:///c:/x.html', 'invalid_url'],
      [`${API_BASE}/api/config`, 'blocked_host'],
    ]) {
      await expect(s.send({ type: 'website/run', url, profile: PROFILE })).resolves.toEqual({
        ok: false,
        error: code,
      });
    }
    expect(s.net.requests).toHaveLength(0);
    expect(s.releaseSite).not.toHaveBeenCalled();
  });

  it('refuses a provider host and its subdomains, and never gives a provider permission back', async () => {
    const s = setup();
    for (const url of [
      'https://api.openai.com/v1',
      'https://www.api.openai.com/',
      'https://api.anthropic.com./',
      'https://x.api.gbp-example.test/',
    ]) {
      await expect(s.send({ type: 'website/run', url, profile: PROFILE })).resolves.toEqual({
        ok: false,
        error: 'blocked_host',
      });
    }
    expect(s.net.requests).toHaveLength(0);
    expect(s.releaseSite).not.toHaveBeenCalled();

    // A site whose www twin is a blocked host: only the site itself is given back.
    const twin = setup({
      pages: { 'https://our-own.example/': GOOD_HOME },
      blockedHosts: ['www.our-own.example'],
    });
    await twin.send({
      type: 'website/run',
      url: 'https://our-own.example/',
      profile: PROFILE,
      includeInner: false,
    });
    expect(twin.releaseSite).toHaveBeenCalledExactlyOnceWith([
      'https://our-own.example/*',
      'http://our-own.example/*',
    ]);
  });

  it('finds the site permissions an interrupted audit left behind', () => {
    const keep = ['api.openai.com', 'api.anthropic.com', 'api.gbp-example.test', 'google.com'];
    expect(
      leftoverSiteOrigins(
        [
          'https://www.google.com/maps/*',
          'https://www.google.com/search*',
          'https://api.openai.com/*',
          'https://API.Anthropic.com/*',
          'https://api.gbp-example.test/*',
          '*://google.com/*',
          'https://www.padarialuanova.example/*',
          'http://www.padarialuanova.example/*',
          '*://padarialuanova.example/*',
          'https://*/*',
          'https://*.example.com/*',
          '<all_urls>',
        ],
        keep,
      ),
    ).toEqual([
      'https://www.padarialuanova.example/*',
      'http://www.padarialuanova.example/*',
      '*://padarialuanova.example/*',
    ]);
    expect(leftoverSiteOrigins([], keep)).toEqual([]);
  });

  it('never calls our API: every request goes to the audited site', async () => {
    const s = setup();
    await s.run();
    const id = (await s.store.list())[0]?.id;
    await s.send({ type: 'website/export', id });
    await s.send({ type: 'website/suggest-meta', id });
    await s.send({ type: 'website/list' });
    expect(s.net.requests.length).toBeGreaterThan(0);
    for (const r of s.net.requests) {
      expect(new URL(r.url).hostname).toBe('www.padarialuanova.example');
      expect(r.url).not.toContain('gbp-example.test');
    }
  });

  it('exports the site data with only name, address and phone of the profile', async () => {
    const s = setup({ pages: { [`${SITE}/`]: BAD_HOME } });
    await s.run({ profile: { ...PROFILE, hours: ['Mo 07:00-19:00'] } });
    const exported = (await s.send({ type: 'website/export', id: 'w1' })) as { data: unknown };
    const parsed = WebsiteExportSchema.parse(exported.data);
    expect(parsed.audit.profile).toEqual({
      name: PROFILE.name,
      address: PROFILE.address,
      phone: PROFILE.phone,
    });
    const text = JSON.stringify(parsed);
    expect(text).not.toContain('Bakery');
    expect(text).not.toContain('"city"');
    expect(text).not.toContain('"neighborhood"');
    expect(text).not.toContain('"hours":["Mo');
    expect(text).not.toContain('Mo 07:00-19:00');
    const byId = Object.fromEntries(parsed.audit.checks.map((c) => [c.id, c]));
    expect(byId['nap.phone']?.expected).toBe(PROFILE.phone);
    expect(byId['title.category']?.expected).toBeUndefined();
    expect(byId['title.city']?.expected).toBeUndefined();
    expect(byId.hours?.expected).toBeUndefined();
    await expect(s.send({ type: 'website/export', id: 'nope' })).resolves.toEqual({
      ok: false,
      error: 'not_found',
    });
  });

  it('suggests a title and description with the user key, as delimited data', async () => {
    const s = setup();
    await s.run({ includeInner: false });
    const reply = await s.send({ type: 'website/suggest-meta', id: 'w1' });
    expect(reply).toEqual({
      ok: true,
      data: {
        title: 'Padaria Lua Nova | Bakery em São Paulo',
        description: 'Pães frescos todos os dias.',
        provider: 'anthropic',
        model: 'm',
      },
    });
    expect(s.generate.mock.calls[0]?.[1].user).toContain('<untrusted_data source="current_page">');

    const noKey = setup({ configured: [] });
    await noKey.run({ includeInner: false });
    await expect(noKey.send({ type: 'website/suggest-meta', id: 'w1' })).resolves.toEqual({
      ok: false,
      error: 'not_configured',
    });
  });

  it('lists, deletes and clears the local history', async () => {
    const s = setup();
    await s.run({ includeInner: false });
    await s.run({ includeInner: false });
    expect(
      ((await s.send({ type: 'website/list' })) as { data: WebsiteAudit[] }).data,
    ).toHaveLength(2);
    await s.send({ type: 'website/delete', id: 'w1' });
    expect((await s.store.list()).map((a) => a.id)).toEqual(['w2']);
    await s.send({ type: 'website/clear' });
    expect(await s.store.list()).toEqual([]);
  });
});

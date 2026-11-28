import { DEFAULT_PARSER_MAP } from '@gbp/maps-parser';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TEST_EXTENSION_ORIGIN,
  TEST_RUNTIME_ID,
  contentSender,
  createStorageArea,
  extensionPageSender,
} from '@/test/chrome-mock';
import { createFetchMock, jsonResponse, type RecordedRequest } from '@/test/fetch-mock';
import { providerOriginPattern, type ProviderId } from '../byok/provider-meta';
import { VaultRequestSchema, type VaultRequest } from '../messaging/vault-messages';
import { createDexieKeyStore, VAULT_SESSION_KEY } from '../vault';
import { KEEP_ALIVE_MS } from './byok';
import { createByokBackground } from './byok-setup';
import { createParserMapProvider } from './parser-map-cache';
import { createBackground } from './router';

const API_BASE = 'https://api.gbp-example.test';
const OPENAI_KEY = 'sk-proj-test-openai-0123456789abcdef';
const ANTHROPIC_KEY = 'sk-ant-api03-test-0123456789abcdef';
const DFS = { login: 'owner@example.com', password: 'dfs-pass-987654' };
const SECRETS = [OPENAI_KEY, ANTHROPIC_KEY, DFS.login, DFS.password];
const DFS_BASIC = btoa(`${DFS.login}:${DFS.password}`);

const SAVES: VaultRequest[] = [
  { type: 'vault/save', entry: { provider: 'openai', secret: { apiKey: OPENAI_KEY } } },
  { type: 'vault/save', entry: { provider: 'anthropic', secret: { apiKey: ANTHROPIC_KEY } } },
  { type: 'vault/save', entry: { provider: 'dataforseo', secret: DFS } },
];

/** Answers like the real providers (and our API for /api/config). */
function providerHandler(req: RecordedRequest): Response {
  const url = new URL(req.url);
  if (url.origin === API_BASE) return jsonResponse({ parserMap: DEFAULT_PARSER_MAP });
  if (url.hostname === 'api.dataforseo.com') {
    return jsonResponse({
      status_code: 20000,
      cost: 0,
      tasks: [{ id: 't', status_code: 20000, result: [{ money: { balance: 4.2 } }] }],
    });
  }
  if (url.pathname === '/v1/models') return jsonResponse({ data: [] });
  if (url.pathname === '/v1/chat/completions') {
    return jsonResponse({ model: 'gpt-4o-mini', choices: [{ message: { content: 'ok' } }] });
  }
  if (url.pathname === '/v1/messages') {
    return jsonResponse({ model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'ok' }] });
  }
  return jsonResponse({}, 404);
}

function setup(
  options: {
    granted?: ProviderId[] | 'all';
    handler?: (req: RecordedRequest) => Response | Promise<Response>;
    sessionTrusted?: Promise<void>;
    keepAlive?: () => void;
  } = {},
) {
  const granted = options.granted ?? 'all';
  const local = createStorageArea();
  const session = createStorageArea();
  const sync = createStorageArea();
  const net = createFetchMock(options.handler ?? providerHandler);
  const hasHostPermission = vi.fn(
    async (pattern: string) =>
      granted === 'all' || granted.some((p) => providerOriginPattern(p) === pattern),
  );
  const byokBg = createByokBackground({
    local,
    session,
    sessionTrusted: options.sessionTrusted ?? Promise.resolve(),
    keys: createDexieKeyStore({ indexedDB: new IDBFactory(), IDBKeyRange }),
    fetch: net.fetch,
    apiBase: API_BASE,
    hasHostPermission,
    now: () => 5_000,
    ...(options.keepAlive ? { keepAlive: options.keepAlive } : {}),
  });
  const handleVault = vi.fn(byokBg.handleVault);
  const getParserMap = createParserMapProvider({
    local,
    fetch: net.fetch as unknown as typeof fetch,
    apiBase: API_BASE,
    now: () => 5_000,
  });
  const bg = createBackground({
    runtimeId: TEST_RUNTIME_ID,
    extensionOrigin: TEST_EXTENSION_ORIGIN,
    session,
    sync,
    now: () => 5_000,
    getParserMap,
    sendToTab: async () => undefined,
    setBadge: () => undefined,
    openSidePanel: () => undefined,
    handleVault,
  });
  const fromOptions = (msg: unknown) => bg.handleMessage(msg, extensionPageSender('/options.html'));
  return { ...byokBg, bg, local, session, net, handleVault, hasHostPermission, fromOptions };
}

/** One valid message of every vault route. */
const EVERY_VAULT_ROUTE: VaultRequest[] = [
  { type: 'vault/status' },
  ...SAVES,
  { type: 'vault/test', provider: 'openai' },
  { type: 'vault/delete', provider: 'openai' },
  { type: 'vault/pin-enable', pin: '12345678' },
  { type: 'vault/pin-change', currentPin: '12345678', newPin: '56781234' },
  { type: 'vault/pin-disable', pin: '12345678' },
  { type: 'vault/unlock', pin: '12345678' },
  { type: 'vault/lock' },
  { type: 'vault/wipe' },
];

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('vault routes: isolation', () => {
  it('covers every vault message type in this test', () => {
    const types = new Set(EVERY_VAULT_ROUTE.map((m) => m.type));
    expect([...types].sort()).toEqual(
      VaultRequestSchema.options.map((o) => o.shape.type.value).sort(),
    );
  });

  it('rejects every vault route coming from a content script', async () => {
    const { bg, handleVault, local } = setup();
    await bg.handleMessage(SAVES[0], extensionPageSender('/options.html'));
    handleVault.mockClear();
    for (const msg of EVERY_VAULT_ROUTE) {
      await expect(bg.handleMessage(msg, contentSender())).resolves.toEqual({
        ok: false,
        error: 'invalid_message',
      });
      // Also from a subframe or a search page.
      expect(bg.handleMessage(msg, contentSender(undefined, 7, { frameId: 3 }))).toBeNull();
      await expect(
        bg.handleMessage(msg, contentSender('https://www.google.com/search?q=x&tbm=lcl')),
      ).resolves.toMatchObject({ ok: false });
    }
    expect(handleVault).not.toHaveBeenCalled();
    // The secret is still there: nothing was deleted or wiped.
    expect(local.data.has('vault:secret:openai')).toBe(true);
  });

  it('ignores vault routes from other extensions and web pages', () => {
    const { bg, handleVault } = setup();
    for (const msg of EVERY_VAULT_ROUTE) {
      expect(
        bg.handleMessage(msg, { id: 'another-extension-id', url: 'chrome-extension://x/' }),
      ).toBeNull();
      expect(
        bg.handleMessage(msg, { id: TEST_RUNTIME_ID, url: 'https://evil.example/' }),
      ).toBeNull();
    }
    expect(handleVault).not.toHaveBeenCalled();
  });

  it('never returns a secret to the page', async () => {
    const { fromOptions } = setup();
    const replies = [];
    for (const msg of SAVES) replies.push(await fromOptions(msg));
    replies.push(await fromOptions({ type: 'vault/status' }));
    replies.push(await fromOptions({ type: 'vault/test', provider: 'dataforseo' }));
    const text = JSON.stringify(replies);
    for (const s of SECRETS) expect(text).not.toContain(s);
    expect(replies.at(-2)).toEqual({
      ok: true,
      data: {
        pinEnabled: false,
        locked: false,
        failedAttempts: 0,
        lockedOutUntil: null,
        configured: [
          { provider: 'openai', updatedAt: 5_000 },
          { provider: 'anthropic', updatedAt: 5_000 },
          { provider: 'dataforseo', updatedAt: 5_000 },
        ],
      },
    });
    expect(replies.at(-1)).toEqual({ ok: true, data: { status: 'ok', balanceUsd: 4.2 } });
  });

  it('rejects malformed vault messages', async () => {
    const { fromOptions, handleVault } = setup();
    await expect(
      fromOptions({ type: 'vault/save', entry: { provider: 'openai', secret: { apiKey: 1 } } }),
    ).resolves.toEqual({ ok: false, error: 'invalid_message' });
    await expect(fromOptions({ type: 'vault/get-secret', provider: 'openai' })).resolves.toEqual({
      ok: false,
      error: 'invalid_message',
    });
    expect(handleVault).not.toHaveBeenCalled();
  });
});

describe('vault routes: permissions and errors', () => {
  it('answers permission_required without touching the network', async () => {
    const { fromOptions, net, local } = setup({ granted: ['openai'] });
    await expect(fromOptions(SAVES[2])).resolves.toEqual({
      ok: false,
      error: 'permission_required',
    });
    expect(local.data.has('vault:secret:dataforseo')).toBe(false);
    await expect(fromOptions(SAVES[0])).resolves.toMatchObject({ ok: true });
    await expect(fromOptions({ type: 'vault/test', provider: 'anthropic' })).resolves.toEqual({
      ok: false,
      error: 'permission_required',
    });
    expect(net.requests).toHaveLength(0);
  });

  it('re-checks the permission at request time (revoked after saving)', async () => {
    const { fromOptions, net, hasHostPermission } = setup();
    await fromOptions(SAVES[0]);
    hasHostPermission.mockResolvedValue(false);
    await expect(fromOptions({ type: 'vault/test', provider: 'openai' })).resolves.toEqual({
      ok: false,
      error: 'permission_required',
    });
    expect(net.requests).toHaveLength(0);
  });

  it('reports not_configured and provider errors as results', async () => {
    const { fromOptions } = setup({
      handler: () =>
        jsonResponse({ status_code: 40207, status_message: 'IP not whitelisted', tasks: [] }),
    });
    await expect(fromOptions({ type: 'vault/test', provider: 'dataforseo' })).resolves.toEqual({
      ok: false,
      error: 'not_configured',
    });
    await fromOptions(SAVES[2]);
    await expect(fromOptions({ type: 'vault/test', provider: 'dataforseo' })).resolves.toEqual({
      ok: true,
      data: { status: 'error', code: 'ip_not_whitelisted', detail: '40207: IP not whitelisted' },
    });
  });

  it('locks, refuses wrong PINs and unlocks through the routes', async () => {
    const { fromOptions, session } = setup();
    await fromOptions(SAVES[0]);
    await expect(fromOptions({ type: 'vault/pin-enable', pin: '12345678' })).resolves.toMatchObject(
      {
        ok: true,
        data: { pinEnabled: true, locked: false },
      },
    );
    session.data.delete(VAULT_SESSION_KEY); // Browser restarted.
    await expect(fromOptions({ type: 'vault/test', provider: 'openai' })).resolves.toEqual({
      ok: false,
      error: 'vault_locked',
    });
    await expect(fromOptions({ type: 'vault/unlock', pin: '9999' })).resolves.toEqual({
      ok: false,
      error: 'pin_invalid',
    });
    await expect(fromOptions({ type: 'vault/unlock', pin: '12345678' })).resolves.toMatchObject({
      ok: true,
      data: { locked: false },
    });
    await expect(fromOptions({ type: 'vault/test', provider: 'openai' })).resolves.toEqual({
      ok: true,
      data: { status: 'ok' },
    });
  });

  it('writes nothing to session storage unless it is confirmed trusted-only', async () => {
    const sessionTrusted = Promise.reject(new Error('unsupported'));
    sessionTrusted.catch(() => undefined);
    const { fromOptions, session } = setup({ sessionTrusted });
    await expect(fromOptions({ type: 'vault/pin-enable', pin: '12345678' })).resolves.toEqual({
      ok: false,
      error: 'internal_error',
    });
    expect(session.data.has(VAULT_SESSION_KEY)).toBe(false);
  });
});

describe('network guard (integration)', () => {
  it('never sends a key or Basic auth to our API during save, test and generate', async () => {
    const { fromOptions, net, bg, byok } = setup();
    // Our API is called for the parser map before, between and after BYOK work.
    await bg.handleMessage({ type: 'config/get-parser-map' }, contentSender());
    for (const msg of SAVES) await fromOptions(msg);
    for (const provider of ['openai', 'anthropic', 'dataforseo'] as const) {
      await fromOptions({ type: 'vault/test', provider });
    }
    await byok.generate('openai', { system: 'S', user: 'U' });
    await byok.generate('anthropic', { system: 'S', user: 'U' });
    await (await byok.dataForSeo()).userData();
    await fromOptions({ type: 'vault/pin-enable', pin: '12345678' });
    await fromOptions({ type: 'vault/test', provider: 'openai' });

    const ours = net.requests.filter((r) => new URL(r.url).hostname === new URL(API_BASE).hostname);
    const providers = net.requests.filter((r) => !ours.includes(r));
    expect(ours.length).toBeGreaterThan(0);
    // 3 tests + 2 generate + 1 balance + 1 test after enabling the PIN.
    expect(providers.length).toBe(7);
    for (const req of ours) {
      const dump = JSON.stringify(req.headers) + req.url + req.body;
      expect(req.headers.authorization).toBeUndefined();
      expect(req.headers['x-api-key']).toBeUndefined();
      for (const s of [...SECRETS, DFS_BASIC]) expect(dump).not.toContain(s);
    }
    // Keys only ever go to their own provider.
    for (const req of providers) {
      const host = new URL(req.url).hostname;
      expect(['api.openai.com', 'api.anthropic.com', 'api.dataforseo.com']).toContain(host);
      const dump = JSON.stringify(req.headers) + req.url + req.body;
      if (host !== 'api.openai.com') expect(dump).not.toContain(OPENAI_KEY);
      if (host !== 'api.anthropic.com') expect(dump).not.toContain(ANTHROPIC_KEY);
      if (host !== 'api.dataforseo.com') expect(dump).not.toContain(DFS_BASIC);
      expect(req.init).toMatchObject({ redirect: 'error', credentials: 'omit' });
    }
  });

  it('logs nothing containing a key, even when calls fail', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined),
    );
    const failures = [
      () => jsonResponse({ error: { message: `Incorrect API key provided: ${OPENAI_KEY}` } }, 401),
      () => jsonResponse({ status_code: 40100, status_message: `bad ${DFS.password}` }, 401),
      () => {
        throw new TypeError(`network down ${ANTHROPIC_KEY}`);
      },
      providerHandler,
    ];
    const replies: unknown[] = [];
    for (const handler of failures) {
      const { fromOptions, byok } = setup({ handler });
      for (const msg of SAVES) replies.push(await fromOptions(msg));
      for (const provider of ['openai', 'anthropic', 'dataforseo'] as const) {
        replies.push(await fromOptions({ type: 'vault/test', provider }));
      }
      replies.push(await byok.generate('anthropic', { system: '', user: 'U' }).catch((e) => e));
      await fromOptions({ type: 'vault/pin-enable', pin: '12345678' });
      replies.push(await fromOptions({ type: 'vault/unlock', pin: '0000' }));
    }
    const logged = JSON.stringify(spies.flatMap((s) => s.mock.calls));
    for (const s of [...SECRETS, DFS_BASIC]) {
      expect(logged).not.toContain(s);
      expect(JSON.stringify(replies)).not.toContain(s);
    }
  });
});

describe('LLM calls keep the service worker awake', () => {
  /** A provider that answers only when told to. */
  function slowProvider() {
    let answer!: (res: Response) => void;
    let reached!: () => void;
    const waiting = new Promise<void>((resolve) => (reached = resolve));
    const handler = (req: RecordedRequest): Response | Promise<Response> => {
      const path = new URL(req.url).pathname;
      if (path !== '/v1/chat/completions' && path !== '/v1/messages') return providerHandler(req);
      reached();
      return new Promise<Response>((resolve) => (answer = resolve));
    };
    return { handler, waiting, answer: (res: Response) => answer(res) };
  }

  it.each(['openai', 'anthropic'] as const)(
    'pings every 20 s while %s is answering, and stops afterwards',
    async (provider) => {
      const keepAlive = vi.fn();
      const slow = slowProvider();
      const { byok, fromOptions } = setup({ handler: slow.handler, keepAlive });
      for (const msg of SAVES) await fromOptions(msg);
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });

      const pending = byok.generate(provider, { system: 'S', user: 'U' });
      await slow.waiting;
      expect(keepAlive).not.toHaveBeenCalled();
      vi.advanceTimersByTime(KEEP_ALIVE_MS * 3);
      expect(keepAlive).toHaveBeenCalledTimes(3);

      slow.answer(
        providerHandler({
          url: `https://x.test${provider === 'openai' ? '/v1/chat/completions' : '/v1/messages'}`,
        } as RecordedRequest),
      );
      await expect(pending).resolves.toMatchObject({ text: 'ok' });
      vi.advanceTimersByTime(KEEP_ALIVE_MS * 3);
      expect(keepAlive).toHaveBeenCalledTimes(3);
    },
  );

  it('stops pinging when the call fails', async () => {
    const keepAlive = vi.fn();
    const slow = slowProvider();
    const { byok, fromOptions } = setup({ handler: slow.handler, keepAlive });
    for (const msg of SAVES) await fromOptions(msg);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });

    const pending = byok.generate('openai', { system: 'S', user: 'U' });
    await slow.waiting;
    vi.advanceTimersByTime(KEEP_ALIVE_MS);
    slow.answer(jsonResponse({ error: { message: 'down' } }, 503));
    await expect(pending).rejects.toMatchObject({ code: 'provider_unavailable' });
    vi.advanceTimersByTime(KEEP_ALIVE_MS * 3);
    expect(keepAlive).toHaveBeenCalledTimes(1);
  });

  it('does not start a timer when the key is missing', async () => {
    const keepAlive = vi.fn();
    const { byok } = setup({ keepAlive });
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await expect(byok.generate('openai', { system: 'S', user: 'U' })).rejects.toMatchObject({
      code: 'not_configured',
    });
    expect(vi.getTimerCount()).toBe(0);
    expect(keepAlive).not.toHaveBeenCalled();
  });
});

import { DEFAULT_PARSER_MAP } from '@gbp/maps-parser';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import {
  TEST_EXTENSION_ORIGIN,
  TEST_RUNTIME_ID,
  contentSender,
  createStorageArea,
  extensionPageSender,
} from '@/test/chrome-mock';
import { createFetchMock, jsonResponse, type RecordedRequest } from '@/test/fetch-mock';
import { GOOD_HOME, PROFILE } from '@/test/site-fixtures';
import { createMemoryAiHistoryStore } from '../ai/history';
import { createMemoryVisibilityStore } from '../ai/visibility-store';
import { createDexieKeyStore } from '../vault';
import { createMemoryWebsiteAuditStore } from '../website/store';
import { createAiImageModule } from './ai-image-setup';
import { createAiModule } from './ai-setup';
import { createAiVisibilityModule } from './ai-visibility-setup';
import { createByokBackground } from './byok-setup';
import { createPageModules } from './modules';
import { createBackground } from './router';
import { createTeleportModule } from './teleport-setup';
import { createSiteFetcher } from './website-fetch';
import { createWebsiteModule } from './website-setup';

/**
 * The routes added for the extra AI tools, the Website Audit and the
 * multi-point rank check: who may call them, and proof
 * that none of them talks to our own API.
 */

const API_BASE = 'https://api.gbp-example.test';
const SITE = 'https://www.padarialuanova.example';
const PLACE_URL = 'https://www.google.com/maps/place/Padaria+Lua/@-23.56,-46.65,17z';
const OPENAI_KEY = ['sk', 'test', 'parity', '0123456789abcdef'].join('-');
const ANTHROPIC_KEY = ['sk', 'ant', 'test', 'fedcba9876543210'].join('-');
const AI_PROFILE = { name: 'Padaria Lua Nova', categories: ['Bakery'] };
const TARGET = { name: 'Padaria Lua Nova', lat: -23.56, lng: -46.65 };

/** One message of every new route (the id-based ones use an id that may not exist). */
const NEW_ROUTES: Array<{ msg: Record<string, unknown> }> = [
  {
    msg: { type: 'ai/generate', params: { kind: 'category_finder', profile: AI_PROFILE } },
  },
  {
    msg: { type: 'ai/generate', params: { kind: 'service_finder', profile: AI_PROFILE } },
  },
  {
    msg: {
      type: 'ai/generate',
      params: { kind: 'social_post', profile: AI_PROFILE, brief: 'New bread' },
    },
  },
  {
    msg: { type: 'ai-image/estimate', params: { profile: AI_PROFILE, topic: 'Fresh bread' } },
  },
  {
    msg: {
      type: 'ai-image/generate',
      params: { profile: AI_PROFILE, topic: 'Fresh bread' },
      confirmedCost: 0.005,
    },
  },
  {
    msg: {
      type: 'ai-visibility/run',
      params: { profileName: 'Padaria Lua Nova', keyword: 'bakery', city: 'São Paulo', runs: 1 },
    },
  },
  { msg: { type: 'ai-visibility/list' } },
  { msg: { type: 'ai-visibility/export' } },
  { msg: { type: 'ai-visibility/delete', id: 'x' } },
  { msg: { type: 'ai-visibility/clear' } },
  {
    msg: { type: 'website/run', url: `${SITE}/`, profile: PROFILE, includeInner: false },
  },
  { msg: { type: 'website/list' } },
  { msg: { type: 'website/export', id: 'x' } },
  { msg: { type: 'website/suggest-meta', id: 'x' } },
  { msg: { type: 'website/delete', id: 'x' } },
  { msg: { type: 'website/clear' } },
  {
    msg: {
      type: 'teleport/start',
      keyword: 'bakery',
      lat: -23.55,
      lng: -46.64,
      zoom: 15,
      target: TARGET,
      tabId: 1,
    },
  },
];

function providerHandler(req: RecordedRequest): Response {
  const url = new URL(req.url);
  if (url.origin === SITE) {
    return new Response(GOOD_HOME, { headers: { 'content-type': 'text/html' } });
  }
  if (url.pathname === '/v1/images/generations') {
    return jsonResponse({ data: [{ b64_json: 'aGVsbG8=' }], output_format: 'jpeg' });
  }
  if (url.pathname === '/v1/chat/completions') {
    return jsonResponse({
      model: 'gpt-4o-mini',
      choices: [
        {
          message: {
            content:
              'Pastry shop :: Cakes\n1. Padaria Lua Nova\nTitle: A title\nDescription: A description.',
          },
        },
      ],
    });
  }
  if (url.pathname === '/v1/messages') {
    return jsonResponse({
      model: 'claude-haiku-5-5',
      content: [{ type: 'text', text: '1. Padaria Lua Nova\n2. Other Bakery' }],
    });
  }
  return jsonResponse({}, 404);
}

async function setup() {
  const net = createFetchMock(providerHandler);
  const session = createStorageArea();
  const byokBg = createByokBackground({
    local: createStorageArea(),
    session: createStorageArea(),
    sessionTrusted: Promise.resolve(),
    keys: createDexieKeyStore({ indexedDB: new IDBFactory(), IDBKeyRange }),
    fetch: net.fetch,
    apiBase: API_BASE,
    hasHostPermission: async () => true,
    now: () => 1_000,
  });
  for (const [provider, apiKey] of [
    ['openai', OPENAI_KEY],
    ['anthropic', ANTHROPIC_KEY],
  ] as const) {
    await byokBg.handleVault({ type: 'vault/save', entry: { provider, secret: { apiKey } } });
  }
  const configured = async () => (await byokBg.vault.status()).configured.map((c) => c.provider);
  const createTab = vi.fn(async (_tabId: number, _url: string) => ({ id: 55 }));
  let id = 0;
  const newId = () => `id${++id}`;
  const teleport = createTeleportModule({
    session,
    createTab,
    activateTab: async () => undefined,
    now: () => 1_000,
    newId,
  });
  const generate = vi.fn(byokBg.byok.generate);
  const bg = createBackground({
    runtimeId: TEST_RUNTIME_ID,
    extensionOrigin: TEST_EXTENSION_ORIGIN,
    session,
    sync: createStorageArea(),
    now: () => 1_000,
    getParserMap: async () => ({ map: DEFAULT_PARSER_MAP, origin: 'fallback' as const }),
    sendToTab: async () => undefined,
    setBadge: () => undefined,
    openSidePanel: () => undefined,
    handleVault: byokBg.handleVault,
    handlePageModule: createPageModules([
      createAiModule({
        store: createMemoryAiHistoryStore(),
        generate,
        configured,
        now: () => 1_000,
        newId,
      }),
      createAiImageModule({
        image: (input) => byokBg.byok.image(input),
        configured,
        model: async () => undefined,
        now: () => 1_000,
      }),
      createAiVisibilityModule({
        store: createMemoryVisibilityStore(),
        generate,
        configured,
        now: () => 1_000,
        newId,
      }),
      createWebsiteModule({
        store: createMemoryWebsiteAuditStore(),
        fetchPage: createSiteFetcher({
          fetch: net.fetch,
          hasHostPermission: async () => true,
          blockedHosts: [new URL(API_BASE).hostname],
        }),
        blockedHosts: [new URL(API_BASE).hostname],
        generate,
        configured,
        now: () => 1_000,
        newId,
      }),
      teleport.pageModule,
    ]),
  });
  return { bg, net, createTab, generate };
}

describe('new routes: senders and network', () => {
  it('refuses every new route from a content script, before anything runs', async () => {
    const { bg, net, createTab, generate } = await setup();
    for (const { msg } of NEW_ROUTES) {
      await expect(
        bg.handleMessage(msg, contentSender(PLACE_URL)),
        String(msg.type),
      ).resolves.toEqual({
        ok: false,
        error: 'invalid_message',
      });
    }
    expect(net.requests).toHaveLength(0);
    expect(createTab).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });

  it('ignores them from web pages and other extensions', async () => {
    const { bg, net } = await setup();
    for (const { msg } of NEW_ROUTES) {
      expect(
        bg.handleMessage(msg, { url: 'https://evil.example/', origin: 'https://evil.example' }),
      ).toBeNull();
      expect(
        bg.handleMessage(msg, { id: 'other-extension', url: 'chrome-extension://other/x.html' }),
      ).toBeNull();
    }
    expect(net.requests).toHaveLength(0);
  });

  it('serves them to our pages and never sends a request to our own API', async () => {
    const { bg, net, createTab } = await setup();
    const replies: Record<string, unknown> = {};
    // Id-based routes act on what the earlier route of the same module created.
    const created: Record<string, string> = {};
    for (const { msg } of NEW_ROUTES) {
      const prefix = String(msg.type).split('/')[0] ?? '';
      const reply = await bg.handleMessage(
        'id' in msg ? { ...msg, id: created[prefix] ?? 'x' } : msg,
        extensionPageSender(),
      );
      const data = (reply as { data?: { id?: unknown } } | null)?.data;
      if (data && typeof data.id === 'string') created[prefix] = data.id;
      replies[`${String(msg.type)}:${JSON.stringify(msg.params ?? '').slice(0, 30)}`] = reply;
    }
    const failed = Object.entries(replies).filter(([, r]) => !(r as { ok: boolean }).ok);
    expect(failed).toEqual([]);
    expect(createTab).toHaveBeenCalledOnce();

    expect(net.requests.length).toBeGreaterThanOrEqual(6);
    const hosts = new Set(net.requests.map((r) => new URL(r.url).hostname));
    expect([...hosts].sort()).toEqual([
      'api.anthropic.com',
      'api.openai.com',
      'www.padarialuanova.example',
    ]);
    for (const r of net.requests) {
      const host = new URL(r.url).hostname;
      expect(host).not.toBe(new URL(API_BASE).hostname);
      // Each key only ever travels to its own provider; the audited site gets none.
      const sent = `${JSON.stringify(r.headers)} ${r.body} ${r.url}`;
      expect(sent.includes(OPENAI_KEY)).toBe(host === 'api.openai.com');
      expect(sent.includes(ANTHROPIC_KEY)).toBe(host === 'api.anthropic.com');
    }
  });
});

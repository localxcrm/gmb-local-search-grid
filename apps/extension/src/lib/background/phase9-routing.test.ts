import { DEFAULT_PARSER_MAP } from '@gbp/maps-parser';
import { describe, expect, it, vi } from 'vitest';
import {
  TEST_EXTENSION_ORIGIN,
  TEST_RUNTIME_ID,
  contentSender,
  createStorageArea,
  extensionPageSender,
} from '@/test/chrome-mock';
import { createMemoryAiHistoryStore } from '../ai/history';
import { createMemoryAuditStore } from '../audits/db';
import { createAiModule } from './ai-setup';
import { createAuditsModule } from './audits-setup';
import { createBrowserDataModule } from './browser-data-setup';
import { createPageModules } from './modules';
import { createBackground } from './router';

const PLACE_URL = 'https://www.google.com/maps/place/Padaria+Lua/@-23.56,-46.65,17z';
const SEARCH_URL = 'https://www.google.com/maps/search/bakery/@-23.56,-46.65,14z';
const PROFILE = { name: 'Padaria Lua', categories: ['Bakery'] };

function setup() {
  const session = createStorageArea();
  const sync = createStorageArea();
  const generate = vi.fn(async () => ({
    text: 'ok',
    model: 'gpt-4o-mini',
    usage: { inputTokens: 1, outputTokens: 1 },
  }));
  const dataForSeo = vi.fn(async () => {
    throw Object.assign(new Error('x'), { code: 'not_configured' });
  });
  const browserData = createBrowserDataModule({ session, now: () => 1 });
  const bg = createBackground({
    runtimeId: TEST_RUNTIME_ID,
    extensionOrigin: TEST_EXTENSION_ORIGIN,
    session,
    sync,
    now: () => 1_000,
    getParserMap: async () => ({ map: DEFAULT_PARSER_MAP, origin: 'fallback' as const }),
    sendToTab: async () => undefined,
    setBadge: () => undefined,
    openSidePanel: () => undefined,
    handlePageModule: createPageModules([
      createAuditsModule({
        store: createMemoryAuditStore(),
        dataForSeo,
        alarms: { create: vi.fn(), clear: vi.fn() },
        now: () => 1,
        newId: () => 'j',
      }).pageModule,
      browserData.pageModule,
      createAiModule({
        store: createMemoryAiHistoryStore(),
        generate,
        configured: async () => ['openai'],
        now: () => 1,
        newId: () => 'g',
      }),
    ]),
    onReviewsLoaded: (tabId, url, reviews) => browserData.onReviewsLoaded(tabId, url, reviews),
    onPostsLoaded: (tabId, url, posts) => browserData.onPostsLoaded(tabId, url, posts),
    onCollectProgress: (tabId, progress) => browserData.onCollectProgress(tabId, progress),
  });
  return { bg, session, generate, dataForSeo, browserData };
}

const AI_GENERATE = { type: 'ai/generate', params: { kind: 'post', profile: PROFILE } };
const AUDIT_START = {
  type: 'audits/start',
  params: {
    kind: 'reviews',
    targets: [{ name: 'Padaria Lua' }],
    locationCoordinate: '-23.56,-46.65',
    languageCode: 'pt',
    depth: 100,
  },
  confirmedCost: 0.0075,
};

describe('phase 9 routes and senders', () => {
  it('refuses AI and DataForSEO routes from content scripts', async () => {
    const { bg, generate, dataForSeo } = setup();
    for (const msg of [
      AI_GENERATE,
      { type: 'ai/history-export' },
      AUDIT_START,
      { type: 'audits/export', jobId: 'j' },
      { type: 'audits/list' },
      { type: 'browser-data/reviews', tabId: 7 },
      // "Load all", saving and exporting can only be asked by our own pages.
      { type: 'browser-data/collect', tabId: 7, kind: 'reviews' },
      { type: 'browser-data/save', tabId: 7, kind: 'reviews' },
      { type: 'browser-data/export', tabId: 7, kind: 'reviews', format: 'csv' },
    ]) {
      await expect(bg.handleMessage(msg, contentSender(PLACE_URL)), msg.type).resolves.toEqual({
        ok: false,
        error: 'invalid_message',
      });
    }
    expect(generate).not.toHaveBeenCalled();
    expect(dataForSeo).not.toHaveBeenCalled();
  });

  it('ignores those routes from web pages and other extensions', () => {
    const { bg } = setup();
    expect(
      bg.handleMessage(AI_GENERATE, {
        url: 'https://evil.example/',
        origin: 'https://evil.example',
      }),
    ).toBeNull();
    expect(
      bg.handleMessage(AUDIT_START, {
        id: 'other-extension',
        url: 'chrome-extension://other/x.html',
      }),
    ).toBeNull();
  });

  it('serves them to our extension pages', async () => {
    const { bg, generate, dataForSeo } = setup();
    const ai = await bg.handleMessage(AI_GENERATE, extensionPageSender());
    expect(ai).toMatchObject({ ok: true });
    expect(generate).toHaveBeenCalledOnce();
    await expect(bg.handleMessage(AUDIT_START, extensionPageSender())).resolves.toEqual({
      ok: false,
      error: 'not_configured',
    });
    expect(dataForSeo).toHaveBeenCalledOnce();
  });

  it('accepts loaded reviews and posts from content scripts on place pages only', async () => {
    const { bg, session, browserData } = setup();
    const reviews = {
      type: 'reviews/loaded',
      url: PLACE_URL,
      reviews: [
        {
          id: 'r1',
          rating: 5,
          dateApproximate: true,
          date: '2026-11-01',
          // Extra fields a content script might send are stripped by the schema.
          authorName: 'Someone Real',
          authorPhoto: 'https://lh3.example.invalid/p.jpg',
        },
      ],
    };
    await expect(bg.handleMessage(reviews, contentSender(PLACE_URL, 7))).resolves.toEqual({
      ok: true,
      data: null,
    });
    await expect(
      bg.handleMessage(
        {
          type: 'posts/loaded',
          url: PLACE_URL,
          posts: [{ text: 'x', dateApproximate: false, hasLink: false, hasMedia: false }],
        },
        contentSender(PLACE_URL, 7),
      ),
    ).resolves.toEqual({ ok: true, data: null });
    // storage.session only holds a status record; the items live in the module's own store.
    expect(session.data.get('loaded:7')).toMatchObject({ reviewCount: 1, postCount: 1 });
    expect(JSON.stringify(session.data.get('loaded:7'))).not.toContain('r1');
    const stored = JSON.stringify(await browserData.store.reviews(7));
    expect(stored).toContain('r1');
    expect(stored).not.toContain('Someone Real');
    expect(stored).not.toContain('p.jpg');

    await expect(
      bg.handleMessage({ ...reviews, url: SEARCH_URL }, contentSender(SEARCH_URL, 8)),
    ).resolves.toEqual({ ok: false, error: 'url_not_allowed' });
    const page = await bg.handleMessage(
      { type: 'browser-data/reviews', tabId: 7 },
      extensionPageSender(),
    );
    expect(page).toMatchObject({ ok: true, data: { url: PLACE_URL, reviews: [{ id: 'r1' }] } });
  });

  it('accepts collection progress from content scripts, which alone can start nothing', async () => {
    const { bg, browserData } = setup();
    const progress = {
      type: 'collect/progress',
      url: PLACE_URL,
      kind: 'reviews',
      status: 'running',
      loaded: 40,
    };
    await expect(bg.handleMessage(progress, contentSender(PLACE_URL, 7))).resolves.toEqual({
      ok: true,
      data: null,
    });
    // No collection was started by the user: the report changes nothing.
    expect((await browserData.readMeta(7))?.collect ?? {}).toEqual({});
    await expect(
      bg.handleMessage({ ...progress, url: 'https://evil.example/' }, contentSender(PLACE_URL, 7)),
    ).resolves.toEqual({ ok: false, error: 'url_not_allowed' });
    // The start message only exists in the service worker -> content direction.
    expect(
      await bg.handleMessage(
        { type: 'collect/start', kind: 'reviews', limit: 10 },
        contentSender(PLACE_URL, 7),
      ),
    ).not.toMatchObject({ ok: true });
  });

  it('drops loaded data when the tab is turned off', async () => {
    const { bg, session } = setup();
    await bg.handleMessage(
      { type: 'panel/set-tab-enabled', tabId: 7, enabled: false },
      extensionPageSender(),
    );
    await expect(
      bg.handleMessage(
        {
          type: 'reviews/loaded',
          url: PLACE_URL,
          reviews: [{ id: 'r1', rating: 5, dateApproximate: false }],
        },
        contentSender(PLACE_URL, 7),
      ),
    ).resolves.toEqual({ ok: false, error: 'inactive' });
    expect(session.data.has('loaded:7')).toBe(false);
  });
});

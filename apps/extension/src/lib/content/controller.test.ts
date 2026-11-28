// @vitest-environment happy-dom
import { DEFAULT_PARSER_MAP } from '@gbp/maps-parser';
import type {
  BackgroundToContentMessage,
  ContentToBackgroundMessage,
  TabRuntimeState,
} from '@gbp/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixturePlace, parserFixture } from '@/test/fixtures';
import type { BridgePayload } from '../bridge/isolated';
import { LIST_BADGE_HOST_TAG } from '../constants';
import {
  ContentController,
  featureIdInRequestUrl,
  placeMatchesUrl,
  readAppInitState,
  removeStaleHosts,
  type ContentControllerOptions,
} from './controller';
import { findMapsListItems } from './lists';
import type { ContentMessenger } from './messenger';

const fixture = parserFixture;
const expected = fixturePlace();
const PLACE_URL =
  'https://www.google.com/maps/place/Padaria+Lua+Inventada/@-23.56,-46.65,17z/data=!4m6!3m5!1s0x94ce59a1b2c3d4e5:0xe3b0c44298fc1c14';

function fakeMessenger(state: TabRuntimeState) {
  const sent: ContentToBackgroundMessage[] = [];
  let current = state;
  let handler: ((message: BackgroundToContentMessage) => void) | null = null;
  const messenger: ContentMessenger = {
    async request(message, schema) {
      sent.push(message);
      if (message.type === 'tab/get-state') return schema.parse(current);
      if (message.type === 'tab/analyze') {
        current = { ...current, activated: true };
        return schema.parse(current);
      }
      if (message.type === 'config/get-parser-map') return schema.parse(DEFAULT_PARSER_MAP);
      throw new Error('unexpected');
    },
    notify: (message) => sent.push(message),
    listen: (h) => {
      handler = h;
      return () => {};
    },
  };
  /** A message from our service worker (the only way a collection can start). */
  const push = (message: BackgroundToContentMessage) => handler?.(message);
  return { messenger, sent, push, setState: (next: TabRuntimeState) => (current = next) };
}

/** Text of every `data-role` element of a list block, in order. */
function roles(root: ShadowRoot | null | undefined): string[] {
  return Array.from(root?.querySelectorAll('[data-role]') ?? [], (e) => e.textContent ?? '');
}

/** A result card laid out like the live Maps list: the covering link first, then the content. */
function card(name: string, featureId: string, content = ''): string {
  return `<div role="article" aria-label="${name}" class="card">
    <a aria-label="${name}" href="/maps/place/x/data=!4m7!3m6!1s${featureId}!8m2"></a>
    <div class="content">${name}${content}</div>
  </div>`;
}

function controller(
  state: TabRuntimeState,
  surface: 'maps' | 'search' = 'maps',
  extra: Partial<ContentControllerOptions> = {},
) {
  const { messenger, sent, push, setState } = fakeMessenger(state);
  const c = new ContentController({
    surface,
    win: window,
    messenger,
    css: '',
    findListItems: findMapsListItems,
    delayMs: 10_000,
    ...extra,
  });
  return { c, sent, push, setState };
}

const payload = (body: string, kind: BridgePayload['kind'] = 'place'): BridgePayload => ({
  url: 'https://www.google.com/maps/preview/place?pb=x',
  body,
  kind,
});

beforeEach(() => {
  window.history.replaceState(null, '', PLACE_URL);
  document.body.innerHTML = '<div role="main"><h1>Padaria Lua Inventada</h1></div>';
});
afterEach(() => {
  document.documentElement.querySelectorAll('gbp-maps-extension-root').forEach((n) => n.remove());
});

const ON = { enabled: true, clickOnly: false, activated: false };

describe('ContentController', () => {
  it('parses a captured place response, reports it and shows the badge', async () => {
    const { c, sent } = controller(ON);
    c.onPayload(payload(fixture('place-network.txt'))); // before the state reply: buffered
    await c.start();
    expect(c.currentPhase).toBe('active');
    expect(c.currentPlace).toEqual(expected);
    expect(sent).toContainEqual({
      type: 'place/detected',
      url: PLACE_URL,
      source: 'network',
      place: expected,
    });
    expect(c.profile.root?.querySelector('[data-role="primary"]')?.textContent).toBe('★ Padaria');
    c.destroy();
  });

  it('ignores captured responses about another place', async () => {
    window.history.replaceState(null, '', 'https://www.google.com/maps/place/Other+Shop/');
    document.body.innerHTML = '';
    const { c, sent } = controller(ON);
    await c.start();
    c.onPayload(payload(fixture('place-network.txt')));
    c.analyze();
    expect(c.currentPlace).toBeNull();
    expect(sent.some((m) => m.type === 'place/detected')).toBe(false);
    c.destroy();
  });

  it('falls back to APP_INITIALIZATION_STATE already in the page', async () => {
    const html = fixture('app-state.html');
    const script = document.createElement('script');
    script.type = 'application/json'; // inert in the test DOM
    script.textContent = html.slice(html.indexOf('window.APP_INITIALIZATION_STATE'));
    document.head.append(script);
    try {
      expect(readAppInitState(document)).toContain('APP_INITIALIZATION_STATE');
      const { c, sent } = controller(ON);
      await c.start();
      expect(c.currentPlace?.name).toBe('Padaria Lua Inventada');
      expect(sent).toContainEqual(
        expect.objectContaining({ type: 'place/detected', source: 'app_state' }),
      );
      c.destroy();
    } finally {
      script.remove();
    }
  });

  it('annotates the result list from a captured search response', async () => {
    window.history.replaceState(null, '', 'https://www.google.com/maps/search/padaria/');
    document.body.innerHTML = `<div role="feed">
      <div><a aria-label="Padaria Lua Inventada" href="/maps/place/x"></a></div>
    </div>`;
    const { c, sent } = controller(ON);
    await c.start();
    c.onPayload(payload(fixture('search-results.txt'), 'search'));
    c.analyze();
    expect(sent).toContainEqual(
      expect.objectContaining({ type: 'places/listed', source: 'network' }),
    );
    const host = document.querySelector(LIST_BADGE_HOST_TAG);
    expect(host).not.toBeNull();
    // A link without a card around it: the block goes right after the link.
    const link = host!.previousElementSibling!;
    expect(link.tagName).toBe('A');
    expect(roles(c.chips.rootFor({ mount: link, attach: 'after' }))).toEqual([
      '★ Padaria',
      'Cafeteria',
      'Confeitaria',
    ]);
    c.destroy();
  });

  const CAFE_FID = '0x94ce59ffff000001:0x0000000000000abc';
  const AD_FID = '0x94ce59ffff000002:0x0000000000000def';
  const LIST = `<div role="feed">
    ${card('Doceria Patrocinada Ficticia', AD_FID)}
    ${card('Cafe Cometa Imaginario', CAFE_FID)}
    ${card('Lugar Sem Match', '0x1:0x2')}
  </div>`;

  async function listed(state: TabRuntimeState = ON) {
    window.history.replaceState(null, '', 'https://www.google.com/maps/search/padaria/');
    document.body.innerHTML = LIST;
    const made = controller(state);
    await made.c.start();
    made.c.onPayload(payload(fixture('search-results.txt'), 'search'));
    made.c.analyze();
    const cards = Array.from(document.querySelectorAll('[role="article"]'));
    const rootOf = (i: number) => made.c.chips.rootFor({ mount: cards[i]!, attach: 'append' });
    return { ...made, cards, rootOf };
  }

  it('puts every category and the shortcuts inside each result card, under its content', async () => {
    const { c, cards, rootOf } = await listed();
    // Last child of the card: after the content, never next to the covering link.
    for (const el of cards.slice(0, 2)) {
      expect(el.lastElementChild?.localName).toBe(LIST_BADGE_HOST_TAG);
      expect(el.lastElementChild?.previousElementSibling?.className).toBe('content');
      expect(el.lastElementChild?.getAttribute('data-placement')).toBe('card');
      expect(el.firstElementChild?.tagName).toBe('A');
    }
    expect(cards[2]?.querySelector(LIST_BADGE_HOST_TAG)).toBeNull(); // no parsed place for it
    expect(document.querySelector('[role="feed"]')!.children).toHaveLength(3);
    expect(roles(rootOf(1))).toEqual(['★ Cafeteria', 'Padaria']);
    // A sponsored result only carries its primary category: shown as is.
    expect(roles(rootOf(0))).toEqual(['★ Doceria']);
    const buttons = Array.from(rootOf(1)?.querySelectorAll('button[data-view]') ?? []);
    expect(buttons.map((b) => [b.getAttribute('data-view'), b.textContent])).toEqual([
      ['audit', 'Audit'],
      ['geogrid', 'Geogrid'],
      ['teleport', 'Teleport'],
      ['reviews', 'Reviews'],
      ['posts', 'Posts'],
    ]);
    // A second pass adds nothing.
    c.analyze();
    expect(document.querySelectorAll(LIST_BADGE_HOST_TAG)).toHaveLength(2);
    c.destroy();
    expect(document.querySelectorAll(LIST_BADGE_HOST_TAG)).toHaveLength(0);
  });

  it('a shortcut opens the side panel on that section and opens the result by its own link', async () => {
    const { c, sent, cards, rootOf } = await listed();
    const clicks: string[] = [];
    let pageSawClick = 0;
    for (const el of cards) {
      el.querySelector('a')!.addEventListener('click', (e) => {
        e.preventDefault();
        clicks.push(el.getAttribute('aria-label') ?? '');
      });
      // The page's own handlers never see the click on our button.
      el.addEventListener('click', (e) => {
        if (e.target !== el.querySelector('a')) pageSawClick++;
      });
    }
    rootOf(1)?.querySelector<HTMLButtonElement>('button[data-view="geogrid"]')?.click();
    expect(sent.at(-1)).toEqual({ type: 'sidepanel/open', view: 'geogrid' });
    expect(clicks).toEqual(['Cafe Cometa Imaginario']);
    expect(pageSawClick).toBe(0);

    // The result that is already the open profile is not clicked again.
    window.history.replaceState(
      null,
      '',
      `https://www.google.com/maps/place/Cafe/data=!4m6!3m5!1s${CAFE_FID}`,
    );
    rootOf(1)?.querySelector<HTMLButtonElement>('button[data-view="reviews"]')?.click();
    expect(sent.at(-1)).toEqual({ type: 'sidepanel/open', view: 'reviews' });
    expect(clicks).toEqual(['Cafe Cometa Imaginario']);
    c.destroy();
  });

  it('follows the "Categories on the result list" setting, also when it changes', async () => {
    const { c, cards, rootOf, push, setState } = await listed({ ...ON, listCategories: 'primary' });
    expect(roles(rootOf(1))).toEqual(['★ Cafeteria']);
    expect(rootOf(1)?.querySelector('button')).toBeNull();

    const change = async (listCategories: TabRuntimeState['listCategories']) => {
      setState({ ...ON, listCategories });
      push({ type: 'tab/set-enabled', enabled: true }); // settings changed: re-read the state
      await new Promise((resolve) => setTimeout(resolve, 0));
      c.analyze();
    };
    await change('off');
    expect(document.querySelectorAll(LIST_BADGE_HOST_TAG)).toHaveLength(0);
    expect(c.currentPhase).toBe('active');
    await change('all');
    expect(roles(rootOf(1))).toEqual(['★ Cafeteria', 'Padaria']);
    expect(rootOf(1)?.querySelectorAll('button[data-view]')).toHaveLength(5);
    expect(cards[1]?.querySelectorAll(LIST_BADGE_HOST_TAG)).toHaveLength(1);
    c.destroy();
  });

  it("opens a result picked in the side panel by clicking that result's own link", async () => {
    const { c, sent, cards, push } = await listed();
    const clicks: string[] = [];
    for (const el of cards) {
      el.querySelector('a')!.addEventListener('click', (e) => {
        e.preventDefault();
        clicks.push(el.getAttribute('aria-label') ?? '');
      });
    }
    const places = sent.find((m) => m.type === 'places/listed')!.places;
    const cafe = places.find((p) => p.name === 'Cafe Cometa Imaginario')!;
    const open = (p: { name: string; featureId?: string; placeId?: string; cid?: string }) =>
      push({
        type: 'list/open',
        name: p.name,
        ...(p.featureId ? { featureId: p.featureId } : {}),
        ...(p.placeId ? { placeId: p.placeId } : {}),
        ...(p.cid ? { cid: p.cid } : {}),
      });
    open({ ...cafe, featureId: cafe.featureId?.toUpperCase().replace('0X', '0x') });
    expect(clicks).toEqual(['Cafe Cometa Imaginario']);
    // Not a result of this page's list, or not the same ids: nothing is clicked.
    open({ name: 'Lugar Sem Match' });
    open({ name: cafe.name });
    open({ ...cafe, cid: '1' });
    expect(clicks).toHaveLength(1);
    // A listed result whose card is not on the page: nothing to click, no error.
    cards[1]!.remove();
    open(cafe);
    expect(clicks).toHaveLength(1);
    c.destroy();
    open(cafe);
    expect(clicks).toHaveLength(1);
  });

  it('a new instance on a tab removes what an orphaned one left, and mounts once', async () => {
    document.body.innerHTML = `<div role="main" aria-label="Padaria Lua Inventada">
      <h1>Padaria Lua Inventada</h1>
      <button jsaction="pane.wfvdle12.category">Padaria</button>
    </div>${LIST}`;
    // The instance of the version that was running when the tab was opened.
    const old = controller(ON);
    old.c.onPayload(payload(fixture('place-network.txt')));
    await old.c.start();
    old.c.onPayload(payload(fixture('search-results.txt'), 'search'));
    old.c.analyze();
    const count = () => ({
      profile: document.querySelectorAll('gbp-maps-extension-root').length,
      list: document.querySelectorAll(LIST_BADGE_HOST_TAG).length,
    });
    expect(count()).toEqual({ profile: 1, list: 2 });

    // The extension was updated: the service worker injects a new instance. It has not
    // seen the responses of the page on screen, so the profile comes from the DOM.
    const fresh = controller(ON);
    expect(count()).toEqual({ profile: 0, list: 0 });
    await fresh.c.start();
    expect(count()).toEqual({ profile: 1, list: 0 });
    expect(fresh.sent).toContainEqual(
      expect.objectContaining({
        type: 'place/detected',
        source: 'dom',
        place: expect.objectContaining({
          name: 'Padaria Lua Inventada',
          primaryCategory: 'Padaria',
        }),
      }),
    );
    // The orphan is retired (its context was invalidated): only its own elements go.
    old.c.destroy();
    expect(count()).toEqual({ profile: 1, list: 0 });
    // From the next response on, the network is the source again.
    fresh.c.onPayload(payload(fixture('search-results.txt'), 'search'));
    fresh.c.onPayload(payload(fixture('place-network.txt')));
    fresh.c.analyze();
    expect(count()).toEqual({ profile: 1, list: 2 });
    expect(fresh.sent).toContainEqual(
      expect.objectContaining({ type: 'place/detected', source: 'network', place: expected }),
    );
    fresh.c.destroy();
    expect(count()).toEqual({ profile: 0, list: 0 });
    expect(removeStaleHosts(document)).toBe(0);
  });

  it('an instance cut off from the extension stops at the next page change and cleans up', async () => {
    document.body.innerHTML = `<div role="main" aria-label="Padaria Lua Inventada">
      <h1>Padaria Lua Inventada</h1>
      <button jsaction="pane.wfvdle12.category">Padaria</button>
    </div>`;
    let alive = true;
    let checks = 0;
    let bridgeStops = 0;
    const { c, sent } = controller(ON, 'maps', {
      isAlive: () => {
        checks++;
        return alive;
      },
      onDestroy: () => bridgeStops++,
      delayMs: 1,
    });
    await c.start();
    expect(document.querySelectorAll('gbp-maps-extension-root')).toHaveLength(1);
    const mutate = async () => {
      document.body.append(document.createElement('div'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    };
    await mutate();
    expect(c.currentPhase).toBe('active');
    // Asked once per (coalesced) analysis, not once per batch of mutations.
    checks = 0;
    for (let i = 0; i < 5; i++) {
      document.body.append(document.createElement('div'));
      await Promise.resolve();
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(checks).toBe(1);
    expect(bridgeStops).toBe(0);

    alive = false; // extension updated or turned off while the tab stayed open
    const before = sent.length;
    await mutate();
    expect(c.currentPhase).toBe('idle');
    expect(document.querySelectorAll('gbp-maps-extension-root')).toHaveLength(0);
    // The bridge receiver is stopped with it, once.
    expect(bridgeStops).toBe(1);
    c.destroy();
    expect(bridgeStops).toBe(1);
    // It no longer observes the page or reports anything.
    c.onPayload(payload(fixture('place-network.txt')));
    await mutate();
    expect(sent).toHaveLength(before);
    expect(document.querySelectorAll('gbp-maps-extension-root')).toHaveLength(0);
  });

  it('last resort: a review count the response lacks comes from the result card itself', async () => {
    const node = (name: string, fid: string, rating: unknown[]) => {
      const n: unknown[] = Array(14).fill(null);
      n[4] = rating;
      n[10] = fid;
      n[11] = name;
      n[13] = ['Dentist'];
      return n;
    };
    const root: unknown[] = Array(65).fill(null);
    root[64] = [
      [null, node('No Count Dental', '0x1:0xa', [...Array(7).fill(null), 4.9])],
      [null, node('Counted Dental', '0x1:0xb', [...Array(7).fill(null), 4.1, 70])],
    ];
    const stars = (label: string) => `<span role="img" aria-label="${label}"></span>`;
    window.history.replaceState(null, '', 'https://www.google.com/maps/search/dentist/');
    document.body.innerHTML = `<div role="feed">
      ${card('No Count Dental', '0x1:0xa', stars('4.9 stars 72 Reviews'))}
      ${card('Counted Dental', '0x1:0xb', stars('4.1 stars 5 Reviews'))}
    </div>`;
    const { c, sent } = controller(ON);
    await c.start();
    c.onPayload(payload(JSON.stringify(root), 'search'));
    c.analyze();
    const lists = sent.filter((m) => m.type === 'places/listed');
    expect(lists).toHaveLength(1);
    expect(lists[0]?.places.map((p) => [p.name, p.rating, p.reviewCount])).toEqual([
      ['No Count Dental', 4.9, 72],
      // What the response says is never replaced by the page's label.
      ['Counted Dental', 4.1, 70],
    ]);
    c.analyze();
    expect(sent.filter((m) => m.type === 'places/listed')).toHaveLength(1);
    c.destroy();
  });

  it('stays idle when disabled', async () => {
    const { c, sent } = controller({ ...ON, enabled: false });
    await c.start();
    c.onPayload(payload(fixture('place-network.txt')));
    c.analyze();
    expect(c.currentPhase).toBe('disabled');
    expect(sent.map((m) => m.type)).toEqual(['tab/get-state']);
  });

  it('in click-only mode shows only the Analyze button until clicked', async () => {
    const { c, sent } = controller({ enabled: true, clickOnly: true, activated: false });
    c.onPayload(payload(fixture('place-network.txt')));
    await c.start();
    expect(c.currentPhase).toBe('pending');
    expect(c.currentPlace).toBeNull();
    const button = c.analyzeButton.root?.querySelector('button');
    expect(button?.textContent).toBe('Analyze');
    expect(c.profile.root).toBeNull();

    button?.click();
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(sent.map((m) => m.type)).toContain('tab/analyze');
    expect(c.currentPhase).toBe('active');
    // Nothing was read or reported before the click; the responses held in
    // memory meanwhile give the full record once the user asks for it.
    expect(sent.some((m) => m.type === 'place/detected')).toBe(true);
    expect(sent.findIndex((m) => m.type === 'place/detected')).toBeGreaterThan(
      sent.findIndex((m) => m.type === 'tab/analyze'),
    );
    expect(c.currentPlace?.name).toBe('Padaria Lua Inventada');
    expect(c.currentPlace?.categories.length).toBeGreaterThan(1);
    c.destroy();
  });

  it('turning on "only on click" pauses a tab that is already active', async () => {
    const { c, sent, push, setState } = controller(ON);
    c.onPayload(payload(fixture('place-network.txt')));
    await c.start();
    expect(c.currentPhase).toBe('active');
    expect(document.querySelectorAll('gbp-maps-extension-root')).toHaveLength(1);

    setState({ enabled: true, clickOnly: true, activated: false });
    push({ type: 'tab/set-enabled', enabled: true }); // settings changed: re-read the state
    await sleep(0);
    expect(c.currentPhase).toBe('pending');
    expect(c.currentPlace).toBeNull();
    expect(c.profile.root?.host.isConnected).toBe(false);
    expect(c.analyzeButton.root?.host.isConnected).toBe(true);
    // Nothing is parsed or reported until the user clicks.
    const before = sent.length;
    c.onPayload(payload(fixture('place-network.txt')));
    c.analyze();
    expect(sent).toHaveLength(before);

    c.analyzeButton.root?.querySelector('button')?.click();
    await sleep(0);
    await sleep(0);
    expect(c.currentPhase).toBe('active');
    expect(c.currentPlace).toEqual(expected);
    c.destroy();
  });

  it('caps the characters held while waiting for the state or the click', async () => {
    const { c } = controller({ enabled: true, clickOnly: true, activated: false });
    const held = () => (c as unknown as { early: BridgePayload[] }).early;
    const big = 'x'.repeat(4 * 1024 * 1024 - 1);
    for (let i = 0; i < 8; i++) c.onPayload(payload(big + i));
    // 20M characters in all: the newest five of 4M each.
    expect(held().map((p) => p.body.at(-1))).toEqual(['3', '4', '5', '6', '7']);
    // Still at most 12 payloads when they are small.
    for (let i = 0; i < 20; i++) c.onPayload(payload(`small-${i}`));
    expect(held()).toHaveLength(12);
    expect(held().at(-1)?.body).toBe('small-19');
    c.destroy();
  });

  it('parses a captured result list once, not on every pass', async () => {
    window.history.replaceState(null, '', 'https://www.google.com/maps/search/padaria/');
    // A profile panel beside the list: every pass looks for it in the captured lists.
    document.body.innerHTML = `<div role="main" aria-label="Outro Lugar"><h1>Outro Lugar</h1></div>${LIST}`;
    const { c } = controller(ON);
    await c.start();
    const parse = vi.spyOn(JSON, 'parse');
    try {
      c.onPayload(payload(fixture('search-results.txt'), 'search'));
      c.analyze();
      const first = parse.mock.calls.length;
      expect(first).toBeGreaterThan(0);
      c.analyze();
      document.body.append(document.createElement('div'));
      c.analyze();
      expect(parse.mock.calls.length).toBe(first);
      expect(document.querySelectorAll(LIST_BADGE_HOST_TAG)).toHaveLength(2);
    } finally {
      parse.mockRestore();
    }
    c.destroy();
  });
});

const REVIEWS_URL =
  'https://www.google.com/maps/_/MapsWizUi/data/batchexecute?rpcids=qv9Egd&hl=en&rt=c';
const POSTS_URL = 'https://www.google.com/maps/preview/localposts?authuser=0&hl=en&pb=synthetic';
const reviewsPayload = (file = 'reviews-network.txt', url = REVIEWS_URL): BridgePayload => ({
  url,
  body: fixture(file),
  kind: 'any',
});
const postsPayload = (): BridgePayload => ({
  url: POSTS_URL,
  body: fixture('updates-network.txt'),
  kind: 'any',
});
const PAGE_1_IDS = [1, 2, 3, 8, 9, 10].map((n) => `SyntheticReview${String(n).padStart(4, '0')}`);
const reviewIds = (sent: ContentToBackgroundMessage[]) =>
  sent.flatMap((m) => (m.type === 'reviews/loaded' ? m.reviews.map((r) => r.id) : []));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('ContentController: profile detection on the real page layout', () => {
  const SIDE_BY_SIDE = `
    <div role="main" aria-label="Results for padaria">
      <h1>Results</h1>
      <div role="feed" aria-label="Results for padaria">
        <h1>Sponsored</h1>
        <div><a aria-label="Cafe Cometa Imaginario · Visited link"
          href="/maps/place/Cafe/data=!4m7!3m6!1s0x94ce59ffff000001:0x0000000000000abc!8m2"></a></div>
      </div>
    </div>
    <div role="main" aria-label="Padaria Lua Inventada">
      <h1>Sponsored</h1>
      <h1>Padaria Lua Inventada</h1>
      <button jsaction="pane.wfvdle12.category">Padaria</button>
      <span role="img" aria-label="4.6 stars"></span><span aria-label="128 reviews"></span>
    </div>`;

  it('list and profile side by side: detects the profile and anchors the badge on its own h1', async () => {
    document.body.innerHTML = SIDE_BY_SIDE;
    const { c, sent } = controller(ON);
    await c.start();
    c.onPayload(payload(fixture('place-network.txt')));
    c.onPayload(payload(fixture('search-results.txt'), 'search'));
    c.analyze();
    expect(sent).toContainEqual({
      type: 'place/detected',
      url: PLACE_URL,
      source: 'network',
      place: expected,
    });
    const host = document.querySelector('gbp-maps-extension-root');
    expect(host?.previousElementSibling?.textContent).toBe('Padaria Lua Inventada');
    expect(host?.closest('[role="main"]')?.getAttribute('aria-label')).toBe(
      'Padaria Lua Inventada',
    );
    // Every category, primary first, in the badge.
    expect(
      Array.from(c.profile.root?.querySelectorAll('[data-role]') ?? []).map((e) => e.textContent),
    ).toEqual(['★ Padaria', 'Cafeteria', 'Confeitaria']);
    // The list item still gets its chip ("· Visited link" is not part of the name).
    const chip = document.querySelector(LIST_BADGE_HOST_TAG);
    expect(
      roles(c.chips.rootFor({ mount: chip!.previousElementSibling!, attach: 'after' })),
    ).toEqual(['★ Cafeteria', 'Padaria']);
    c.destroy();
  });

  it('without a captured response, reads the profile panel and never the "Results" heading', async () => {
    document.body.innerHTML = SIDE_BY_SIDE;
    const { c, sent } = controller(ON);
    await c.start();
    const detected = sent.find((m) => m.type === 'place/detected');
    expect(detected).toMatchObject({
      source: 'dom',
      place: { name: 'Padaria Lua Inventada', primaryCategory: 'Padaria', rating: 4.6 },
    });
    expect(JSON.stringify(sent)).not.toContain('"Results"');
    c.destroy();
  });

  it('a search that resolves to one place: detected on /maps/search, then again when the URL turns into /maps/place', async () => {
    const searchUrl = 'https://www.google.com/maps/search/padaria+lua+inventada/@-23.56,-46.65,15z';
    window.history.replaceState(null, '', searchUrl);
    document.body.innerHTML = `<div role="main" aria-label="Padaria Lua Inventada">
      <h1>Padaria Lua Inventada</h1></div>`;
    const { messenger, sent } = fakeMessenger(ON);
    const c = new ContentController({
      surface: 'maps',
      win: window,
      messenger,
      css: '',
      findListItems: findMapsListItems,
      delayMs: 5,
    });
    await c.start();
    // The panel alone is not enough on a search URL.
    expect(c.currentPlace).toBeNull();
    c.onPayload(payload(fixture('place-network.txt')));
    c.onPayload(postsPayload());
    c.analyze();
    expect(sent).toContainEqual({
      type: 'place/detected',
      url: searchUrl,
      source: 'network',
      place: expected,
    });
    expect(c.profile.root?.querySelector('[data-role="primary"]')?.textContent).toBe('★ Padaria');
    expect(sent.some((m) => m.type === 'posts/loaded')).toBe(false);

    // Maps rewrites the URL a moment later; the page mutates as it does.
    window.history.replaceState(null, '', PLACE_URL);
    document.body.append(document.createElement('span'));
    await sleep(60);
    expect(sent).toContainEqual({ type: 'page/navigated', url: PLACE_URL, pageKind: 'maps_place' });
    expect(sent).toContainEqual({
      type: 'place/detected',
      url: PLACE_URL,
      source: 'network',
      place: expected,
    });
    // Updates that arrived while the URL still said /maps/search belong to this place.
    const posts = sent.filter((m) => m.type === 'posts/loaded');
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ url: PLACE_URL });
    c.destroy();
  });

  it('on a search URL, a result list or a response about another place is not a profile', async () => {
    window.history.replaceState(null, '', 'https://www.google.com/maps/search/padaria/');
    document.body.innerHTML = `<div role="main" aria-label="Results for padaria"><h1>Results</h1>
      <div role="feed"><a aria-label="Padaria Lua Inventada" href="/maps/place/x"></a></div></div>`;
    const { c, sent } = controller(ON);
    await c.start();
    c.onPayload(payload(fixture('place-network.txt')));
    c.analyze();
    expect(c.currentPlace).toBeNull();
    // A panel of another business than the captured response.
    document.body.innerHTML = `<div role="main" aria-label="Outro Lugar"><h1>Outro Lugar</h1>
      <button jsaction="x.category">Loja</button></div>`;
    c.analyze();
    expect(c.currentPlace).toBeNull();
    expect(sent.some((m) => m.type === 'place/detected')).toBe(false);
    c.destroy();
  });
});

describe('ContentController: reviews and updates already loaded', () => {
  it('reports reviews and updates from captured responses and the visible DOM, without identities', async () => {
    document.body.innerHTML = `<div role="main" aria-label="Padaria Lua Inventada">
      <h1>Padaria Lua Inventada</h1>
      <div data-review-id="dom-review-1">
        <button><span>Visible Author Name</span></button>
        <img src="https://lh3.example.invalid/visible.jpg">
        <span role="img" aria-label="4 stars"></span>
        <span>2 weeks ago</span>
        <div data-expandable-section="">Seen on screen</div>
      </div>
      <div data-review-id="SyntheticReview0001"><span role="img" aria-label="1 star"></span></div>
      </div>`;
    const { c, sent } = controller(ON);
    await c.start();
    c.onPayload(reviewsPayload());
    c.onPayload(postsPayload());
    c.analyze();
    const batches = sent.filter((m) => m.type === 'reviews/loaded');
    const posts = sent.filter((m) => m.type === 'posts/loaded').at(-1);
    // First what the DOM showed when the tab was activated, then the captured page.
    expect(batches.map((m) => m.reviews.map((r) => r.id))).toEqual([
      ['dom-review-1', 'SyntheticReview0001'],
      PAGE_1_IDS,
    ]);
    expect(batches[0]?.reviews[0]).toMatchObject({ rating: 4, text: 'Seen on screen' });
    // The captured version is sent again: it replaces what the DOM showed for that review.
    expect(batches[1]?.reviews[0]).toMatchObject({ rating: 5, photoCount: 2, hasText: true });
    expect(posts?.type === 'posts/loaded' && posts.posts).toHaveLength(3);
    expect(c.loadedCounts).toEqual({ reviews: 7, posts: 3 });
    expect(c.hasMore).toEqual({ reviews: true, posts: true });
    const json = JSON.stringify(sent);
    for (const leaked of [
      'Autora Inventada Um',
      'synthetic-photo',
      'Visible Author Name',
      'visible.jpg',
    ]) {
      expect(json).not.toContain(leaked);
    }
    // Nothing new: nothing is sent again.
    const count = sent.length;
    c.analyze();
    expect(sent.length).toBe(count);
    c.destroy();
  });

  it('sends each further page once, only with the new reviews, and knows when there are no more', async () => {
    const { c, sent } = controller(ON);
    await c.start();
    c.onPayload(reviewsPayload());
    c.analyze();
    expect(reviewIds(sent)).toEqual(PAGE_1_IDS);
    sent.length = 0;
    c.onPayload(reviewsPayload('reviews-network-page2.txt'));
    c.analyze();
    expect(reviewIds(sent)).toHaveLength(10);
    expect(reviewIds(sent).some((id) => PAGE_1_IDS.includes(id))).toBe(false);
    expect(c.hasMore.reviews).toBe(true);
    sent.length = 0;
    c.onPayload(reviewsPayload('reviews-network-page2.txt')); // the same page again
    c.onPayload(reviewsPayload('reviews-network-page3.txt'));
    c.analyze();
    expect(reviewIds(sent)).toHaveLength(5);
    expect(c.loadedCounts.reviews).toBe(21);
    expect(c.hasMore.reviews).toBe(false);
    // The side panel asking again gets everything still in memory.
    sent.length = 0;
    await (
      c as unknown as { onBackground(m: { type: 'place/request' }): Promise<void> }
    ).onBackground({ type: 'place/request' });
    expect(reviewIds(sent)).toHaveLength(21);
    c.destroy();
  });

  it('many pages do not evict the place response', async () => {
    const { c, sent } = controller(ON);
    c.onPayload(payload(fixture('place-network.txt')));
    await c.start();
    for (let i = 0; i < 30; i++) c.onPayload(reviewsPayload('reviews-network-page2.txt'));
    c.analyze();
    expect(c.currentPlace).toEqual(expected);
    expect(sent.filter((m) => m.type === 'place/detected')).toHaveLength(1);
    c.destroy();
  });

  it('keeps the items when Maps only completes the URL of the same place', async () => {
    window.history.replaceState(
      null,
      '',
      'https://www.google.com/maps/place/Padaria+Lua+Inventada/',
    );
    const { c, sent } = controller(ON);
    await c.start();
    c.onPayload(postsPayload());
    c.analyze();
    expect(sent.filter((m) => m.type === 'posts/loaded')).toHaveLength(1);
    window.history.replaceState(null, '', PLACE_URL);
    c.analyze();
    // Same place, new route key: sent again under the new URL for the service worker.
    expect(sent.filter((m) => m.type === 'posts/loaded').at(-1)).toMatchObject({ url: PLACE_URL });
    c.destroy();
  });

  it('never reports the reviews of the place shown before', async () => {
    const { c, sent } = controller(ON);
    await c.start();
    c.onPayload(reviewsPayload());
    c.analyze();
    expect(reviewIds(sent)).toEqual(PAGE_1_IDS);
    sent.length = 0;
    const other =
      'https://www.google.com/maps/place/Cafe+Cometa+Imaginario/data=!4m6!3m5!1s0x94ce59ffff000001:0x0000000000000abc';
    window.history.replaceState(null, '', other);
    document.body.innerHTML = '';
    c.analyze();
    expect(reviewIds(sent)).toEqual([]);
    expect(c.loadedCounts.reviews).toBe(0);
    expect(c.hasMore.reviews).toBeUndefined();
    // A late response whose request names the previous place is dropped too...
    const sourcePath = encodeURIComponent(new URL(PLACE_URL).pathname);
    c.onPayload(
      reviewsPayload('reviews-network-page2.txt', `${REVIEWS_URL}&source-path=${sourcePath}`),
    );
    c.analyze();
    expect(reviewIds(sent)).toEqual([]);
    // ...while one naming this place is accepted.
    const here = encodeURIComponent(new URL(other).pathname);
    c.onPayload(reviewsPayload('reviews-network-page3.txt', `${REVIEWS_URL}&source-path=${here}`));
    c.analyze();
    expect(reviewIds(sent)).toHaveLength(5);
    c.destroy();
  });

  it('after a navigation, never takes the previous profile still on screen for the new place', async () => {
    const A = `<div role="main" aria-label="Padaria Lua Inventada">
      <h1>Padaria Lua Inventada</h1>
      <button jsaction="pane.wfvdle12.category">Padaria</button>
      <div data-review-id="a-review-1">
        <span role="img" aria-label="4 stars"></span><span>2 weeks ago</span>
        <div data-expandable-section="">About place A</div>
      </div>
      <div data-post-id="a-post-1"><div data-expandable-section="">Update of place A</div>
        <span>3 days ago</span></div>
    </div>`;
    document.body.innerHTML = A;
    const { c, sent } = controller(ON);
    c.onPayload(payload(fixture('place-network.txt')));
    await c.start();
    expect(reviewIds(sent)).toEqual(['a-review-1']);
    expect(sent.filter((m) => m.type === 'posts/loaded')).toHaveLength(1);
    expect(c.profile.root?.host.isConnected).toBe(true);
    sent.length = 0;

    // The URL already says B; Maps has not re-rendered yet and an analysis runs
    // before the (debounced) route watcher.
    const other =
      'https://www.google.com/maps/place/Cafe+Cometa+Imaginario/data=!4m6!3m5!1s0x94ce59ffff000001:0x0000000000000abc';
    window.history.replaceState(null, '', other);
    c.analyze();
    expect(sent.filter((m) => m.type === 'reviews/loaded' || m.type === 'posts/loaded')).toEqual(
      [],
    );
    expect(sent.some((m) => m.type === 'place/detected')).toBe(false);
    expect(c.currentPlace).toBeNull();
    expect(c.profile.root?.host.isConnected).toBe(false);
    expect(c.loadedCounts).toEqual({ reviews: 0, posts: 0 });

    // Maps renders B: its own reviews are read, under B's URL.
    document.body.innerHTML = `<div role="main" aria-label="Cafe Cometa Imaginario">
      <h1>Cafe Cometa Imaginario</h1>
      <button jsaction="pane.wfvdle12.category">Cafeteria</button>
      <div data-review-id="b-review-1"><span role="img" aria-label="5 stars"></span></div>
    </div>`;
    c.analyze();
    expect(sent.filter((m) => m.type === 'reviews/loaded')).toEqual([
      expect.objectContaining({
        url: other,
        reviews: [expect.objectContaining({ id: 'b-review-1' })],
      }),
    ]);
    expect(c.currentPlace?.name).toBe('Cafe Cometa Imaginario');
    c.destroy();
  });

  it('two places with the same name: reviews reported for the first are not read again for the second', async () => {
    const panel = (id: string) => `<div role="main" aria-label="Padaria Lua Inventada">
      <h1>Padaria Lua Inventada</h1>
      <div data-review-id="${id}"><span role="img" aria-label="4 stars"></span></div></div>`;
    document.body.innerHTML = panel('first-branch-1');
    const { c, sent } = controller(ON);
    await c.start();
    expect(reviewIds(sent)).toEqual(['first-branch-1']);
    sent.length = 0;
    window.history.replaceState(
      null,
      '',
      'https://www.google.com/maps/place/Padaria+Lua+Inventada/data=!4m6!3m5!1s0x1:0x2',
    );
    c.analyze();
    expect(reviewIds(sent)).toEqual([]);
    document.body.innerHTML = panel('second-branch-1');
    c.analyze();
    expect(reviewIds(sent)).toEqual(['second-branch-1']);
    c.destroy();
  });

  it('a visible review that cannot be read is not parsed again until the page renders more into it', async () => {
    document.body.innerHTML = `<div role="main" aria-label="Padaria Lua Inventada">
      <h1>Padaria Lua Inventada</h1>
      <div data-review-id="ok-1"><span role="img" aria-label="4 stars"></span></div>
      <div data-review-id="odd-1" id="odd"><span role="img" aria-label="4 hvězdičky"></span></div>
    </div>`;
    const odd = document.getElementById('odd')!;
    const lookups = vi.spyOn(odd, 'querySelector');
    const { c, sent } = controller(ON);
    await c.start();
    expect(reviewIds(sent)).toEqual(['ok-1']);
    const first = lookups.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    c.analyze();
    c.analyze();
    expect(lookups.mock.calls.length).toBe(first);
    // The page fills the review in (it was still rendering): read on the next pass.
    odd.querySelector('[role="img"]')?.setAttribute('aria-label', '2 stars');
    odd.append(document.createElement('span'));
    lookups.mockClear();
    c.analyze();
    expect(lookups.mock.calls.length).toBeGreaterThan(0);
    expect(reviewIds(sent)).toEqual(['ok-1', 'odd-1']);
    c.destroy();
  });

  it('sends nothing on search pages', async () => {
    window.history.replaceState(
      null,
      '',
      'https://www.google.com/maps/search/bakery/@-23.56,-46.65,14z',
    );
    const { c, sent } = controller(ON);
    await c.start();
    c.onPayload(reviewsPayload());
    c.analyze();
    expect(sent.some((m) => m.type === 'reviews/loaded' || m.type === 'posts/loaded')).toBe(false);
    c.destroy();
  });

  it('place and list responses are never read as reviews', async () => {
    const { c, sent } = controller(ON);
    await c.start();
    c.onPayload(payload(fixture('place-network.txt')));
    c.onPayload(payload(fixture('search-results.txt'), 'search'));
    c.analyze();
    expect(sent.some((m) => m.type === 'reviews/loaded' || m.type === 'posts/loaded')).toBe(false);
    c.destroy();
  });
});

describe('ContentController: "Load all" (user-started collection)', () => {
  const TABS = `<div role="main" aria-label="Padaria Lua Inventada">
      <h1>Padaria Lua Inventada</h1>
      <div role="tablist">
        <button role="tab" aria-selected="true" aria-label="Overview">Overview</button>
        <button role="tab" id="t-reviews" aria-selected="false" aria-label="Reviews for Padaria">Reviews</button>
        <button role="tab" aria-selected="false" aria-label="About">About</button>
      </div>
      <div id="pane" style="overflow-y: auto"><div id="list"></div></div>
    </div>`;
  const PAGES = ['reviews-network.txt', 'reviews-network-page2.txt', 'reviews-network-page3.txt'];

  /** Controller on a fake Maps page that answers one reviews page per open/scroll. */
  function collecting(state: TabRuntimeState = ON, pages = PAGES) {
    document.body.innerHTML = TABS;
    const pane = document.getElementById('pane')!;
    Object.defineProperty(pane, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(pane, 'clientHeight', { value: 400, configurable: true });
    const { messenger, sent, push, setState } = fakeMessenger(state);
    const page = { clicks: 0, scrolls: 0, next: 0 };
    let c: ContentController | null = null;
    const loadNext = () => {
      const file = pages[page.next++];
      if (!file) return;
      const marker = document.createElement('div');
      marker.setAttribute('data-review-id', `marker-${page.next}`);
      document.getElementById('list')?.append(marker);
      c?.onPayload(reviewsPayload(file));
    };
    document.getElementById('t-reviews')?.addEventListener('click', () => {
      page.clicks++;
      loadNext();
    });
    c = new ContentController({
      surface: 'maps',
      win: window,
      messenger,
      css: '',
      findListItems: findMapsListItems,
      delayMs: 10_000,
      sleep: async () => undefined,
      random: () => 0,
      scrollToEnd: () => {
        page.scrolls++;
        loadNext();
      },
    });
    const progress = () => sent.flatMap((m) => (m.type === 'collect/progress' ? [m] : []));
    return { c, sent, push, setState, page, progress };
  }

  it('never opens the reviews or scrolls unless the user asked for it', async () => {
    const { c, sent, page } = collecting();
    c.onPayload(payload(fixture('place-network.txt')));
    await c.start();
    c.analyze();
    c.analyze();
    expect(c.currentPlace).toEqual(expected);
    expect(c.collecting).toBeNull();
    expect(page).toEqual({ clicks: 0, scrolls: 0, next: 0 });
    expect(sent.some((m) => m.type === 'collect/progress')).toBe(false);
    // A cancel without a running collection is a no-op.
    c.destroy();
  });

  it("on the user's click: opens the tab, scrolls page by page and reports live progress until complete", async () => {
    const { c, sent, push, page, progress } = collecting();
    c.onPayload(payload(fixture('place-network.txt')));
    await c.start();
    push({ type: 'collect/start', kind: 'reviews', limit: 2000 });
    expect(c.collecting).toBe('reviews');
    const done = await c.collectionDone;
    expect(done).toMatchObject({ status: 'complete', reason: 'no_more_pages', loaded: 21 });
    expect(c.collecting).toBeNull();
    expect(page).toEqual({ clicks: 1, scrolls: 2, next: 3 });
    // Expected total = the profile's review count, read from the place.
    expect(progress().map((p) => [p.status, p.loaded, p.expected])).toEqual([
      ['running', 0, 128],
      ['running', 16, 128],
      ['complete', 21, 128],
    ]);
    expect(progress().at(-1)).toMatchObject({ url: PLACE_URL, kind: 'reviews' });
    expect(new Set(reviewIds(sent)).size).toBe(21);
    c.destroy();
  });

  it('stops at the limit sent with the request', async () => {
    const { c, push, page } = collecting();
    await c.start();
    push({ type: 'collect/start', kind: 'reviews', limit: 10, expected: 500 });
    expect(await c.collectionDone).toMatchObject({
      status: 'partial',
      reason: 'limit',
      loaded: 16,
    });
    expect(page.scrolls).toBe(1);
    c.destroy();
  });

  it('stops for good when the page stops loading', async () => {
    const { c, push, page } = collecting(ON, ['reviews-network.txt']);
    await c.start();
    push({ type: 'collect/start', kind: 'reviews', limit: 2000, expected: 500 });
    expect(await c.collectionDone).toMatchObject({
      status: 'partial',
      reason: 'stalled',
      loaded: 6,
    });
    expect(page.scrolls).toBe(3);
    c.destroy();
  });

  it('honours Cancel', async () => {
    const pages = Array.from({ length: 40 }, (_, i) => PAGES[i % 2]!);
    const { c, push, page, progress } = collecting(ON, pages);
    await c.start();
    push({ type: 'collect/start', kind: 'reviews', limit: 2000, expected: 5000 });
    push({ type: 'collect/cancel', kind: 'posts' }); // another kind: ignored
    expect(c.collecting).toBe('reviews');
    push({ type: 'collect/cancel' });
    expect(await c.collectionDone).toMatchObject({ status: 'stopped', reason: 'cancelled' });
    expect(page.scrolls).toBeLessThanOrEqual(1);
    expect(progress().at(-1)?.status).toBe('stopped');
    c.destroy();
  });

  it('stops when the tab navigates to another place', async () => {
    const { c, push, page } = collecting();
    await c.start();
    const original = c.analyze.bind(c);
    let runs = 0;
    c.analyze = () => {
      // The user opens another profile while the loop is running.
      if (++runs === 3) {
        window.history.replaceState(
          null,
          '',
          'https://www.google.com/maps/place/Outro+Lugar/data=!4m6!3m5!1s0x1:0x2',
        );
      }
      original();
    };
    push({ type: 'collect/start', kind: 'reviews', limit: 2000, expected: 500 });
    expect(await c.collectionDone).toMatchObject({ status: 'stopped', reason: 'navigated' });
    expect(page.scrolls).toBeLessThanOrEqual(2);
    c.destroy();
  });

  it('does not run on a tab that is turned off, pending a click, or not on a profile', async () => {
    const off = collecting({ ...ON, enabled: false });
    await off.c.start();
    off.push({ type: 'collect/start', kind: 'reviews', limit: 2000 });
    expect(off.c.collecting).toBeNull();
    expect(off.progress()).toEqual([
      {
        type: 'collect/progress',
        url: PLACE_URL,
        kind: 'reviews',
        status: 'stopped',
        reason: 'disabled',
        loaded: 0,
      },
    ]);
    expect(off.page).toEqual({ clicks: 0, scrolls: 0, next: 0 });

    const pending = collecting({ enabled: true, clickOnly: true, activated: false });
    await pending.c.start();
    pending.push({ type: 'collect/start', kind: 'posts', limit: 300 });
    expect(pending.progress().at(-1)).toMatchObject({ status: 'stopped', reason: 'disabled' });
    expect(pending.page.clicks).toBe(0);
    pending.c.destroy();

    window.history.replaceState(null, '', 'https://www.google.com/maps/search/padaria/');
    const search = collecting();
    await search.c.start();
    search.push({ type: 'collect/start', kind: 'reviews', limit: 2000 });
    expect(search.progress().at(-1)).toMatchObject({ status: 'error', reason: 'not_found' });
    expect(search.page.clicks).toBe(0);
    search.c.destroy();
  });

  it('turning the tab off while collecting stops the loop', async () => {
    const pages = Array.from({ length: 40 }, (_, i) => PAGES[i % 2]!);
    const { c, push, setState, page } = collecting(ON, pages);
    await c.start();
    push({ type: 'collect/start', kind: 'reviews', limit: 2000, expected: 5000 });
    setState({ ...ON, enabled: false });
    push({ type: 'tab/set-enabled', enabled: false });
    const done = await c.collectionDone;
    expect(done?.status).toBe('stopped');
    expect(c.currentPhase).toBe('disabled');
    const scrolls = page.scrolls;
    await sleep(20);
    expect(page.scrolls).toBe(scrolls);
  });

  it('runs one collection at a time', async () => {
    const pages = Array.from({ length: 40 }, (_, i) => PAGES[i % 2]!);
    const { c, push, progress } = collecting(ON, pages);
    await c.start();
    push({ type: 'collect/start', kind: 'reviews', limit: 2000, expected: 5000 });
    push({ type: 'collect/start', kind: 'posts', limit: 300 });
    expect(progress().at(-1)).toMatchObject({ kind: 'posts', status: 'error', reason: 'busy' });
    expect(c.collecting).toBe('reviews');
    push({ type: 'collect/cancel' });
    await c.collectionDone;
    c.destroy();
  });
});

describe('placeMatchesUrl', () => {
  it('compares feature ids, then names', () => {
    expect(
      placeMatchesUrl({ name: 'X', featureId: '0x94ce59a1b2c3d4e5:0xe3b0c44298fc1c14' }, PLACE_URL),
    ).toBe(true);
    expect(
      placeMatchesUrl({ name: 'Padaria Lua Inventada', featureId: '0x1:0x2' }, PLACE_URL),
    ).toBe(false);
    expect(
      placeMatchesUrl(
        { name: 'Padaria Lua Inventada' },
        'https://www.google.com/maps/place/Padaria+Lua+Inventada/',
      ),
    ).toBe(true);
    expect(placeMatchesUrl({ name: 'Other' }, 'https://www.google.com/maps/place/Padaria/')).toBe(
      false,
    );
  });

  it('needs the whole name, not a part of it', () => {
    const url = 'https://www.google.com/maps/place/Joe%27s+Pizza+Downtown/';
    expect(placeMatchesUrl({ name: "Joe's" }, url)).toBe(false);
    expect(placeMatchesUrl({ name: "Joe's Pizza Downtown Annex" }, url)).toBe(false);
    expect(placeMatchesUrl({ name: " joe's  PIZZA downtown " }, url)).toBe(true);
  });
});

describe('featureIdInRequestUrl', () => {
  it('finds a feature id in an encoded source-path or pb parameter', () => {
    const fid = '0x94ce59a1b2c3d4e5:0xe3b0c44298fc1c14';
    const path = encodeURIComponent(`/maps/place/X/data=!4m6!3m5!1s${fid}!8m2`);
    expect(
      featureIdInRequestUrl(`https://www.google.com/x?rpcids=qv9Egd&source-path=${path}`),
    ).toBe(fid);
    expect(
      featureIdInRequestUrl(
        `/maps/preview/localposts?pb=!1m2!1s${encodeURIComponent(fid.toUpperCase())}`,
      ),
    ).toBe(fid);
    expect(featureIdInRequestUrl('/maps/preview/localposts?pb=!1m2')).toBeUndefined();
    expect(featureIdInRequestUrl('%E0%A4%A')).toBeUndefined();
  });
});

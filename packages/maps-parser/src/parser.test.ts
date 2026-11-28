import { PlaceDetailsSchema, type ParserMap } from '@gbp/shared';
import { describe, expect, it } from 'vitest';
import appStateHtml from '../fixtures/app-state.html?raw';
import expectedJson from '../fixtures/place-network.expected.json?raw';
import partialPayload from '../fixtures/place-network-partial.txt?raw';
import placePayload from '../fixtures/place-network.txt?raw';
import searchPayload from '../fixtures/search-results.txt?raw';
import {
  DEFAULT_PARSER_MAP,
  DEFAULT_PARSER_MAP_ID,
  extractAppInitializationState,
  parsePlace,
  parsePlaceFromArray,
  parsePlaceFromDom,
  parseSearchResults,
  parseSearchResultsFromAppState,
  findProfilePanel,
  placeNodeFromAppState,
  placeNodeFromNetwork,
  readRatingLabel,
  resolveParserMap,
  safeJsonParse,
  validateParserMap,
} from './index.js';
import { el, fakeRoot } from './test/fake-dom.js';

const expected = JSON.parse(expectedJson) as Record<string, unknown>;

function placeNode(payload: string, map: ParserMap = DEFAULT_PARSER_MAP): unknown {
  return placeNodeFromNetwork(safeJsonParse(payload), map);
}

describe('parser map', () => {
  it('bundled map is valid, versioned 1 and leaves `claimed` unmapped', () => {
    expect(validateParserMap(DEFAULT_PARSER_MAP).ok).toBe(true);
    expect(DEFAULT_PARSER_MAP.version).toBe(1);
    expect(DEFAULT_PARSER_MAP_ID).toBe('1-2026-11');
    expect(DEFAULT_PARSER_MAP.paths).not.toHaveProperty('claimed');
    expect(DEFAULT_PARSER_MAP.paths['network.place']).toEqual([6]);
    expect(DEFAULT_PARSER_MAP.paths['search.itemPlaceAlt']).toEqual([5, 15]);
  });

  it('an older remote map (the provisional version 0) never replaces the bundled one', () => {
    const old = { version: 0, paths: { 'network.place': [1, 1], name: [11] } };
    expect(validateParserMap(old).ok).toBe(true);
    expect(resolveParserMap(old)).toBe(DEFAULT_PARSER_MAP);
  });

  it.each([
    ['null', null],
    ['missing version', { paths: {} }],
    ['negative index', { version: 1, paths: { name: [-1] } }],
    ['non-integer index', { version: 1, paths: { name: [1.5] } }],
    ['string path', { version: 1, paths: { name: '11' } }],
    ['empty key', { version: 1, paths: { '': [1] } }],
  ])('rejects invalid map: %s', (_label, input) => {
    const result = validateParserMap(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.length).toBeGreaterThan(0);
    expect(resolveParserMap(input)).toBe(DEFAULT_PARSER_MAP);
  });

  it('accepts a valid remote map', () => {
    const remote = { version: 7, paths: { name: [0] } };
    expect(resolveParserMap(remote)).toEqual(remote);
  });

  it('parsePlace falls back to the bundled map when given an invalid one', () => {
    const bad = { version: 'x', paths: {} } as unknown as ParserMap;
    expect(parsePlace({ networkPayloads: [placePayload] }, bad).place?.name).toBe(
      'Padaria Lua Inventada',
    );
  });
});

describe('parsePlaceFromArray', () => {
  it('reads every field from the synthetic place response', () => {
    const place = parsePlaceFromArray(placeNode(placePayload));
    expect(place).toEqual(expected);
    expect(PlaceDetailsSchema.safeParse(place).success).toBe(true);
  });

  it('missing paths and wrong shapes never throw', () => {
    expect(parsePlaceFromArray(undefined)).toEqual({});
    expect(parsePlaceFromArray('text')).toEqual({});
    expect(parsePlaceFromArray([])).toEqual({});
    const weird = { version: 1, paths: { name: [99, 99], rating: [0], lat: [0, 0, 0] } };
    expect(parsePlaceFromArray([['x']], weird)).toEqual({});
  });

  it('drops values of the wrong type or out of range', () => {
    const node = ['Name', 7, 'not-an-id', 95, -10];
    const map = {
      version: 1,
      paths: { name: [0], rating: [1], placeId: [2], lat: [3], lng: [4] },
    };
    expect(parsePlaceFromArray(node, map, { heuristics: false })).toEqual({ name: 'Name' });
  });

  it('recovers ids by heuristics when paths fail, scoped to the place node', () => {
    const place = parsePlaceFromArray(placeNode(partialPayload));
    expect(place).toMatchObject({
      name: 'Ferragens Estrela Ficticia',
      primaryCategory: 'Loja de ferragens',
      placeId: 'ChIJSyntheticFerragens0002',
      featureId: '0x94ce5aaaabbbbccc:0x00000000075bcd15',
      cid: '123456789',
      kgId: '/g/11synthkgferr',
    });
    expect(place.claimed).toBeUndefined();
    expect(place.phone).toBeUndefined();
    expect(place.rating).toBeUndefined();
  });

  it('heuristics can be disabled', () => {
    const place = parsePlaceFromArray(placeNode(partialPayload), DEFAULT_PARSER_MAP, {
      heuristics: false,
    });
    expect(place.placeId).toBeUndefined();
    expect(place.featureId).toBeUndefined();
  });
});

describe('APP_INITIALIZATION_STATE fixture', () => {
  it('extracts the state and the embedded place from HTML', () => {
    const state = extractAppInitializationState(appStateHtml);
    expect(Array.isArray(state)).toBe(true);
    expect(state?.[0]).toEqual([
      [-46.6559, -23.5617],
      'label with ] and [ and "quotes" and \\ backslash and \'apostrophes\'',
    ]);
    const place = parsePlaceFromArray(placeNodeFromAppState(state, DEFAULT_PARSER_MAP));
    expect(place.name).toBe('Padaria Lua Inventada');
    expect(place.website).toBeUndefined();
  });
});

describe('parsePlaceFromDom', () => {
  const panel = (name: string, children: ReturnType<typeof el>[]) =>
    el('div', { role: 'main', 'aria-label': name }, '', children);

  const dom = fakeRoot([
    panel('Ferragens Estrela Ficticia', [
      el('h1', {}, '  Ferragens   Estrela Ficticia '),
      el('button', { jsaction: 'pane.rating.category' }, 'Loja de ferragens'),
      el('span', { role: 'img', 'aria-label': '4,3 estrelas' }),
      el('span', { 'aria-label': '1.234 avaliações' }),
      el('a', { 'data-item-id': 'authority', href: 'https://ferragens-estrela.example' }),
      el('button', { 'data-item-id': 'phone:tel:+5521555500002' }, '(21) 5555-0002'),
      el('button', { 'data-item-id': 'address' }, 'Avenida Imaginaria, 900'),
    ]),
  ]);

  it('reads the rendered panel', () => {
    expect(parsePlaceFromDom(dom)).toEqual({
      name: 'Ferragens Estrela Ficticia',
      primaryCategory: 'Loja de ferragens',
      categories: ['Loja de ferragens'],
      rating: 4.3,
      reviewCount: 1234,
      website: 'https://ferragens-estrela.example',
      phone: '+5521555500002',
      address: 'Avenida Imaginaria, 900',
    });
  });

  it('reads English labels and a category from aria-label', () => {
    const place = parsePlaceFromDom(
      fakeRoot([
        panel('Sample Hardware', [
          el('h1', {}, 'Sample Hardware'),
          el('button', { jsaction: 'category', 'aria-label': 'Hardware store' }),
          el('span', { 'aria-label': '4.8 stars 87 reviews' }),
        ]),
      ]),
    );
    expect(place).toMatchObject({
      primaryCategory: 'Hardware store',
      rating: 4.8,
      reviewCount: 87,
    });
  });

  it('never takes the review count of another business shown in the panel', () => {
    // The reduced view Maps serves without a login: stars without a count in
    // the header, and a related place card further down with its own count.
    const place = parsePlaceFromDom(
      fakeRoot([
        panel('Sample Hardware', [
          el('h1', {}, 'Sample Hardware'),
          el('button', { jsaction: 'pane.category' }, 'Hardware store'),
          el('span', { role: 'img', 'aria-label': '4.2 stars ' }),
          el('button', { 'aria-label': 'Write a review' }),
          el('span', { role: 'img', 'aria-label': '4.3 stars 8 Reviews' }),
          el('span', { 'aria-label': '15 reviews' }),
        ]),
      ]),
    );
    expect(place.rating).toBe(4.2);
    expect(place.reviewCount).toBeUndefined();
    // A count before any rating is not the header row either.
    const early = parsePlaceFromDom(
      fakeRoot([
        panel('Sample Hardware', [
          el('h1', {}, 'Sample Hardware'),
          el('span', { 'aria-label': '3 reviews' }),
          el('span', { role: 'img', 'aria-label': '4.2 stars' }),
          el('span', { 'aria-label': '72 reviews' }),
        ]),
      ]),
    );
    expect(early).toMatchObject({ rating: 4.2, reviewCount: 72 });
  });

  it('reads a rating and a count out of one label', () => {
    expect(readRatingLabel('4.9 stars 72 Reviews')).toEqual({ rating: 4.9, reviewCount: 72 });
    expect(readRatingLabel('4,3 estrelas')).toEqual({ rating: 4.3 });
    expect(readRatingLabel('1.234 avaliações')).toEqual({ reviewCount: 1234 });
    expect(readRatingLabel('Write a review')).toEqual({});
    expect(readRatingLabel(null)).toEqual({});
    expect(readRatingLabel('9 reviews '.repeat(40))).toEqual({});
  });

  // Result list and profile side by side: the page's first h1 is "Results".
  const sideBySide = fakeRoot([
    el('div', { role: 'main', 'aria-label': 'Results for hardware' }, '', [
      el('h1', {}, 'Results'),
      el('div', { role: 'feed' }, '', [
        el('h1', {}, 'Sponsored'),
        el('span', { role: 'img', 'aria-label': '2.1 stars' }),
        el('span', { 'aria-label': '7 reviews' }),
        el('button', { jsaction: 'pane.category' }, 'Advertised category'),
        el('a', { 'data-item-id': 'authority', href: 'https://advertiser.example' }),
      ]),
    ]),
    panel('Sample Hardware', [
      el('h1', {}, 'Sponsored'),
      el('h1', {}, 'Sample Hardware'),
      el('button', { jsaction: 'pane.wfvdle18.category' }, 'Hardware store'),
      el('span', { role: 'img', 'aria-label': '4.9 stars' }),
      el('span', { 'aria-label': '881 reviews' }),
      el('a', { 'data-item-id': 'authority', href: 'https://sample-hardware.example' }),
      el('button', { 'data-item-id': 'phone:tel:+15555550100' }),
      el('button', { 'data-item-id': 'address' }, '1 Invented Road'),
    ]),
  ]);

  it('with several h1s, picks the [role="main"] whose aria-label matches its h1', () => {
    const found = findProfilePanel(sideBySide);
    expect(found?.name).toBe('Sample Hardware');
    expect(found?.heading.textContent).toBe('Sample Hardware');
    expect(parsePlaceFromDom(sideBySide)).toEqual({
      name: 'Sample Hardware',
      primaryCategory: 'Hardware store',
      categories: ['Hardware store'],
      rating: 4.9,
      reviewCount: 881,
      website: 'https://sample-hardware.example',
      phone: '+15555550100',
      address: '1 Invented Road',
    });
  });

  it('a result list alone is not a profile ("Results" is never a business name)', () => {
    const listOnly = fakeRoot([
      el('div', { role: 'main', 'aria-label': 'Results for hardware' }, '', [
        el('h1', {}, 'Results'),
        el('button', { jsaction: 'pane.category' }, 'Some category'),
      ]),
    ]);
    expect(findProfilePanel(listOnly)).toBeNull();
    expect(parsePlaceFromDom(listOnly)).toEqual({});
    // An empty aria-label never matches an empty heading.
    expect(
      findProfilePanel(fakeRoot([el('div', { role: 'main', 'aria-label': '' }, '', [el('h1')])])),
    ).toBeNull();
  });

  it('without any labelled main (unknown layout) falls back to the first h1', () => {
    expect(
      parsePlaceFromDom(
        fakeRoot([el('h1', {}, 'Legacy Layout'), el('button', { jsaction: 'category' }, 'Cat')]),
      ),
    ).toEqual({ name: 'Legacy Layout', primaryCategory: 'Cat', categories: ['Cat'] });
  });

  it('never throws on empty or broken roots', () => {
    expect(parsePlaceFromDom(fakeRoot([]))).toEqual({});
    const throwing = {
      querySelector: () => {
        throw new Error('boom');
      },
      querySelectorAll: () => {
        throw new Error('boom');
      },
    };
    expect(parsePlaceFromDom(throwing)).toEqual({});
  });
});

describe('parsePlace fallback order and merge', () => {
  const ferragensDom = fakeRoot([
    el('h1', {}, 'Ferragens Estrela Ficticia'),
    el('span', { 'aria-label': '4,3 estrelas' }),
    el('span', { 'aria-label': '1.234 avaliações' }),
    el('a', { 'data-item-id': 'authority', href: 'https://ferragens-estrela.example' }),
    el('button', { 'data-item-id': 'phone:tel:+5521555500002' }),
  ]);

  it('uses network first', () => {
    const result = parsePlace({
      networkPayloads: [placePayload],
      appInitState: appStateHtml,
      dom: ferragensDom,
    });
    expect(result.source).toBe('network');
    expect(result.place).toEqual(expected);
    // `claimed` has no confirmed path: it stays unknown.
    expect(result.missing).toEqual(['claimed']);
  });

  it('falls back to app_state, filling gaps from the DOM of the same place', () => {
    const dom = fakeRoot([
      el('h1', {}, 'Padaria Lua Inventada'),
      el('a', { 'data-item-id': 'authority', href: 'https://padaria-lua-inventada.example' }),
    ]);
    const result = parsePlace({
      networkPayloads: ['not json', ")]}'\n[]"],
      appInitState: appStateHtml,
      dom,
    });
    expect(result.source).toBe('app_state');
    expect(result.place?.website).toBe('https://padaria-lua-inventada.example');
    expect(result.place?.cid).toBe('16406829232824261652');
    expect(result.missing).toEqual(['phone', 'claimed']);
  });

  it('accepts the bare state array as JSON text', () => {
    const state = JSON.stringify(extractAppInitializationState(appStateHtml));
    expect(parsePlace({ appInitState: state }).source).toBe('app_state');
  });

  it('falls back to the DOM alone', () => {
    const result = parsePlace({ dom: ferragensDom, appInitState: '<html></html>' });
    expect(result.source).toBe('dom');
    expect(result.place).toBeNull();
    expect(result.partial.name).toBe('Ferragens Estrela Ficticia');
    expect(result.missing).toContain('primaryCategory');
  });

  it('merges missing network fields from the DOM', () => {
    const result = parsePlace({ networkPayloads: [partialPayload], dom: ferragensDom });
    expect(result.source).toBe('network');
    expect(result.place).toMatchObject({
      name: 'Ferragens Estrela Ficticia',
      placeId: 'ChIJSyntheticFerragens0002',
      rating: 4.3,
      reviewCount: 1234,
      phone: '+5521555500002',
      website: 'https://ferragens-estrela.example',
    });
    expect(result.missing).toEqual(['claimed']);
  });

  it('does not merge a source describing another place', () => {
    const result = parsePlace({
      networkPayloads: [partialPayload],
      appInitState: appStateHtml,
      dom: fakeRoot([el('h1', {}, 'Outro Lugar'), el('span', { 'aria-label': '2 stars' })]),
    });
    expect(result.place?.name).toBe('Ferragens Estrela Ficticia');
    expect(result.place?.address).toContain('Avenida Imaginaria');
    expect(result.place?.rating).toBeUndefined();
    expect(result.missing).toEqual(['phone', 'website', 'rating', 'reviewCount', 'claimed']);
  });

  it('returns nulls when nothing is usable', () => {
    const result = parsePlace({ networkPayloads: ['garbage'] });
    expect(result).toMatchObject({ place: null, source: null, partial: {} });
    expect(result.missing).toContain('name');
    expect(parsePlace({}).place).toBeNull();
  });
});

describe('parseSearchResults', () => {
  it('parses the synthetic result list, skipping invalid entries and duplicates', () => {
    const results = parseSearchResults(searchPayload);
    expect(results.map((r) => r.name)).toEqual([
      'Padaria Lua Inventada',
      'Cafe Cometa Imaginario',
      'Confeitaria Nuvem Ficticia',
      'Doceria Patrocinada Ficticia',
    ]);
    expect(results[1]).toMatchObject({
      primaryCategory: 'Cafeteria',
      categories: ['Cafeteria', 'Padaria'],
      rating: 4.2,
      reviewCount: 57,
      placeId: 'ChIJSyntheticCafeCometa0003',
      cid: '2748',
      lat: -23.5601,
      lng: -46.6581,
    });
    expect(results[2]?.cid).toBeUndefined();
    for (const r of results) expect(PlaceDetailsSchema.safeParse(r).success).toBe(true);
  });

  it('ad + organic entry of the same place: keeps the organic one with every category', () => {
    const results = parseSearchResults(searchPayload);
    const padarias = results.filter((r) => r.featureId === expected.featureId);
    expect(padarias).toHaveLength(1);
    // The sponsored entry comes first in the payload and only has the primary category.
    expect(padarias[0]).toEqual(expected);
    // A sponsored entry without an organic twin is read through search.itemPlaceAlt.
    expect(results[3]).toMatchObject({
      name: 'Doceria Patrocinada Ficticia',
      categories: ['Doceria'],
      cid: '3567',
    });
    expect(results[3]?.placeId).toBeUndefined();
    // Reduced record: what it lacks (website, other categories) is unknown.
    expect(results.map((r) => r.partial)).toEqual([undefined, undefined, undefined, true]);
    // Without the alt path, sponsored entries are simply not read.
    const { 'search.itemPlaceAlt': _alt, ...paths } = DEFAULT_PARSER_MAP.paths;
    expect(parseSearchResults(searchPayload, { version: 1, paths }).map((r) => r.name)).toEqual([
      'Padaria Lua Inventada',
      'Cafe Cometa Imaginario',
      'Confeitaria Nuvem Ficticia',
    ]);
  });

  it('reads the review count from reviewCountAlt only when the main path gives nothing', () => {
    const node = (name: string, fid: string, rating: unknown[]) => {
      const n: unknown[] = Array(14).fill(null);
      n[4] = rating;
      n[10] = fid;
      n[11] = name;
      n[13] = ['A'];
      return n;
    };
    const root: unknown[] = Array(65).fill(null);
    const noCount = [...Array(7).fill(null), 4.9];
    root[64] = [
      [null, node('Logged out', '0x1:0x2', noCount)],
      [null, node('Elsewhere', '0x1:0x3', [null, null, 72, ...Array(4).fill(null), 4.9])],
      [null, node('Both', '0x1:0x4', [null, null, 5, ...Array(4).fill(null), 4.9, 70])],
    ];
    // The bundled map has no alternate position: no count is better than a wrong one.
    expect(DEFAULT_PARSER_MAP.paths).not.toHaveProperty('reviewCountAlt');
    expect(parseSearchResults(root).map((r) => r.reviewCount)).toEqual([undefined, undefined, 70]);
    const withAlt = {
      version: 2,
      paths: { ...DEFAULT_PARSER_MAP.paths, reviewCountAlt: [4, 2] },
    };
    expect(parseSearchResults(root, withAlt).map((r) => [r.rating, r.reviewCount])).toEqual([
      [4.9, undefined],
      [4.9, 72],
      [4.9, 70],
    ]);
  });

  it('organic entry first, ad later: the ad is dropped', () => {
    const node = (name: string, categories: string[]) => {
      const n: unknown[] = Array(14).fill(null);
      n[10] = '0x1:0x2';
      n[11] = name;
      n[13] = categories;
      return n;
    };
    const root: unknown[] = Array(65).fill(null);
    root[64] = [
      [null, node('Shop', ['A', 'B'])],
      [null, null, null, null, null, [...Array(15).fill(null), node('Shop', ['A'])]],
    ];
    expect(parseSearchResults(root)).toMatchObject([{ name: 'Shop', categories: ['A', 'B'] }]);
  });

  it('reads the optional list embedded in APP_INITIALIZATION_STATE', () => {
    expect(parseSearchResultsFromAppState(appStateHtml).map((r) => r.name)).toEqual([
      'Cafe Cometa Imaginario',
      'Doceria Patrocinada Ficticia',
    ]);
    expect(parseSearchResultsFromAppState('<html></html>')).toEqual([]);
    expect(parseSearchResultsFromAppState(undefined)).toEqual([]);
  });

  it('accepts a parsed root and honours search.* overrides', () => {
    const root = [null, [['x', 'Override Name', 'Cat']]];
    const map = {
      version: 1,
      paths: { 'search.list': [1], name: [5], 'search.name': [1], categories: [2] },
    };
    expect(parseSearchResults(root, map)).toEqual([
      { name: 'Override Name', primaryCategory: 'Cat', categories: ['Cat'] },
    ]);
  });

  it('returns [] for unusable input', () => {
    expect(parseSearchResults('garbage')).toEqual([]);
    expect(parseSearchResults(null)).toEqual([]);
    expect(parseSearchResults([0, 'not-a-list'])).toEqual([]);
    expect(parseSearchResults([], { version: 1, paths: {} })).toEqual([]);
  });
});

describe('parseSearchResults, single-place layout', () => {
  function node(name: string, categories: string[], featureId: string): unknown[] {
    const n: unknown[] = [];
    n[11] = name;
    n[13] = categories;
    n[10] = featureId;
    return n;
  }
  function entry(place: unknown[]): unknown[] {
    const e: unknown[] = [];
    e[14] = place;
    return e;
  }

  it('reads the place a search resolved to from the alternate list', () => {
    const root = [['query', [entry(node('Padaria Aurora', ['Bakery', 'Cafe'], '0x1:0x2'))]]];
    const results = parseSearchResults(`)]}'\n${JSON.stringify(root)}`);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      name: 'Padaria Aurora',
      primaryCategory: 'Bakery',
      categories: ['Bakery', 'Cafe'],
      featureId: '0x1:0x2',
    });
  });

  it('prefers the main list when it has results', () => {
    const root: unknown[] = [['query', [entry(node('Outra', ['Bakery'], '0x3:0x4'))]]];
    const main: unknown[] = [];
    main[1] = node('Principal', ['Dentist'], '0x5:0x6');
    root[64] = [main];
    expect(parseSearchResults(JSON.stringify(root)).map((p) => p.name)).toEqual(['Principal']);
  });
});

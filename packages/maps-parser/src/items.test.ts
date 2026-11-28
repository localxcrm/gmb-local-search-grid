import { ReviewItemSchema, type ParserMap } from '@gbp/shared';
import { describe, expect, it } from 'vitest';
import placePayload from '../fixtures/place-network.txt?raw';
import reviewsPage3 from '../fixtures/reviews-network-page3.txt?raw';
import reviewsPayload from '../fixtures/reviews-network.txt?raw';
import searchPayload from '../fixtures/search-results.txt?raw';
import updatesPage2 from '../fixtures/updates-network-page2.txt?raw';
import updatesPayload from '../fixtures/updates-network.txt?raw';
import {
  DEFAULT_PARSER_MAP,
  epochToMs,
  mergePosts,
  mergeReviews,
  normalizeCta,
  isBatchExecuteBody,
  parseAnyDate,
  parseFormattedDate,
  parsePosts,
  parsePostsPage,
  parsePostsFromDom,
  parseRelativeDate,
  parseReviews,
  parseReviewsPage,
  responseRoots,
  unwrapBatchExecute,
  parseReviewsFromDom,
  validateParserMap,
} from './index.js';
import { el, fakeRoot } from './test/fake-dom.js';

const NOW = Date.UTC(2026, 10, 18, 12);

describe('relative and absolute dates', () => {
  it.each([
    ['3 weeks ago', '2026-10-28'],
    ['a month ago', '2026-10-18'],
    ['an hour ago', '2026-11-18'],
    ['2 years ago', '2024-11-18'],
    ['Edited 5 days ago', '2026-11-13'],
    ['yesterday', '2026-11-17'],
    ['há 2 meses', '2026-09-18'],
    ['há um mês', '2026-10-18'],
    ['há uma semana', '2026-11-11'],
    ['3 dias atrás', '2026-11-15'],
    ['ontem', '2026-11-17'],
    ['hace un año', '2025-11-18'],
    ['hace 4 días', '2026-11-14'],
    ['ayer', '2026-11-17'],
  ])('%s → %s', (label, expected) => {
    expect(parseRelativeDate(label, NOW)).toBe(expected);
  });

  it.each(['Great place', '5 stars', 'há muito tempo', 'ago 3', '', '1000 days ago'])(
    'ignores %j',
    (label) => {
      expect(parseRelativeDate(label, NOW)).toBeUndefined();
    },
  );

  it('reads epoch seconds, milliseconds and microseconds', () => {
    const ms = Date.UTC(2026, 0, 2);
    expect(epochToMs(ms / 1000)).toBe(ms);
    expect(epochToMs(ms)).toBe(ms);
    expect(epochToMs(ms * 1000)).toBe(ms);
    expect(epochToMs(String(ms))).toBe(ms);
    expect(epochToMs(-1)).toBeUndefined();
    expect(epochToMs('soon')).toBeUndefined();
  });

  it('reads formatted calendar dates as exact days', () => {
    expect(parseFormattedDate('Nov 6, 2026')).toBe(Date.UTC(2026, 10, 6));
    expect(parseFormattedDate('November 6, 2026')).toBe(Date.UTC(2026, 10, 6));
    expect(parseFormattedDate('6 Nov 2026')).toBe(Date.UTC(2026, 10, 6));
    expect(parseFormattedDate('6 de nov. de 2026')).toBe(Date.UTC(2026, 10, 6));
    expect(parseFormattedDate('Feb 30, 2026')).toBeUndefined();
    expect(parseFormattedDate('Foo 6, 2026')).toBeUndefined();
    expect(parseFormattedDate('3 weeks ago')).toBeUndefined();
    expect(parseAnyDate(null, 'Nov 6, 2026', NOW)).toEqual({
      date: '2026-11-06',
      approximate: false,
    });
    // The epoch wins over the label.
    expect(parseAnyDate(Date.UTC(2026, 10, 1) / 1000, 'Nov 6, 2026', NOW)?.date).toBe('2026-11-01');
  });

  it('marks relative dates as approximate and refuses odd ones', () => {
    expect(parseAnyDate(Date.UTC(2026, 0, 2), undefined, NOW)).toEqual({
      date: '2026-01-02',
      approximate: false,
    });
    expect(parseAnyDate('2025-02-28', undefined, NOW)).toEqual({
      date: '2025-02-28',
      approximate: false,
    });
    expect(parseAnyDate(null, '2 weeks ago', NOW)).toEqual({
      date: '2026-11-04',
      approximate: true,
    });
    expect(parseAnyDate('2025-02-30', undefined, NOW)).toBeUndefined();
    expect(parseAnyDate(Date.UTC(1999, 0, 1), undefined, NOW)).toBeUndefined();
    expect(parseAnyDate(NOW + 10 * 86_400_000, undefined, NOW)).toBeUndefined();
  });
});

describe('batchexecute envelope', () => {
  const frame = (rpc: string, payload: unknown) =>
    JSON.stringify([['wrb.fr', rpc, JSON.stringify(payload), null, null, null, 'generic']]);

  it('unwraps the result frames of a length-prefixed body', () => {
    expect(isBatchExecuteBody(reviewsPayload)).toBe(true);
    const frames = unwrapBatchExecute(reviewsPayload);
    expect(frames).toHaveLength(1);
    expect(frames[0]?.rpcId).toBe('qv9Egd');
    const payload = frames[0]?.payload as unknown[];
    expect(payload[1]).toBe('synthetic-next-page-token-1');
    expect(Array.isArray(payload[2])).toBe(true);
  });

  it('reads several chunks, ignores wrong lengths and filters by rpc id', () => {
    const body = `)]}'\n\n999999\n${frame('aaa', [1])}\n7\n[["di",3]]\nnot a number\n${frame('bbb', { b: 2 })}\n`;
    expect(unwrapBatchExecute(body)).toEqual([
      { rpcId: 'aaa', payload: [1] },
      { rpcId: 'bbb', payload: { b: 2 } },
    ]);
    expect(unwrapBatchExecute(body, { rpcIds: ['bbb'] })).toEqual([
      { rpcId: 'bbb', payload: { b: 2 } },
    ]);
  });

  it('reads a body without length lines, pretty-printed or with brackets inside strings', () => {
    const inner = ['text with ] and [ and "quotes"\nand a new line', [1, 2]];
    const pretty = `)]}'\n${JSON.stringify(
      [
        ['wrb.fr', 'x', JSON.stringify(inner)],
        ['di', 1],
      ],
      null,
      2,
    )}`;
    expect(unwrapBatchExecute(pretty)).toEqual([{ rpcId: 'x', payload: inner }]);
  });

  it('tolerates garbage and never throws', () => {
    const truncated = reviewsPayload.slice(0, reviewsPayload.length / 2);
    expect(unwrapBatchExecute(truncated)).toEqual([]);
    const afterJunk = `)]}'\n\n12\n[["wrb.fr","x","{broken json",null]]\n[[[\n${frame('ok', [9])}`;
    expect(unwrapBatchExecute(afterJunk)).toEqual([{ rpcId: 'ok', payload: [9] }]);
    for (const junk of [
      undefined,
      null,
      42,
      {},
      '',
      'plain text',
      '[["wrb.fr"',
      '["wrb.fr",1,2]',
    ]) {
      expect(unwrapBatchExecute(junk)).toEqual([]);
    }
    expect(unwrapBatchExecute('[["wrb.fr",7,"[1]"],["wrb.fr","x",null]]')).toEqual([]);
  });

  it('responseRoots gives frame payloads, or the plain JSON root', () => {
    expect(responseRoots(`)]}'\n\n5\n${frame('x', [1, 2])}`)).toEqual([[1, 2]]);
    expect(responseRoots(")]}'\n[3]")).toEqual([[3]]);
    expect(responseRoots([4])).toEqual([[4]]);
    expect(responseRoots('garbage')).toEqual([]);
    expect(responseRoots(undefined)).toEqual([]);
  });
});

/** Builds one review entry in the real layout for ad-hoc tests. */
function rawReview(id: string, rating: number, text?: string): unknown[] {
  const content: unknown[] = Array(16).fill(null);
  content[0] = [rating];
  if (text !== undefined) content[15] = [[text]];
  return [[id, null, content, null]];
}

describe('parseReviews (captured responses)', () => {
  const reviews = parseReviews(reviewsPayload, DEFAULT_PARSER_MAP, { now: NOW });

  it('keeps valid entries in order, skipping invalid ones and duplicates', () => {
    expect(reviews.map((r) => r.id)).toEqual([
      'SyntheticReview0001',
      'SyntheticReview0002',
      'SyntheticReview0003',
      'SyntheticReview0008',
      'SyntheticReview0009',
      'SyntheticReview0010',
    ]);
    for (const r of reviews) expect(ReviewItemSchema.safeParse(r).success).toBe(true);
  });

  it('reads every field of a full entry (times in microseconds)', () => {
    expect(reviews[0]).toEqual({
      id: 'SyntheticReview0001',
      rating: 5,
      date: '2026-10-01',
      dateApproximate: false,
      text: 'Pão excelente e atendimento rápido. Recomendo o café da manhã!',
      ownerResponse: {
        text: 'Obrigado pela visita! Volte sempre.',
        date: '2026-10-03',
        dateApproximate: false,
      },
      localGuide: true,
      authorReviewCount: 57,
      photoCount: 2,
      hasText: true,
    });
  });

  it('converts relative dates approximately and flags them', () => {
    expect(reviews[1]).toMatchObject({
      date: '2026-10-28',
      dateApproximate: true,
      localGuide: false,
      authorReviewCount: 3,
      photoCount: 0,
      hasText: true,
    });
    expect(reviews[1]?.ownerResponse).toBeUndefined();
    expect(reviews[2]).toMatchObject({
      date: '2026-09-18',
      dateApproximate: true,
      ownerResponse: { date: '2026-10-18', dateApproximate: true },
    });
    // No author label and no count: unknown, not "false".
    expect(reviews[2]).not.toHaveProperty('localGuide');
    expect(reviews[2]).not.toHaveProperty('authorReviewCount');
  });

  it('rating-only review: no text, count from the label, time in seconds', () => {
    expect(reviews[3]).toEqual({
      id: 'SyntheticReview0008',
      rating: 3,
      date: '2026-07-15',
      dateApproximate: false,
      localGuide: false,
      authorReviewCount: 12,
      photoCount: 0,
      hasText: false,
    });
  });

  it('discards the author name, photo and profile link', () => {
    const json = JSON.stringify(reviews);
    for (const leaked of [
      'Autora Inventada Um',
      'Fictional Writer Two',
      'Pessoa Ficticia Tres',
      'Guia Imaginaria Nove',
      'synthetic-photo',
      'synthetic-review-photo',
      'lh3.example.invalid',
      '/maps/contrib/',
    ]) {
      expect(json).not.toContain(leaked);
    }
    for (const r of reviews) {
      expect(Object.keys(r).every((k) => k in ReviewItemSchema.shape)).toBe(true);
    }
    // No parser map key points at the author's name [0,1,4,5,0] or photo [0,1,4,5,1].
    const paths = Object.values(DEFAULT_PARSER_MAP.paths).map((p) => p.join(','));
    expect(paths).not.toContain('0,1,4,5,0');
    expect(paths).not.toContain('0,1,4,5,1');
  });

  it('says whether another page follows', () => {
    expect(parseReviewsPage(reviewsPayload, DEFAULT_PARSER_MAP, { now: NOW }).hasMore).toBe(true);
    const last = parseReviewsPage(reviewsPage3, DEFAULT_PARSER_MAP, { now: NOW });
    expect(last.reviews).toHaveLength(5);
    expect(last.hasMore).toBe(false);
    expect(parseReviewsPage(placePayload).hasMore).toBeUndefined();
    expect(parseReviewsPage('garbage')).toEqual({ reviews: [] });
  });

  it('accepts the batchexecute body, XSSI-prefixed JSON and parsed JSON alike', () => {
    const inner = unwrapBatchExecute(reviewsPayload)[0]?.payload;
    expect(parseReviews(inner, DEFAULT_PARSER_MAP, { now: NOW })).toEqual(reviews);
    expect(
      parseReviews(`)]}'\n${JSON.stringify(inner)}`, DEFAULT_PARSER_MAP, { now: NOW }),
    ).toEqual(reviews);
  });

  it('finds nothing in place, search and updates payloads, garbage or a map without review keys', () => {
    expect(parseReviews(placePayload, DEFAULT_PARSER_MAP, { now: NOW })).toEqual([]);
    expect(parseReviews(searchPayload, DEFAULT_PARSER_MAP, { now: NOW })).toEqual([]);
    expect(parseReviews(updatesPayload, DEFAULT_PARSER_MAP, { now: NOW })).toEqual([]);
    expect(parseReviews('not json')).toEqual([]);
    expect(parseReviews(null)).toEqual([]);
    const noKeys: ParserMap = { version: 3, paths: { name: [1] } };
    expect(parseReviews(reviewsPayload, noKeys, { now: NOW })).toEqual([]);
  });

  it('follows a remote map with other paths', () => {
    const remote = validateParserMap({
      version: 2,
      paths: { 'reviews.list': [0], 'reviews.id': [1], 'reviews.rating': [0] },
    });
    expect(remote.ok).toBe(true);
    if (!remote.ok) return;
    expect(parseReviews([[[4, 'x1']]], remote.map)).toEqual([
      { id: 'x1', rating: 4, dateApproximate: false, hasText: false },
    ]);
  });

  it('a boolean reviews.localGuide path wins over the label', () => {
    const map: ParserMap = {
      version: 2,
      paths: {
        'reviews.list': [0],
        'reviews.id': [0],
        'reviews.rating': [1],
        'reviews.localGuide': [2],
        'reviews.authorLabel': [3],
      },
    };
    expect(parseReviews([[['a', 5, false, 'Local Guide · 1,204 reviews']]], map)).toEqual([
      {
        id: 'a',
        rating: 5,
        dateApproximate: false,
        localGuide: false,
        authorReviewCount: 1204,
        hasText: false,
      },
    ]);
  });

  it('truncates very long texts', () => {
    const long = 'a'.repeat(5000);
    const [r] = parseReviews([null, null, [rawReview('long', 5, long)]], DEFAULT_PARSER_MAP, {
      now: NOW,
    });
    expect(r?.text).toHaveLength(2000);
  });
});

describe('parsePosts (captured responses)', () => {
  const posts = parsePosts(updatesPayload, DEFAULT_PARSER_MAP, { now: NOW });

  it('reads date (seconds or formatted), text, link, media and CTA', () => {
    expect(posts).toEqual([
      {
        id: '7000000000000000001',
        date: '2026-11-01',
        dateApproximate: false,
        text: 'Novo cardápio de outono: pães de abóbora e café com canela. Venha provar!',
        hasLink: true,
        hasMedia: true,
        ctaType: 'learn_more',
      },
      {
        id: '7000000000000000002',
        date: '2026-11-04',
        dateApproximate: false,
        text: 'Book a table for our weekend brunch.',
        hasLink: true,
        hasMedia: false,
        ctaType: 'book',
      },
      {
        id: '7000000000000000003',
        date: '2026-08-20',
        dateApproximate: false,
        hasLink: false,
        hasMedia: true,
      },
    ]);
  });

  it('says whether another page follows and accepts an empty response', () => {
    expect(parsePostsPage(updatesPayload, DEFAULT_PARSER_MAP, { now: NOW }).hasMore).toBe(true);
    const last = parsePostsPage(updatesPage2, DEFAULT_PARSER_MAP, { now: NOW });
    expect(last.posts).toHaveLength(4);
    expect(last.hasMore).toBe(false);
    expect(parsePostsPage(")]}'\n[]")).toEqual({ posts: [] });
  });

  it('finds nothing in place, search and reviews payloads', () => {
    expect(parsePosts(placePayload, DEFAULT_PARSER_MAP, { now: NOW })).toEqual([]);
    expect(parsePosts(searchPayload, DEFAULT_PARSER_MAP, { now: NOW })).toEqual([]);
    expect(parsePosts(reviewsPayload, DEFAULT_PARSER_MAP, { now: NOW })).toEqual([]);
    expect(parsePosts(42)).toEqual([]);
  });

  it('normalizes CTA labels', () => {
    expect(normalizeCta('Learn more')).toBe('learn_more');
    expect(normalizeCta('LEARN_MORE')).toBe('learn_more');
    expect(normalizeCta('Reservar')).toBe('book');
    expect(normalizeCta('Order online')).toBe('order');
    expect(normalizeCta('SHOP')).toBe('buy');
    expect(normalizeCta('Ligar agora')).toBe('call');
    expect(normalizeCta('Get offer')).toBe('get_offer');
    expect(normalizeCta('Something else')).toBe('other');
    expect(normalizeCta('')).toBeUndefined();
    expect(normalizeCta(3)).toBeUndefined();
  });

  it('merges lists without duplicates', () => {
    expect(mergePosts(posts, posts)).toHaveLength(3);
  });
});

describe('reviews and updates in the visible DOM', () => {
  const review = (id: string, children: ReturnType<typeof el>[]) =>
    el('div', { 'data-review-id': id }, '', children);

  const root = fakeRoot([
    review('dom-1', [
      el('button', {}, '', [el('span', {}, 'Nome Do Autor Ficticio')]),
      el('img', { src: 'https://lh3.example.invalid/dom-photo.jpg', alt: 'Foto de Nome' }),
      el('span', {}, 'Local Guide · 120 reviews'),
      el('span', { role: 'img', 'aria-label': '4 stars' }),
      el('span', {}, '2 weeks ago'),
      el('div', { 'data-expandable-section': '' }, 'Bom pão, preço justo.'),
      el('div', { 'data-owner-response': '' }, '', [
        el('span', {}, 'Response from the owner'),
        el('span', {}, 'a week ago'),
        el('div', { 'data-expandable-section': '' }, 'Thanks a lot!'),
      ]),
    ]),
    review('dom-2', [
      el('span', { role: 'img', 'aria-label': '1 star' }),
      el('span', {}, 'há 3 meses'),
    ]),
    review('dom-3', [el('span', {}, 'no rating here')]),
    review('dom-1', [el('span', { role: 'img', 'aria-label': '5 stars' })]),
    el('div', { 'data-post-id': 'post-dom-1' }, '', [
      el('span', {}, '3 days ago'),
      el('div', { 'data-expandable-section': '' }, 'Promoção de pão de queijo esta semana.'),
      el('img', { src: 'https://lh3.example.invalid/post.jpg' }),
      el('a', { href: 'https://padaria-lua-inventada.example/promo' }, 'Saiba mais'),
    ]),
    el('div', { 'data-post-id': 'post-dom-2' }, '', [el('span', {}, 'no date, no text')]),
  ]);

  it('reads visible reviews without the author identity', () => {
    const reviews = parseReviewsFromDom(root, { now: NOW });
    expect(reviews).toEqual([
      {
        id: 'dom-1',
        rating: 4,
        date: '2026-11-04',
        dateApproximate: true,
        text: 'Bom pão, preço justo.',
        ownerResponse: { text: 'Thanks a lot!', date: '2026-11-11', dateApproximate: true },
        localGuide: true,
        authorReviewCount: 120,
        hasText: true,
      },
      { id: 'dom-2', rating: 1, date: '2026-08-18', dateApproximate: true },
    ]);
    const json = JSON.stringify(reviews);
    expect(json).not.toContain('Nome Do Autor');
    expect(json).not.toContain('dom-photo');
  });

  it('reads visible updates', () => {
    expect(parsePostsFromDom(root, { now: NOW })).toEqual([
      {
        id: 'post-dom-1',
        date: '2026-11-15',
        dateApproximate: true,
        text: 'Promoção de pão de queijo esta semana.',
        hasLink: true,
        hasMedia: true,
        ctaType: 'learn_more',
      },
    ]);
  });

  it('never throws on a broken root', () => {
    const broken = {
      querySelectorAll: () => {
        throw new Error('boom');
      },
    };
    expect(parseReviewsFromDom(broken)).toEqual([]);
    expect(parsePostsFromDom(broken)).toEqual([]);
  });

  it('merges network and DOM reviews by id, filling missing fields', () => {
    const merged = mergeReviews(
      [{ id: 'a', rating: 5, dateApproximate: false }],
      [
        { id: 'a', rating: 5, date: '2026-01-01', dateApproximate: true, text: 'x' },
        { id: 'b', rating: 3, dateApproximate: false },
      ],
    );
    expect(merged).toEqual([
      { id: 'a', rating: 5, date: '2026-01-01', dateApproximate: true, text: 'x' },
      { id: 'b', rating: 3, dateApproximate: false },
    ]);
  });

  it('a version from a captured response replaces a poorer DOM version of the same review', () => {
    const dom = { id: 'a', rating: 5, date: '2026-11-04', dateApproximate: true, text: 'Cut…' };
    const net = {
      id: 'a',
      rating: 5,
      date: '2026-11-03',
      dateApproximate: false,
      text: 'Cut short no more',
      photoCount: 0,
      hasText: true,
      localGuide: false,
    };
    expect(mergeReviews([dom, { id: 'b', rating: 1, dateApproximate: false }], [net])).toEqual([
      net,
      { id: 'b', rating: 1, dateApproximate: false },
    ]);
    expect(mergeReviews([net], [dom])).toEqual([net]);
  });
});

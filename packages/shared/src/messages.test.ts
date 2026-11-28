import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  TabRuntimeStateSchema,
  messageResponseSchema,
  parseBackgroundMessage,
  parseContentMessage,
} from './messages.js';

describe('phase 3 message contracts', () => {
  it('accepts sidepanel/open with and without a view', () => {
    expect(parseContentMessage({ type: 'sidepanel/open' })).toEqual({ type: 'sidepanel/open' });
    expect(parseContentMessage({ type: 'sidepanel/open', view: 'audit' })).toEqual({
      type: 'sidepanel/open',
      view: 'audit',
    });
    expect(parseContentMessage({ type: 'sidepanel/open', view: 'admin' })).toBeNull();
  });

  it('accepts the new content requests', () => {
    for (const type of ['config/get-parser-map', 'tab/get-state', 'tab/analyze']) {
      expect(parseContentMessage({ type })).toEqual({ type });
    }
  });

  it('accepts tab/activate from the service worker', () => {
    expect(parseBackgroundMessage({ type: 'tab/activate' })).toEqual({ type: 'tab/activate' });
    expect(parseBackgroundMessage({ type: 'tab/analyze' })).toBeNull();
  });

  it('validates tab runtime state', () => {
    const state = { enabled: true, clickOnly: false, activated: false };
    expect(TabRuntimeStateSchema.parse(state)).toEqual(state);
    expect(TabRuntimeStateSchema.safeParse({ enabled: 'yes' }).success).toBe(false);
  });

  it('builds reply envelope schemas', () => {
    const schema = messageResponseSchema(z.number());
    expect(schema.safeParse({ ok: true, data: 1 }).success).toBe(true);
    expect(schema.safeParse({ ok: false, error: 'nope' }).success).toBe(true);
    expect(schema.safeParse({ ok: true, data: 'x' }).success).toBe(false);
    expect(schema.safeParse({ ok: false }).success).toBe(false);
  });
});

describe('phase 9 reviews and posts contracts', () => {
  const url = 'https://www.google.com/maps/place/Example/@1,2,15z';

  it('accepts reviews/loaded and strips author identity', () => {
    const msg = parseContentMessage({
      type: 'reviews/loaded',
      url,
      reviews: [
        {
          id: 'r1',
          rating: 5,
          date: '2026-01-02',
          dateApproximate: false,
          text: 'Great',
          authorName: 'Someone Real',
          authorPhoto: 'https://example.invalid/p.jpg',
          localGuide: true,
          authorReviewCount: 12,
        },
      ],
    });
    expect(msg).not.toBeNull();
    expect(JSON.stringify(msg)).not.toContain('Someone Real');
    expect(JSON.stringify(msg)).not.toContain('p.jpg');
  });

  it('keeps photoCount and hasText (both optional) and validates them', () => {
    const review = { id: 'r1', rating: 4, dateApproximate: false };
    const ok = parseContentMessage({
      type: 'reviews/loaded',
      url,
      reviews: [review, { ...review, id: 'r2', photoCount: 3, hasText: false }],
    });
    expect(ok?.type === 'reviews/loaded' && ok.reviews).toEqual([
      review,
      { ...review, id: 'r2', photoCount: 3, hasText: false },
    ]);
    for (const extra of [{ photoCount: -1 }, { photoCount: 1.5 }, { hasText: 'yes' }]) {
      expect(
        parseContentMessage({ type: 'reviews/loaded', url, reviews: [{ ...review, ...extra }] }),
      ).toBeNull();
    }
  });

  it('rejects malformed reviews and posts', () => {
    const bad = [
      { type: 'reviews/loaded', url, reviews: [{ id: 'r', rating: 6, dateApproximate: false }] },
      {
        type: 'reviews/loaded',
        url,
        reviews: [{ id: 'r', rating: 4, date: 'yesterday', dateApproximate: true }],
      },
      { type: 'posts/loaded', url, posts: [{ hasLink: true, hasMedia: false }] },
      {
        type: 'posts/loaded',
        url,
        posts: [{ dateApproximate: false, hasLink: 1, hasMedia: false }],
      },
      { type: 'posts/loaded', url: 'nope', posts: [] },
    ];
    for (const m of bad) expect(parseContentMessage(m)).toBeNull();
    expect(
      parseContentMessage({
        type: 'posts/loaded',
        url,
        posts: [{ dateApproximate: false, hasLink: true, hasMedia: false, ctaType: 'book' }],
      }),
    ).not.toBeNull();
  });
});

describe('"Load all" collection contracts', () => {
  const url = 'https://www.google.com/maps/place/Example/@1,2,15z';

  it('accepts start and cancel from the service worker', () => {
    expect(parseBackgroundMessage({ type: 'collect/start', kind: 'reviews', limit: 2000 })).toEqual(
      { type: 'collect/start', kind: 'reviews', limit: 2000 },
    );
    expect(
      parseBackgroundMessage({ type: 'collect/start', kind: 'posts', limit: 300, expected: 12 }),
    ).not.toBeNull();
    expect(parseBackgroundMessage({ type: 'collect/cancel' })).toEqual({ type: 'collect/cancel' });
    expect(parseBackgroundMessage({ type: 'collect/cancel', kind: 'posts' })).not.toBeNull();
    for (const bad of [
      { type: 'collect/start', kind: 'reviews' },
      { type: 'collect/start', kind: 'reviews', limit: 0 },
      { type: 'collect/start', kind: 'reviews', limit: 1_000_000 },
      { type: 'collect/start', kind: 'photos', limit: 10 },
      { type: 'collect/cancel', kind: 'photos' },
    ]) {
      expect(parseBackgroundMessage(bad)).toBeNull();
    }
    // A content script can never ask for a collection: it is not a content message.
    expect(parseContentMessage({ type: 'collect/start', kind: 'reviews', limit: 10 })).toBeNull();
  });

  it('accepts progress from the content script', () => {
    const progress = {
      type: 'collect/progress',
      url,
      kind: 'reviews',
      status: 'running',
      loaded: 320,
    };
    expect(parseContentMessage({ ...progress, expected: 881 })).toEqual({
      ...progress,
      expected: 881,
    });
    expect(
      parseContentMessage({ ...progress, status: 'partial', reason: 'stalled' }),
    ).not.toBeNull();
    for (const bad of [
      { ...progress, status: 'done' },
      { ...progress, reason: 'whatever' },
      { ...progress, loaded: -1 },
      { ...progress, url: 'nope' },
    ]) {
      expect(parseContentMessage(bad)).toBeNull();
    }
  });
});

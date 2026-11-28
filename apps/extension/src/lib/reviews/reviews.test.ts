import type { PostItem, ReviewItem } from '@gbp/shared';
import { describe, expect, it } from 'vitest';
import { computePostMetrics } from '../posts/metrics';
import {
  computeReviewMetrics,
  countInPeriod,
  filterReviews,
  isFiltering,
  monthlySeries,
  monthsAgo,
  perMonth,
  periodStart,
  reviewHasText,
  type ReviewFilter,
} from './metrics';
import { STOPWORDS, tokenize, topTerms } from './terms';

const NOW = Date.UTC(2026, 10, 18, 12);

const r = (
  id: string,
  rating: number,
  date?: string,
  extra: Partial<ReviewItem> = {},
): ReviewItem => ({
  id,
  rating,
  ...(date ? { date } : {}),
  dateApproximate: false,
  ...extra,
});

const REVIEWS: ReviewItem[] = [
  r('1', 5, '2026-11-10', {
    text: 'Great coffee and friendly staff. Great coffee!',
    ownerResponse: { text: 'Thanks!', date: '2026-11-12', dateApproximate: false },
  }),
  r('2', 4, '2026-11-01', { text: 'O café é ótimo e o atendimento rápido.' }),
  r('3', 1, '2026-09-20', {
    text: 'Cold coffee, slow service.',
    dateApproximate: true,
    ownerResponse: { text: 'Sorry', date: '2026-09-30', dateApproximate: false },
  }),
  r('4', 3, '2026-02-05', { ownerResponse: { text: 'Ok', dateApproximate: false } }),
  r('5', 5, undefined, { text: 'Cafe otimo, recomendo' }),
];

describe('review metrics', () => {
  const m = computeReviewMetrics(REVIEWS, NOW);

  it('averages ratings and counts the distribution', () => {
    expect(m.count).toBe(5);
    expect(m.avgRating).toBe(3.6);
    expect(m.distribution).toEqual({ 1: 1, 2: 0, 3: 1, 4: 1, 5: 2 });
    expect(m.dated).toBe(4);
    expect(m.approximateDates).toBe(1);
  });

  it('builds the monthly volume with empty months and mean rating', () => {
    expect(m.monthly[0]).toEqual({ month: '2026-02', count: 1, avgRating: 3 });
    expect(m.monthly.map((b) => b.month)).toEqual([
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
    ]);
    expect(m.monthly.find((b) => b.month === '2026-05')).toEqual({
      month: '2026-05',
      count: 0,
      avgRating: null,
    });
    expect(m.monthly.at(-1)).toEqual({ month: '2026-11', count: 2, avgRating: 4.5 });
    expect(
      monthlySeries([{ date: '2025-12-30' }, { date: '2026-01-02' }]).map((b) => b.month),
    ).toEqual(['2025-12', '2026-01']);
  });

  it('computes % answered and the mean response time from known dates only', () => {
    expect(m.responded).toBe(3);
    expect(m.responseRate).toBe(60);
    // (2 days + 10 days) / 2; review 4 has no response date.
    expect(m.avgResponseDays).toBe(6);
    expect(m.responseTimeSamples).toBe(2);
  });

  it('computes velocity over 3, 6 and 12 months', () => {
    expect(m.velocity).toEqual({ m3: 1, m6: 0.5, m12: 0.33 });
    expect(perMonth([{ date: '2026-11-17' }], NOW, 1)).toBe(1);
    expect(perMonth([{ date: '2027-01-01' }], NOW, 12)).toBe(0);
  });

  it('month windows keep their length at the end of a month', () => {
    // 31 May minus 3 months: there is no 31 February, so the last day of it.
    expect(monthsAgo(Date.UTC(2026, 4, 31, 12), 3)).toBe('2026-02-28');
    expect(monthsAgo(Date.UTC(2024, 4, 31, 12), 3)).toBe('2024-02-29');
    expect(monthsAgo(Date.UTC(2026, 2, 31), 1)).toBe('2026-02-28');
    expect(monthsAgo(Date.UTC(2026, 11, 31), 6)).toBe('2026-06-30');
    expect(monthsAgo(Date.UTC(2026, 0, 30), 12)).toBe('2025-01-30');
    expect(monthsAgo(NOW, 3)).toBe('2026-08-18');
    expect(periodStart(Date.UTC(2026, 7, 31), 'm6')).toBe('2026-02-28');
    // A review of 1 March is inside "the last 3 months" on 31 May.
    expect(perMonth([{ date: '2026-03-01' }], Date.UTC(2026, 4, 31, 12), 3)).toBeCloseTo(0.33, 2);
  });

  it('ignores dates whose month does not exist instead of never ending the series', () => {
    expect(
      monthlySeries([
        { date: '2026-13-01' },
        { date: '2026-00-10' },
        { date: 'soon' },
        { date: '2026-09-02' },
        { date: '2026-11-02' },
      ]).map((b) => [b.month, b.count]),
    ).toEqual([
      ['2026-09', 1],
      ['2026-10', 0],
      ['2026-11', 1],
    ]);
    expect(monthlySeries([{ date: '2026-13-01' }])).toEqual([]);
  });

  it('handles no reviews', () => {
    const empty = computeReviewMetrics([], NOW);
    expect(empty).toMatchObject({
      count: 0,
      avgRating: null,
      responseRate: null,
      avgResponseDays: null,
    });
    expect(empty.monthly).toEqual([]);
  });

  it('filters by rating, period and accent-insensitive term', () => {
    expect(filterReviews(REVIEWS, { ratings: [5] }).map((x) => x.id)).toEqual(['1', '5']);
    expect(
      filterReviews(REVIEWS, { from: '2026-09-01', to: '2026-11-05' }).map((x) => x.id),
    ).toEqual(['2', '3']);
    expect(filterReviews(REVIEWS, { term: 'CAFÉ' }).map((x) => x.id)).toEqual(['2', '5']);
    expect(filterReviews(REVIEWS, {})).toHaveLength(5);
  });
});

describe('review metrics: photos, text, authors and recent activity', () => {
  const RICH: ReviewItem[] = [
    r('a', 5, '2026-11-10', {
      text: 'Lovely',
      hasText: true,
      photoCount: 2,
      localGuide: true,
      authorReviewCount: 40,
      ownerResponse: { text: 'Thanks', dateApproximate: false },
    }),
    r('b', 4, '2026-10-25', {
      hasText: false,
      photoCount: 0,
      localGuide: false,
      authorReviewCount: 5,
    }),
    r('c', 3, '2026-07-01', { text: 'Fine', hasText: true, photoCount: 0, localGuide: false }),
    r('d', 2, '2025-12-01', { text: 'Meh', photoCount: 1, localGuide: true, authorReviewCount: 3 }),
    // Another source (e.g. DataForSEO): no photo count, no author data, no hasText flag.
    r('e', 1, '2024-01-01'),
    r('f', 5, undefined, { text: 'No date' }),
  ];
  const m = computeReviewMetrics(RICH, NOW);

  it('counts reviews with photos among the ones that say', () => {
    expect(m.withPhotos).toBe(2);
    expect(m.photosKnown).toBe(4);
  });

  it('counts rating-only reviews, by the flag or by the missing text', () => {
    expect(reviewHasText({ hasText: false, text: 'ignored' })).toBe(false);
    expect(reviewHasText({ text: '  ' })).toBe(false);
    expect(reviewHasText({ text: 'x' })).toBe(true);
    expect(m.withoutText).toBe(2); // b (flag) and e (no text)
  });

  it('counts Local Guides and averages the reviews written per author', () => {
    expect(m.localGuides).toBe(2);
    expect(m.authorsKnown).toBe(4);
    expect(m.avgAuthorReviews).toBe(16); // (40 + 5 + 3) / 3
    expect(m.authorCountSamples).toBe(3);
    expect(computeReviewMetrics([r('x', 5)], NOW).avgAuthorReviews).toBeNull();
  });

  it('counts the last 30 days, 6 and 12 months, with the monthly mean', () => {
    expect(m.recent).toEqual({ d30: 2, m6: 3, m12: 4 });
    expect(m.velocity.m6).toBe(0.5);
    expect(m.velocity.m12).toBe(0.33);
    expect(periodStart(NOW, 'd30')).toBe('2026-10-19');
    expect(periodStart(NOW, 'm6')).toBe('2026-05-18');
    expect(periodStart(NOW, 'm12')).toBe('2025-11-18');
    expect(countInPeriod([{ date: '2027-01-01' }, {}], NOW, 'm12')).toBe(0);
  });

  const ids = (filter: ReviewFilter) => filterReviews(RICH, filter, NOW).map((x) => x.id);

  it('filters with / without photo', () => {
    expect(ids({ photos: 'with' })).toEqual(['a', 'd']);
    expect(ids({ photos: 'without' })).toEqual(['b', 'c', 'e', 'f']);
  });

  it('filters with / without owner response', () => {
    expect(ids({ response: 'with' })).toEqual(['a']);
    expect(ids({ response: 'without' })).toEqual(['b', 'c', 'd', 'e', 'f']);
  });

  it('filters Local Guide / regular user', () => {
    expect(ids({ author: 'guide' })).toEqual(['a', 'd']);
    expect(ids({ author: 'regular' })).toEqual(['b', 'c', 'e', 'f']);
  });

  it('filters with text / rating only', () => {
    expect(ids({ text: 'without' })).toEqual(['b', 'e']);
    expect(ids({ text: 'with' })).toEqual(['a', 'c', 'd', 'f']);
  });

  it('filters by period and combines criteria', () => {
    expect(ids({ period: 'd30' })).toEqual(['a', 'b']);
    expect(ids({ period: 'm6' })).toEqual(['a', 'b', 'c']);
    expect(ids({ period: 'm12' })).toEqual(['a', 'b', 'c', 'd']);
    expect(ids({ period: 'm12', photos: 'with', author: 'guide', response: 'without' })).toEqual([
      'd',
    ]);
    expect(isFiltering({})).toBe(false);
    expect(isFiltering({ ratings: [], term: '  ' })).toBe(false);
    expect(isFiltering({ photos: 'without' })).toBe(true);
    expect(isFiltering({ period: 'd30' })).toBe(true);
  });
});

describe('top terms', () => {
  it('drops English and Portuguese stopwords and counts once per review', () => {
    const terms = topTerms([
      'The coffee is great and the coffee is hot',
      'Great coffee, great staff',
      'O café é muito bom e o pão fresco',
      'Café bom, pão fresco',
    ]);
    const byTerm = Object.fromEntries(terms.map((t) => [t.term, t]));
    expect(byTerm.coffee).toEqual({ term: 'coffee', count: 2, n: 1 });
    expect(byTerm.great?.count).toBe(2);
    expect(byTerm['great coffee']).toEqual({ term: 'great coffee', count: 1, n: 2 });
    expect(byTerm['pão fresco']).toEqual({ term: 'pão fresco', count: 2, n: 2 });
    expect(byTerm.café?.count).toBe(2);
    for (const stop of ['the', 'is', 'and', 'o', 'é', 'e', 'muito']) {
      expect(byTerm[stop], stop).toBeUndefined();
    }
    expect(STOPWORDS.has('nao')).toBe(true);
  });

  it('keeps at most `limit` terms, most frequent first, ties alphabetical', () => {
    const terms = topTerms(['alpha beta gamma', 'beta gamma', 'gamma'], 3);
    expect(terms.map((t) => t.term)).toEqual(['gamma', 'beta', 'beta gamma']);
    expect(topTerms(Array.from({ length: 50 }, (_, i) => `word${i}x unique${i}y`))).toHaveLength(
      20,
    );
  });

  it('never builds a bigram across sentences or numbers', () => {
    const terms = topTerms(['Coffee. Bread 2024 fresh']).map((t) => t.term);
    expect(terms).not.toContain('coffee bread');
    expect(terms).not.toContain('2024');
    expect(tokenize("Don't stop")).toEqual(['dont', 'stop']);
  });
});

describe('post metrics', () => {
  const p = (date: string | undefined, extra: Partial<PostItem> = {}): PostItem => ({
    ...(date ? { date } : {}),
    dateApproximate: false,
    hasLink: false,
    hasMedia: false,
    ...extra,
  });
  const posts: PostItem[] = [
    p('2026-10-01', { text: 'abcd', hasLink: true, ctaType: 'book' }),
    p('2026-11-08', { text: '🍞🍞', hasMedia: true, ctaType: 'learn_more' }),
    p(undefined, { text: 'x', hasMedia: true, ctaType: 'book' }),
    p('2026-06-15', { dateApproximate: true }),
  ];
  const m = computePostMetrics(posts, NOW);

  it('orders the timeline newest first with undated posts last', () => {
    expect(m.timeline.map((x) => x.date)).toEqual([
      '2026-11-08',
      '2026-10-01',
      '2026-06-15',
      undefined,
    ]);
  });

  it('computes rates, characters, CTAs and days since the last post', () => {
    expect(m).toMatchObject({
      count: 4,
      dated: 3,
      approximateDates: 1,
      avgChars: 2, // (4 + 2 + 1) / 3, emoji counted as one character
      linkRate: 25,
      mediaRate: 50,
      daysSinceLast: 10,
    });
    expect(m.ctas).toEqual([
      { cta: 'book', count: 2 },
      { cta: 'learn_more', count: 1 },
    ]);
    expect(m.perMonth).toEqual({ m3: 0.67, m6: 0.5, m12: 0.25 });
    expect(m.monthly.map((b) => b.count)).toEqual([1, 0, 0, 0, 1, 1]);
  });

  it('handles no posts', () => {
    expect(computePostMetrics([], NOW)).toMatchObject({
      count: 0,
      avgChars: null,
      linkRate: null,
      daysSinceLast: null,
    });
  });
});

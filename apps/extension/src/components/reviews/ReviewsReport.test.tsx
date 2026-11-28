// @vitest-environment happy-dom
import type { ReviewItem } from '@gbp/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { click, mount } from '@/test/react';
import { ReviewsReport } from './ReviewsReport';

const NOW = Date.UTC(2026, 10, 18, 12);

const REVIEWS: ReviewItem[] = [
  {
    id: 'a',
    rating: 5,
    date: '2026-11-10',
    dateApproximate: false,
    text: 'Lovely bread',
    hasText: true,
    photoCount: 2,
    localGuide: true,
    authorReviewCount: 40,
    ownerResponse: { text: 'Thanks', dateApproximate: false },
  },
  {
    id: 'b',
    rating: 4,
    date: '2026-10-25',
    dateApproximate: false,
    hasText: false,
    photoCount: 0,
    localGuide: false,
    authorReviewCount: 6,
  },
  {
    id: 'c',
    rating: 2,
    date: '2025-12-01',
    dateApproximate: false,
    text: 'Slow',
    hasText: true,
    photoCount: 0,
    localGuide: false,
    authorReviewCount: 2,
  },
];

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

const stat = (id: string) => view?.$(`[data-testid=${id}]`)?.textContent ?? '';
const option = (group: string, value: string) =>
  view?.$(`[data-filter=${group}] [data-option=${value}]`) ?? null;
const shown = () => view?.container.querySelectorAll('[data-testid=reviews-list] li').length;
const filtered = () => stat('reviews-filtered');

describe('ReviewsReport', () => {
  it('shows photo, text, Local Guide, author and recent-activity metrics', () => {
    view = mount(<ReviewsReport reviews={REVIEWS} now={NOW} />);
    expect(stat('reviews-with-photos')).toBe('With photos1');
    expect(stat('reviews-no-text')).toBe('Rating only (no text)1');
    expect(stat('reviews-local-guides')).toBe('By Local Guides1');
    expect(stat('reviews-author-avg')).toBe('Avg. reviews per author16.0');
    expect(stat('reviews-last30')).toBe('Last 30 days2');
    expect(stat('reviews-last6m')).toBe('Last 6 months2 (0.3/mo)');
    expect(stat('reviews-last12m')).toBe('Last 12 months3 (0.3/mo)');
    const first = view.$('[data-testid=reviews-list] li')?.textContent ?? '';
    expect(first).toContain('Local Guide');
    expect(first).toContain('2 photos');
  });

  it('says "n of known" when only some reviews carry the data, and a dash when none does', () => {
    const plain: ReviewItem = { id: 'z', rating: 3, dateApproximate: false, text: 'Other source' };
    view = mount(<ReviewsReport reviews={[...REVIEWS, plain]} now={NOW} />);
    expect(stat('reviews-with-photos')).toBe('With photos1 of 3');
    expect(stat('reviews-local-guides')).toBe('By Local Guides1 of 3');
    view.unmount();
    view = mount(<ReviewsReport reviews={[plain]} now={NOW} />);
    expect(stat('reviews-with-photos')).toBe('With photos—');
    expect(stat('reviews-author-avg')).toBe('Avg. reviews per author—');
  });

  it('filters by photo, response, author and period; pressing again clears', async () => {
    view = mount(<ReviewsReport reviews={REVIEWS} now={NOW} />);
    expect(shown()).toBe(3);

    await click(option('photos', 'with'));
    expect(option('photos', 'with')?.getAttribute('aria-pressed')).toBe('true');
    expect(filtered()).toBe('1 of 3 reviews match the filters.');
    await click(option('photos', 'without'));
    expect(option('photos', 'with')?.getAttribute('aria-pressed')).toBe('false');
    expect(filtered()).toBe('2 of 3 reviews match the filters.');
    await click(option('photos', 'without'));
    expect(view.$('[data-testid=reviews-filtered]')).toBeNull();

    await click(option('response', 'without'));
    expect(shown()).toBe(2);
    await click(option('author', 'regular'));
    expect(shown()).toBe(2);
    await click(option('period', 'd30'));
    expect(filtered()).toBe('1 of 3 reviews match the filters.');
    // The metrics follow the filter.
    expect(stat('reviews-no-text')).toBe('Rating only (no text)1');
    await click(option('text', 'with'));
    expect(shown()).toBe(0);

    const clear = [...view.container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Clear filters',
    );
    await click(clear ?? null);
    expect(shown()).toBe(3);
    expect(view.container.querySelectorAll('[data-filter] [aria-pressed=true]')).toHaveLength(0);

    await click(option('response', 'with'));
    await click(option('author', 'guide'));
    await click(option('period', 'm12'));
    expect(filtered()).toBe('1 of 3 reviews match the filters.');
  });
});

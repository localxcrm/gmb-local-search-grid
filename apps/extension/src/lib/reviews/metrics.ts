import type { ReviewItem } from '@gbp/shared';
import { foldText, topTerms, type TermCount } from './terms';

/**
 * Review Audit metrics. Pure functions over minimized `ReviewItem`s, shared by
 * both sources ("loaded in your browser" and DataForSEO). Dates may be
 * approximate (from labels like "3 weeks ago"); the counts of approximate
 * dates are reported so the UI can say so.
 */

const DAY_MS = 86_400_000;
export const MAX_MONTHS = 120;
export const RATINGS = [1, 2, 3, 4, 5] as const;

export interface MonthBucket {
  /** `YYYY-MM`. */
  month: string;
  count: number;
  /** null for a month without reviews. */
  avgRating: number | null;
}

export interface ReviewMetrics {
  count: number;
  avgRating: number | null;
  distribution: Record<(typeof RATINGS)[number], number>;
  /** Reviews with a date, and how many of those dates are approximate. */
  dated: number;
  approximateDates: number;
  /** Every month from the first to the last dated review (at most the last 120). */
  monthly: MonthBucket[];
  responded: number;
  /** % of reviews with an owner response, null without reviews. */
  responseRate: number | null;
  /** Mean days between a review and its response, when both dates are known. */
  avgResponseDays: number | null;
  responseTimeSamples: number;
  /** Reviews per month over the last 3, 6 and 12 months. */
  velocity: { m3: number; m6: number; m12: number };
  /** Reviews dated within the last 30 days, 6 months and 12 months. */
  recent: { d30: number; m6: number; m12: number };
  /** Reviews with at least one photo attached, out of `photosKnown` that say so. */
  withPhotos: number;
  photosKnown: number;
  /** Rating-only reviews (no written text). */
  withoutText: number;
  /** Reviews by Local Guides, out of `authorsKnown` whose author type is known. */
  localGuides: number;
  authorsKnown: number;
  /** Mean number of reviews written by each author, over `authorCountSamples` authors. */
  avgAuthorReviews: number | null;
  authorCountSamples: number;
  topTerms: TermCount[];
}

const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;

export function dayMs(isoDate: string): number {
  return Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`);
}

/** First day (`YYYY-MM-DD`) of the window covering the last `months` months. */
export function monthsAgo(now: number, months: number): string {
  const d = new Date(now);
  const day = d.getUTCDate();
  // Day 1 first: on the 29th to 31st `setUTCMonth` would spill into the next
  // month (31 May minus 3 months is not 3 March). Then the same day, or the
  // last one of a shorter month.
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d.toISOString().slice(0, 10);
}

function monthKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}

/** `YYYY-MM` with a real month; anything else would never reach the end of the series. */
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

function nextMonth(key: string): string {
  const [y, m] = key.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/** Monthly volume and mean rating, months without reviews included as zero. */
export function monthlySeries(
  items: ReadonlyArray<{ date?: string; rating?: number }>,
): MonthBucket[] {
  const sums = new Map<string, { count: number; sum: number; rated: number }>();
  for (const r of items) {
    if (!r.date) continue;
    const key = monthKey(r.date);
    if (!MONTH_KEY.test(key)) continue;
    const s = sums.get(key) ?? { count: 0, sum: 0, rated: 0 };
    s.count++;
    if (typeof r.rating === 'number') {
      s.sum += r.rating;
      s.rated++;
    }
    sums.set(key, s);
  }
  const keys = [...sums.keys()].sort();
  if (keys.length === 0) return [];
  const out: MonthBucket[] = [];
  const last = keys[keys.length - 1] as string;
  for (let key = keys[0] as string; key <= last; key = nextMonth(key)) {
    const s = sums.get(key);
    out.push({
      month: key,
      count: s?.count ?? 0,
      avgRating: s && s.rated > 0 ? round(s.sum / s.rated) : null,
    });
  }
  return out.slice(-MAX_MONTHS);
}

/** Review periods offered as quick filters and recent-activity counts. */
export const PERIODS = ['d30', 'm6', 'm12'] as const;
export type Period = (typeof PERIODS)[number];

/** First day (`YYYY-MM-DD`) of a period ending at `now`. */
export function periodStart(now: number, period: Period): string {
  if (period === 'd30') return new Date(now - 30 * DAY_MS).toISOString().slice(0, 10);
  return monthsAgo(now, period === 'm6' ? 6 : 12);
}

/** Items dated within a period ending at `now` (approximate dates included). */
export function countInPeriod(
  items: ReadonlyArray<{ date?: string }>,
  now: number,
  period: Period,
): number {
  const from = dayMs(periodStart(now, period));
  return items.filter((r) => r.date && dayMs(r.date) >= from && dayMs(r.date) <= now).length;
}

/** Whether a review has written text: the source's own flag, else the text itself. */
export function reviewHasText(r: Pick<ReviewItem, 'hasText' | 'text'>): boolean {
  return r.hasText ?? Boolean(r.text?.trim());
}

/** Items per month over the last `months` months (by date, approximate ones included). */
export function perMonth(
  items: ReadonlyArray<{ date?: string }>,
  now: number,
  months: number,
): number {
  const from = dayMs(monthsAgo(now, months));
  const n = items.filter((r) => r.date && dayMs(r.date) >= from && dayMs(r.date) <= now).length;
  return round(n / months);
}

export function computeReviewMetrics(
  reviews: readonly ReviewItem[],
  now: number,
  termLimit = 20,
): ReviewMetrics {
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  let dated = 0;
  let approximateDates = 0;
  let responded = 0;
  let responseDays = 0;
  let responseTimeSamples = 0;
  let withPhotos = 0;
  let photosKnown = 0;
  let withoutText = 0;
  let localGuides = 0;
  let authorsKnown = 0;
  let authorReviews = 0;
  let authorCountSamples = 0;
  for (const r of reviews) {
    if (r.photoCount !== undefined) {
      photosKnown++;
      if (r.photoCount > 0) withPhotos++;
    }
    if (!reviewHasText(r)) withoutText++;
    if (r.localGuide !== undefined) {
      authorsKnown++;
      if (r.localGuide) localGuides++;
    }
    if (r.authorReviewCount !== undefined) {
      authorReviews += r.authorReviewCount;
      authorCountSamples++;
    }
    distribution[r.rating as 1 | 2 | 3 | 4 | 5]++;
    sum += r.rating;
    if (r.date) {
      dated++;
      if (r.dateApproximate) approximateDates++;
    }
    if (r.ownerResponse) {
      responded++;
      if (r.date && r.ownerResponse.date) {
        const days = (dayMs(r.ownerResponse.date) - dayMs(r.date)) / DAY_MS;
        if (days >= 0) {
          responseDays += days;
          responseTimeSamples++;
        }
      }
    }
  }
  const count = reviews.length;
  return {
    count,
    avgRating: count > 0 ? round(sum / count) : null,
    distribution,
    dated,
    approximateDates,
    monthly: monthlySeries(reviews),
    responded,
    responseRate: count > 0 ? round((responded / count) * 100, 1) : null,
    avgResponseDays: responseTimeSamples > 0 ? round(responseDays / responseTimeSamples, 1) : null,
    responseTimeSamples,
    velocity: {
      m3: perMonth(reviews, now, 3),
      m6: perMonth(reviews, now, 6),
      m12: perMonth(reviews, now, 12),
    },
    recent: {
      d30: countInPeriod(reviews, now, 'd30'),
      m6: countInPeriod(reviews, now, 'm6'),
      m12: countInPeriod(reviews, now, 'm12'),
    },
    withPhotos,
    photosKnown,
    withoutText,
    localGuides,
    authorsKnown,
    avgAuthorReviews: authorCountSamples > 0 ? round(authorReviews / authorCountSamples, 1) : null,
    authorCountSamples,
    topTerms: topTerms(reviews.map((r) => r.text ?? '').filter(Boolean), termLimit),
  };
}

export interface ReviewFilter {
  /** Keep only these star ratings (empty or omitted: all). */
  ratings?: readonly number[];
  /** Inclusive `YYYY-MM-DD` bounds; reviews without a date are left out when set. */
  from?: string;
  to?: string;
  /** Only reviews dated within this period ending at `now` (needs the `now` argument). */
  period?: Period;
  /** Accent- and case-insensitive substring of the review text. */
  term?: string;
  /** With at least one photo attached / with none (or not known to have one). */
  photos?: 'with' | 'without';
  /** With / without a response from the owner. */
  response?: 'with' | 'without';
  /** Written by a Local Guide / by a regular user (or not known to be a guide). */
  author?: 'guide' | 'regular';
  /** With written text / rating only. */
  text?: 'with' | 'without';
}

/** True when at least one criterion of the filter is set. */
export function isFiltering(filter: ReviewFilter): boolean {
  return Boolean(
    (filter.ratings && filter.ratings.length > 0) ||
    filter.from ||
    filter.to ||
    filter.period ||
    filter.term?.trim() ||
    filter.photos ||
    filter.response ||
    filter.author ||
    filter.text,
  );
}

export function filterReviews(
  reviews: readonly ReviewItem[],
  filter: ReviewFilter,
  now: number = Date.now(),
): ReviewItem[] {
  const ratings = filter.ratings && filter.ratings.length > 0 ? new Set(filter.ratings) : null;
  const term = filter.term?.trim() ? foldText(filter.term.trim()) : '';
  const periodFrom = filter.period ? periodStart(now, filter.period) : undefined;
  const today = new Date(now).toISOString().slice(0, 10);
  return reviews.filter((r) => {
    const day = r.date?.slice(0, 10);
    if (ratings && !ratings.has(r.rating)) return false;
    if (filter.from && (!day || day < filter.from)) return false;
    if (filter.to && (!day || day > filter.to)) return false;
    if (periodFrom && (!day || day < periodFrom || day > today)) return false;
    if (term && !foldText(r.text ?? '').includes(term)) return false;
    if (filter.photos && (r.photoCount ?? 0) > 0 !== (filter.photos === 'with')) return false;
    if (filter.response && Boolean(r.ownerResponse) !== (filter.response === 'with')) return false;
    if (filter.author && (r.localGuide === true) !== (filter.author === 'guide')) return false;
    if (filter.text && reviewHasText(r) !== (filter.text === 'with')) return false;
    return true;
  });
}

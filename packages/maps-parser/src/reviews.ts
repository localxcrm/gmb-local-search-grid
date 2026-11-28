import {
  MAX_REVIEW_TEXT_CHARS,
  ReviewItemSchema,
  type ParserMap,
  type ReviewItem,
} from '@gbp/shared';
import { parseAnyDate, parseRelativeDate } from './dates.js';
import {
  attrOf,
  boolOf,
  cleanText,
  countOf,
  idText,
  queryAll,
  queryOne,
  textOf,
  type DomItemLike,
  type DomItemsRootLike,
  type ItemParseOptions,
} from './items.js';
import { responseRoots } from './batchexecute.js';
import { pathFor, resolveParserMap } from './parser-map.js';
import { getAtPath } from './path.js';

/** Upper bound on review entries read from one response or page. */
export const MAX_REVIEWS_PER_SOURCE = 500;

/**
 * Parser map keys for reviews. `reviews.list` and `reviews.nextToken` are
 * relative to the response root (for a batchexecute body: the payload of each
 * result frame); every other key is relative to one review entry. The
 * author's name and photo also sit in each entry but no key reads them: they
 * are dropped on purpose (PII minimization).
 *
 * `reviews.photos` is the array of photos attached to the review (its length
 * becomes `photoCount`). `reviews.authorLabel` is the line under the author
 * ("Local Guide · 8 reviews", "4 reviews"): it only yields `localGuide` and,
 * when `reviews.authorReviewCount` gives nothing, the review count.
 * `reviews.localGuide` (a boolean) wins over the label when a map defines it.
 * Times are epoch numbers in seconds, milliseconds or microseconds; the unit
 * is detected from the magnitude (see `epochToMs`).
 */
export const REVIEW_KEYS = {
  list: 'reviews.list',
  nextToken: 'reviews.nextToken',
  id: 'reviews.id',
  rating: 'reviews.rating',
  text: 'reviews.text',
  time: 'reviews.time',
  relativeDate: 'reviews.relativeDate',
  ownerText: 'reviews.ownerText',
  ownerTime: 'reviews.ownerTime',
  ownerRelativeDate: 'reviews.ownerRelativeDate',
  localGuide: 'reviews.localGuide',
  authorReviewCount: 'reviews.authorReviewCount',
  authorLabel: 'reviews.authorLabel',
  photos: 'reviews.photos',
} as const;

function at(entry: unknown, map: ParserMap, key: string): unknown {
  const path = pathFor(map, key);
  return path ? getAtPath(entry, path) : undefined;
}

function ratingOf(value: unknown): number | undefined {
  const n = typeof value === 'string' ? Number(value.trim().replace(',', '.')) : value;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 5 ? n : undefined;
}

/** Builds a validated, minimized review; null when id or rating is missing. */
function buildReview(fields: {
  id?: string;
  rating?: number;
  text?: string;
  date?: { date: string; approximate: boolean };
  ownerText?: string;
  ownerDate?: { date: string; approximate: boolean };
  localGuide?: boolean;
  authorReviewCount?: number;
  photoCount?: number;
  hasText?: boolean;
}): ReviewItem | null {
  if (!fields.id || fields.rating === undefined) return null;
  const review: ReviewItem = {
    id: fields.id,
    rating: fields.rating,
    dateApproximate: fields.date?.approximate ?? false,
    ...(fields.date ? { date: fields.date.date } : {}),
    ...(fields.text ? { text: fields.text } : {}),
    ...(fields.ownerText || fields.ownerDate
      ? {
          ownerResponse: {
            dateApproximate: fields.ownerDate?.approximate ?? false,
            ...(fields.ownerText ? { text: fields.ownerText } : {}),
            ...(fields.ownerDate ? { date: fields.ownerDate.date } : {}),
          },
        }
      : {}),
    ...(fields.localGuide !== undefined ? { localGuide: fields.localGuide } : {}),
    ...(fields.authorReviewCount !== undefined
      ? { authorReviewCount: fields.authorReviewCount }
      : {}),
    ...(fields.photoCount !== undefined ? { photoCount: fields.photoCount } : {}),
    ...(fields.hasText !== undefined ? { hasText: fields.hasText } : {}),
  };
  const parsed = ReviewItemSchema.safeParse(review);
  return parsed.success ? parsed.data : null;
}

function dedupe(reviews: Array<ReviewItem | null>): ReviewItem[] {
  const seen = new Set<string>();
  const out: ReviewItem[] = [];
  for (const r of reviews) {
    if (!r || seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
  }
  return out;
}

const LOCAL_GUIDE = /\b(local guide|guia local)\b/i;
const AUTHOR_COUNT = /(\d[\d.,]*)\s*(?:reviews?|avaliaç(?:ão|ões)|reseñas?|opiniones)\b/i;

function labelCount(label: string | undefined): number | undefined {
  const digits = label ? AUTHOR_COUNT.exec(label)?.[1]?.replace(/\D/g, '') : undefined;
  return digits ? countOf(digits) : undefined;
}

function entryToReview(entry: unknown, map: ParserMap, now: number): ReviewItem | null {
  if (!Array.isArray(entry)) return null;
  const get = (key: string) => at(entry, map, key);
  const label = cleanText(get(REVIEW_KEYS.authorLabel), 120);
  const text = cleanText(get(REVIEW_KEYS.text), MAX_REVIEW_TEXT_CHARS);
  const photos = get(REVIEW_KEYS.photos);
  return buildReview({
    id: idText(get(REVIEW_KEYS.id)),
    rating: ratingOf(get(REVIEW_KEYS.rating)),
    text,
    date: parseAnyDate(get(REVIEW_KEYS.time), get(REVIEW_KEYS.relativeDate), now),
    ownerText: cleanText(get(REVIEW_KEYS.ownerText), MAX_REVIEW_TEXT_CHARS),
    ownerDate: parseAnyDate(get(REVIEW_KEYS.ownerTime), get(REVIEW_KEYS.ownerRelativeDate), now),
    localGuide:
      boolOf(get(REVIEW_KEYS.localGuide)) ?? (label ? LOCAL_GUIDE.test(label) : undefined),
    authorReviewCount: countOf(get(REVIEW_KEYS.authorReviewCount)) ?? labelCount(label),
    ...(pathFor(map, REVIEW_KEYS.photos)
      ? { photoCount: Array.isArray(photos) ? Math.min(photos.length, 1000) : 0 }
      : {}),
    hasText: text !== undefined,
  });
}

export interface ReviewsPage {
  reviews: ReviewItem[];
  /**
   * Whether the response says more pages exist: true when it carries a next
   * page token, false when it is a reviews response without one, undefined
   * when the body is not a reviews response (or the map has no token path).
   */
  hasMore?: boolean;
}

/**
 * Reviews of one captured response plus whether another page follows.
 * Accepts the raw batchexecute body, XSSI-prefixed JSON or parsed JSON.
 * Never throws.
 */
export function parseReviewsPage(
  root: unknown,
  parserMap?: ParserMap,
  options: ItemParseOptions = {},
): ReviewsPage {
  try {
    const map = resolveParserMap(parserMap);
    const now = options.now ?? Date.now();
    const listPath = pathFor(map, REVIEW_KEYS.list);
    if (!listPath) return { reviews: [] };
    const tokenPath = pathFor(map, REVIEW_KEYS.nextToken);
    const found: Array<ReviewItem | null> = [];
    let hasMore: boolean | undefined;
    for (const data of responseRoots(root)) {
      const list = getAtPath(data, listPath);
      if (!Array.isArray(list)) continue;
      const before = found.length;
      for (const entry of list.slice(0, MAX_REVIEWS_PER_SOURCE - before)) {
        found.push(entryToReview(entry, map, now));
      }
      // Only a frame that really held reviews may say anything about paging.
      if (tokenPath && found.slice(before).some((r) => r !== null)) {
        const token = getAtPath(data, tokenPath);
        hasMore = typeof token === 'string' && token.length > 0;
      }
    }
    const reviews = dedupe(found);
    return hasMore === undefined ? { reviews } : { reviews, hasMore };
  } catch {
    return { reviews: [] };
  }
}

/**
 * Reviews from a captured response: the raw batchexecute body, raw text with
 * an XSSI prefix, or parsed JSON. Entries without an id or a 1–5 rating are
 * skipped; duplicates (same id) are dropped. Never throws.
 */
export function parseReviews(
  root: unknown,
  parserMap?: ParserMap,
  options: ItemParseOptions = {},
): ReviewItem[] {
  return parseReviewsPage(root, parserMap, options).reviews;
}

/**
 * Selectors of the reviews the user has on screen. `[data-review-id]` is
 * confirmed on the live page (2026-11-18); the inner selectors are not.
 * Only the listed fields are read; the author's name and photo are never
 * touched.
 */
export const DOM_REVIEW_SELECTORS = {
  item: '[data-review-id]',
  rating: '[role="img"][aria-label]',
  text: '[data-expandable-section]',
  ownerResponse: '[data-owner-response]',
  label: 'span',
} as const;

const STAR_LABEL = /(\d)(?:[.,]0)?\s*(?:\/\s*5|out of 5|de 5|stars?|estrelas?|estrellas?)/i;
const MAX_LABELS = 60;

function domRating(item: DomItemLike): number | undefined {
  const label = attrOf(queryOne(item, DOM_REVIEW_SELECTORS.rating), 'aria-label');
  const m = label ? STAR_LABEL.exec(label) : null;
  return m?.[1] ? ratingOf(Number(m[1])) : undefined;
}

function domDate(scope: DomItemLike, now: number) {
  for (const span of queryAll(scope, DOM_REVIEW_SELECTORS.label).slice(0, MAX_LABELS)) {
    const rel = parseRelativeDate(textOf(span), now);
    if (rel) return { date: rel, approximate: true };
  }
  return undefined;
}

/**
 * Reviews currently rendered in the page (the ones the user scrolled to).
 * Pure function of the given root. Never throws.
 */
export function parseReviewsFromDom(
  root: DomItemsRootLike,
  options: ItemParseOptions = {},
): ReviewItem[] {
  try {
    const now = options.now ?? Date.now();
    const items = queryAll(root, DOM_REVIEW_SELECTORS.item).slice(0, MAX_REVIEWS_PER_SOURCE);
    return dedupe(
      items.map((item) => {
        const owner = queryOne(item, DOM_REVIEW_SELECTORS.ownerResponse) as DomItemLike | null;
        const ownerText =
          owner && typeof owner.querySelector === 'function'
            ? cleanText(textOf(queryOne(owner, DOM_REVIEW_SELECTORS.text)), MAX_REVIEW_TEXT_CHARS)
            : undefined;
        const ownerDate =
          owner && typeof owner.querySelectorAll === 'function' ? domDate(owner, now) : undefined;
        let localGuide: boolean | undefined;
        let authorReviewCount: number | undefined;
        for (const span of queryAll(item, DOM_REVIEW_SELECTORS.label).slice(0, MAX_LABELS)) {
          const label = textOf(span);
          if (!label) continue;
          if (LOCAL_GUIDE.test(label)) localGuide = true;
          authorReviewCount ??= labelCount(label);
        }
        const text = cleanText(
          textOf(queryOne(item, DOM_REVIEW_SELECTORS.text)),
          MAX_REVIEW_TEXT_CHARS,
        );
        // The owner's reply is nested in the item: never take its text as the review's.
        const ownText = text !== undefined && text === ownerText ? undefined : text;
        return buildReview({
          id: idText(attrOf(item, 'data-review-id')),
          rating: domRating(item),
          text: ownText,
          // The DOM cannot prove a review has no text (it may be collapsed or not rendered).
          ...(ownText !== undefined ? { hasText: true } : {}),
          date: domDate(item, now),
          ownerText,
          ownerDate,
          localGuide,
          authorReviewCount,
        });
      }),
    );
  } catch {
    return [];
  }
}

/**
 * How much a review record knows: versions read from a captured response
 * (exact date, photo count, text flag) outrank the ones read from the DOM.
 */
export function reviewRank(r: ReviewItem): number {
  return (
    (r.date && !r.dateApproximate ? 4 : 0) +
    (r.photoCount !== undefined ? 2 : 0) +
    (r.hasText !== undefined ? 1 : 0)
  );
}

/**
 * Merges review lists by id, keeping the position of the first occurrence.
 * Of two versions of a review the richer one (see `reviewRank`; the earlier
 * on a tie) is kept and the other only fills fields it lacks.
 */
export function mergeReviews(...lists: ReadonlyArray<readonly ReviewItem[]>): ReviewItem[] {
  const byId = new Map<string, ReviewItem>();
  for (const list of lists) {
    for (const r of list) {
      const known = byId.get(r.id);
      if (!known) {
        byId.set(r.id, r);
        continue;
      }
      const [base, extra] = reviewRank(r) > reviewRank(known) ? [r, known] : [known, r];
      byId.set(r.id, {
        ...extra,
        ...base,
        ...(base.date
          ? {}
          : extra.date
            ? { date: extra.date, dateApproximate: extra.dateApproximate }
            : {}),
      });
    }
  }
  return [...byId.values()];
}

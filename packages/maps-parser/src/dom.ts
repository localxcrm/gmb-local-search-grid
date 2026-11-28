import { assignField, deriveFields, type PartialPlace } from './fields.js';

/**
 * Minimal element shape the DOM source needs. A real `Element` satisfies it.
 * Declared structurally so this package needs neither the DOM lib nor a global
 * `document`.
 */
export interface DomElementLike {
  readonly textContent: string | null;
  getAttribute(name: string): string | null;
}

/** Minimal `ParentNode` shape (a real `Document`, `Element` or `ShadowRoot` satisfies it). */
export interface DomRootLike {
  querySelector(selectors: string): DomElementLike | null;
  querySelectorAll(selectors: string): ArrayLike<DomElementLike> | Iterable<DomElementLike>;
}

/**
 * Selectors used by the DOM fallback, confirmed on the live page on
 * 2026-11-18 (hl=en). The place panel is the `[role="main"]` whose
 * `aria-label` equals the business name; when the result list and a profile
 * sit side by side the page has other `h1`s ("Results", "Sponsored") before
 * the profile's, so the name is never read from "the first h1".
 */
export const DOM_SELECTORS = {
  main: '[role="main"][aria-label]',
  name: 'h1',
  category: 'button[jsaction*="category"]',
  ariaLabelled: '[aria-label]',
  website: 'a[data-item-id="authority"]',
  phone: '[data-item-id^="phone:tel:"]',
  address: '[data-item-id="address"]',
} as const;

/** Upper bound on `[role="main"]` candidates and headings inspected. */
const MAX_MAINS = 20;
const MAX_HEADINGS = 20;

/** Upper bound on aria-labelled elements inspected, to stay cheap on big pages. */
const MAX_ARIA_ELEMENTS = 2_000;

const RATING_LABEL = /(\d(?:[.,]\d)?)\s*(?:stars?|estrelas?|estrellas?|étoiles?|sterne?)\b/i;
const REVIEW_LABEL =
  /(\d[\d.,\u00a0\u202f ]*)\s*(?:reviews?|avaliaç(?:ão|ões)|opiniones|reseñas?|avis|rezensionen|bewertungen)/i;

function all(root: DomRootLike, selector: string): DomElementLike[] {
  try {
    return Array.from(root.querySelectorAll(selector) as ArrayLike<DomElementLike>);
  } catch {
    return [];
  }
}

function first(root: DomRootLike, selector: string): DomElementLike | null {
  try {
    return root.querySelector(selector);
  } catch {
    return null;
  }
}

function textOf(el: DomElementLike | null): string | undefined {
  const t = el?.textContent?.replace(/\s+/g, ' ').trim();
  return t ? t : undefined;
}

function attr(el: DomElementLike | null, name: string): string | undefined {
  try {
    const v = el?.getAttribute(name)?.trim();
    return v ? v : undefined;
  } catch {
    return undefined;
  }
}

function parseRating(label: string): number | undefined {
  const m = RATING_LABEL.exec(label);
  if (!m?.[1]) return undefined;
  const value = Number(m[1].replace(',', '.'));
  return Number.isFinite(value) ? value : undefined;
}

function parseReviewCount(label: string): number | undefined {
  const m = REVIEW_LABEL.exec(label);
  if (!m?.[1]) return undefined;
  const digits = m[1].replace(/\D/g, '');
  return digits.length > 0 && digits.length <= 15 ? Number(digits) : undefined;
}

/**
 * Rating and review count spelled in one `aria-label` ("4.9 stars 72 Reviews",
 * "4,3 estrelas", "1.234 avaliações"); either may be absent. Never throws.
 */
export function readRatingLabel(label: string | null | undefined): {
  rating?: number;
  reviewCount?: number;
} {
  if (typeof label !== 'string' || label.length > 200) return {};
  const out: { rating?: number; reviewCount?: number } = {};
  const rating = parseRating(label);
  if (rating !== undefined && rating >= 0 && rating <= 5) out.rating = rating;
  const reviewCount = parseReviewCount(label);
  if (reviewCount !== undefined) out.reviewCount = reviewCount;
  return out;
}

function sameLabel(a: string, b: string): boolean {
  const norm = (v: string) => v.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  return norm(a) === norm(b);
}

function isQueryable(el: unknown): el is DomRootLike {
  return (
    typeof el === 'object' &&
    el !== null &&
    typeof (el as DomRootLike).querySelector === 'function' &&
    typeof (el as DomRootLike).querySelectorAll === 'function'
  );
}

export interface ProfilePanel<T> {
  /** The `[role="main"]` element of the place panel. */
  main: T;
  /** The `h1` inside it carrying the business name. */
  heading: T;
  name: string;
}

/**
 * Finds the place panel: the `[role="main"]` with a non-empty `aria-label`
 * containing an `h1` with that same text. Returns null when the page shows no
 * profile (e.g. only a result list, whose `h1` is "Results"). Never throws.
 */
export function findProfilePanel<T extends DomElementLike>(root: {
  querySelectorAll(selectors: string): ArrayLike<T> | Iterable<T>;
}): ProfilePanel<T> | null {
  let mains: T[];
  try {
    mains = Array.from(root.querySelectorAll(DOM_SELECTORS.main) as ArrayLike<T>);
  } catch {
    return null;
  }
  for (const main of mains.slice(0, MAX_MAINS)) {
    const label = attr(main, 'aria-label');
    if (!label || !isQueryable(main)) continue;
    for (const heading of all(main, DOM_SELECTORS.name).slice(0, MAX_HEADINGS)) {
      const name = textOf(heading);
      if (name && sameLabel(name, label)) return { main, heading: heading as T, name };
    }
  }
  return null;
}

/** True when the root has at least one labelled `[role="main"]` (a Maps pane). */
function hasLabelledMain(root: DomRootLike): boolean {
  return all(root, DOM_SELECTORS.main).some((el) => attr(el, 'aria-label') !== undefined);
}

/**
 * Last-resort source: reads what the rendered place panel shows, scoped to
 * the panel found by `findProfilePanel`. On a page without any labelled
 * `[role="main"]` (a layout we have not seen) it falls back to the whole
 * root and its first `h1`. Pure function of the given root (no global
 * `document`). Never throws.
 */
export function parsePlaceFromDom(input: DomRootLike): PartialPlace {
  const place: PartialPlace = {};
  if (!input || typeof input.querySelector !== 'function') return place;

  const panel = findProfilePanel(input);
  let root: DomRootLike;
  if (panel && isQueryable(panel.main)) {
    root = panel.main;
    assignField(place, 'name', panel.name);
  } else if (!hasLabelledMain(input)) {
    root = input;
    assignField(place, 'name', textOf(first(root, DOM_SELECTORS.name)));
  } else {
    return place;
  }

  const categoryButton = first(root, DOM_SELECTORS.category);
  assignField(
    place,
    'primaryCategory',
    textOf(categoryButton) ?? attr(categoryButton, 'aria-label'),
  );

  // The profile's own rating is the first rating label of the panel, and its
  // review count sits in that label or right after it. A SECOND rating label
  // belongs to something else (a related place card, a review, a histogram
  // row): reading on would take another business's count. Measured without a
  // Google login on 2026-11-18: the header shows "4.2 stars" and no count,
  // and a card further down is labelled "4.3 stars 8 Reviews".
  const labelled = all(root, DOM_SELECTORS.ariaLabelled).slice(0, MAX_ARIA_ELEMENTS);
  let ratingSeen = false;
  for (const el of labelled) {
    const label = attr(el, 'aria-label');
    if (!label) continue;
    const found = readRatingLabel(label);
    if (found.rating !== undefined) {
      if (ratingSeen) break;
      ratingSeen = true;
      assignField(place, 'rating', found.rating);
    } else if (!ratingSeen) {
      continue;
    }
    assignField(place, 'reviewCount', found.reviewCount);
    if (place.reviewCount !== undefined) break;
  }

  assignField(place, 'website', attr(first(root, DOM_SELECTORS.website), 'href'));

  const phoneEl = first(root, DOM_SELECTORS.phone);
  const phoneId = attr(phoneEl, 'data-item-id');
  assignField(
    place,
    'phone',
    phoneId?.startsWith('phone:tel:') ? phoneId.slice('phone:tel:'.length) : textOf(phoneEl),
  );

  const addressEl = first(root, DOM_SELECTORS.address);
  assignField(place, 'address', textOf(addressEl) ?? attr(addressEl, 'aria-label'));

  return deriveFields(place);
}

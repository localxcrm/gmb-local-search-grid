import { cidFromFeatureId, readRatingLabel } from '@gbp/maps-parser';
import type { PlaceDetails } from '@gbp/shared';
import { featureIdFromUrl } from '../urls';

/** One result in a rendered list, with the identifiers we could read from the DOM. */
export interface ListItem {
  /** Element our block is attached to. */
  mount: Element;
  /**
   * `append`: last child of `mount` (the result's own card, under its
   * content). `after`: right after `mount` (a heading, or a link without a
   * card around it).
   */
  attach: 'append' | 'after';
  /**
   * The result's own link to the place: clicking it opens the place, exactly
   * like the user's click. Shortcuts are only drawn on results that have one.
   */
  link?: HTMLElement;
  /** What to click to open the result from the side panel's list (the link when there is one). */
  open?: HTMLElement;
  name?: string;
  placeId?: string;
  featureId?: string;
  cid?: string;
  /** Last resort for the list: what the item's own rating label says. */
  rating?: number;
  reviewCount?: number;
}

export function normalizeName(name: string): string {
  return name.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

function cidOf(place: PlaceDetails): string | undefined {
  return (
    place.cid ?? (place.featureId ? (cidFromFeatureId(place.featureId) ?? undefined) : undefined)
  );
}

/**
 * Finds the parsed place for a list item: by feature id, Place ID or CID
 * first, then by exact (normalized) name. Returns undefined when unsure.
 */
export function matchPlace(
  item: ListItem,
  places: readonly PlaceDetails[],
): PlaceDetails | undefined {
  if (item.featureId) {
    const fid = item.featureId.toLowerCase();
    const hit = places.find((p) => p.featureId?.toLowerCase() === fid);
    if (hit) return hit;
  }
  if (item.placeId) {
    const hit = places.find((p) => p.placeId === item.placeId);
    if (hit) return hit;
  }
  if (item.cid) {
    const hit = places.find((p) => cidOf(p) === item.cid);
    if (hit) return hit;
  }
  if (item.name) {
    const name = normalizeName(item.name);
    const hits = places.filter((p) => normalizeName(p.name) === name);
    // Same name twice (chains) without ids: do not guess.
    if (hits.length === 1) return hits[0];
  }
  return undefined;
}

const PLACE_ID_IN_TEXT = /ChIJ[0-9A-Za-z_-]{20,}/;
const MAX_ITEMS = 200;

/**
 * Business name from a result link's `aria-label`: "Name", or "Name · Visited
 * link" once the user has opened it (whatever follows " · " is a status).
 */
export function listItemName(label: string | null | undefined): string | undefined {
  const name = label?.split(' · ')[0]?.replace(/\s+/g, ' ').trim();
  return name ? name : undefined;
}

/** Rating labels inspected per result card. */
const MAX_RATING_LABELS = 6;

/** Rating (and count, when the same label spells it) shown on a result card. */
function cardRating(card: Element): { rating?: number; reviewCount?: number } {
  const labelled = Array.from(card.querySelectorAll('[role="img"][aria-label]'));
  for (const el of labelled.slice(0, MAX_RATING_LABELS)) {
    const found = readRatingLabel(el.getAttribute('aria-label'));
    if (found.rating !== undefined) return found;
  }
  return {};
}

/**
 * Result items of the Maps list (confirmed on the live page, 2026-11-18):
 * each result is a `[role="article"]` card inside the `feed` list. Its first
 * child is a link to `/maps/place/...` that covers the whole card, labelled
 * with the business name and carrying the feature id (`!1s0x…:0x…`) in its
 * href; the visible content follows. Our block goes inside the card, after
 * that content, never next to the covering link. A link without a card
 * around it (a layout we have not seen) gets the block right after it.
 */
export function findMapsListItems(root: ParentNode): ListItem[] {
  const anchors = Array.from(
    root.querySelectorAll<HTMLAnchorElement>('[role="feed"] a[href*="/maps/place/"]'),
  ).slice(0, MAX_ITEMS);
  const cards = new Set<Element>();
  const items: ListItem[] = [];
  for (const a of anchors) {
    const href = a.getAttribute('href') ?? '';
    const feed = a.closest('[role="feed"]');
    const article = a.closest('[role="article"]');
    const card = article && feed?.contains(article) && article !== feed ? article : null;
    if (card) {
      if (cards.has(card)) continue; // one block per card, for its first link
      cards.add(card);
    }
    items.push({
      mount: card ?? a,
      attach: card ? 'append' : 'after',
      link: a,
      open: a,
      name: listItemName(a.getAttribute('aria-label')),
      featureId: featureIdFromUrl(href),
      placeId: PLACE_ID_IN_TEXT.exec(href)?.[0],
      ...(card ? cardRating(card) : {}),
    });
  }
  return items;
}

/**
 * Fills the review count (and rating) a listed place lacks with what its own
 * result card shows. Last resort only: values of the response are never
 * replaced. Returns the same array when nothing was filled.
 */
export function fillFromItems(
  places: readonly PlaceDetails[],
  items: readonly ListItem[],
): readonly PlaceDetails[] {
  let out: PlaceDetails[] | null = null;
  for (const item of items) {
    if (item.reviewCount === undefined) continue;
    const place = matchPlace(item, out ?? places);
    if (!place || place.reviewCount !== undefined) continue;
    out ??= [...places];
    out[out.indexOf(place)] = {
      ...place,
      reviewCount: item.reviewCount,
      ...(place.rating === undefined && item.rating !== undefined ? { rating: item.rating } : {}),
    };
  }
  return out ?? places;
}

/**
 * Local results on google.com/search (3-pack and Local Finder). PROVISIONAL:
 * items carry a decimal `data-cid`; the business name is the item's heading.
 */
export function findSearchListItems(root: ParentNode): ListItem[] {
  const items: ListItem[] = [];
  for (const node of Array.from(root.querySelectorAll<HTMLElement>('[data-cid]'))) {
    if (items.length >= MAX_ITEMS) break;
    if (node.parentElement?.closest('[data-cid]')) continue; // nested in another item
    const cid = node.getAttribute('data-cid')?.trim();
    const heading = node.querySelector('[role="heading"]');
    items.push({
      mount: heading ?? node,
      attach: 'after',
      // PROVISIONAL: on Search the card itself is what the user clicks.
      open: (heading as HTMLElement | null) ?? node,
      name: heading?.textContent?.replace(/\s+/g, ' ').trim() || undefined,
      cid: cid && /^\d{1,20}$/.test(cid) ? cid : undefined,
    });
  }
  return items;
}

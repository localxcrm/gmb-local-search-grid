import { normalizeCta } from '@gbp/maps-parser';
import {
  MAX_POST_TEXT_CHARS,
  MAX_REVIEW_TEXT_CHARS,
  PostItemSchema,
  ReviewItemSchema,
  type PostItem,
  type ReviewItem,
} from '@gbp/shared';
import {
  BusinessInfoSchema,
  MAX_REVIEWS_DEPTH,
  MAX_UPDATES_DEPTH,
  type BusinessInfo,
} from '../messaging/audit-messages';

/**
 * Turns DataForSEO Business Data results into our minimized types. Field
 * names follow the DataForSEO documentation for task_get; anything missing
 * or odd is skipped. Reviewer names, profile links and photos are dropped.
 */

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 500): string | undefined =>
  typeof v === 'string' && v.trim() ? Array.from(v.trim()).slice(0, max).join('') : undefined;
const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const items = (v: unknown): unknown[] => (isObj(v) && Array.isArray(v.items) ? v.items : []);

/** `2024-03-05 10:11:12 +00:00`, ISO strings and plain dates → `YYYY-MM-DD`. */
export function dfsDate(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
  if (!m) return undefined;
  const d = m[1] as string;
  return Number.isNaN(Date.parse(`${d}T00:00:00Z`)) ? undefined : d;
}

function ratingOf(v: unknown): number | undefined {
  return isObj(v) ? num(v.value) : num(v);
}

export interface ProfileSummary {
  title?: string;
  rating?: number;
  reviewsCount?: number;
}

export function profileSummary(result: unknown): ProfileSummary {
  if (!isObj(result)) return {};
  const rating = ratingOf(result.rating);
  const count =
    num(result.reviews_count) ??
    (isObj(result.rating) ? num(result.rating.votes_count) : undefined);
  return {
    ...(str(result.title, 300) ? { title: str(result.title, 300) } : {}),
    ...(rating !== undefined && rating >= 0 && rating <= 5 ? { rating } : {}),
    ...(count !== undefined && Number.isInteger(count) && count >= 0
      ? { reviewsCount: count }
      : {}),
  };
}

export function reviewsFromDfs(result: unknown): ReviewItem[] {
  const out: ReviewItem[] = [];
  const seen = new Set<string>();
  for (const raw of items(result)) {
    if (!isObj(raw) || out.length >= MAX_REVIEWS_DEPTH) continue;
    const id = str(raw.review_id, 200);
    const rating = ratingOf(raw.rating);
    if (!id || seen.has(id) || rating === undefined) continue;
    const ownerText = str(raw.owner_answer, MAX_REVIEW_TEXT_CHARS);
    const ownerDate = dfsDate(raw.owner_timestamp);
    const date = dfsDate(raw.timestamp);
    const candidate = {
      id,
      rating: Math.round(rating),
      ...(date ? { date } : {}),
      dateApproximate: false,
      ...(str(raw.review_text, MAX_REVIEW_TEXT_CHARS)
        ? { text: str(raw.review_text, MAX_REVIEW_TEXT_CHARS) }
        : {}),
      ...(ownerText || ownerDate
        ? {
            ownerResponse: {
              ...(ownerText ? { text: ownerText } : {}),
              ...(ownerDate ? { date: ownerDate } : {}),
              dateApproximate: false,
            },
          }
        : {}),
      ...(typeof raw.local_guide === 'boolean' ? { localGuide: raw.local_guide } : {}),
      ...(num(raw.reviews_count) !== undefined
        ? { authorReviewCount: num(raw.reviews_count) }
        : {}),
    };
    const parsed = ReviewItemSchema.safeParse(candidate);
    if (!parsed.success) continue;
    seen.add(id);
    out.push(parsed.data);
  }
  return out;
}

function hasEntries(v: unknown): boolean {
  return (Array.isArray(v) && v.length > 0) || (typeof v === 'string' && v.trim() !== '');
}

export function postsFromDfs(result: unknown): PostItem[] {
  const out: PostItem[] = [];
  for (const raw of items(result)) {
    if (!isObj(raw) || out.length >= MAX_UPDATES_DEPTH) continue;
    const links = Array.isArray(raw.links) ? raw.links.filter(isObj) : [];
    const ctaLabel = links.map((l) => str(l.title, 100) ?? str(l.type, 100)).find(Boolean);
    const cta = normalizeCta(ctaLabel ?? raw.button_type);
    const text = str(raw.post_text, MAX_POST_TEXT_CHARS) ?? str(raw.snippet, MAX_POST_TEXT_CHARS);
    const date = dfsDate(raw.timestamp) ?? dfsDate(raw.post_date);
    if (!text && !date) continue;
    const parsed = PostItemSchema.safeParse({
      ...(str(raw.post_id, 200) ? { id: str(raw.post_id, 200) } : {}),
      ...(date ? { date } : {}),
      dateApproximate: false,
      ...(text ? { text } : {}),
      hasLink: links.some((l) => typeof l.url === 'string') || typeof raw.url === 'string',
      hasMedia: hasEntries(raw.images_url) || hasEntries(raw.main_image),
      ...(cta ? { ctaType: cta } : {}),
    });
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

function attributeList(v: unknown): string[] {
  if (!isObj(v)) return [];
  const available = v.available_attributes;
  if (!isObj(available)) return [];
  const out: string[] = [];
  for (const list of Object.values(available)) {
    if (!Array.isArray(list)) continue;
    for (const a of list) {
      const s = str(a, 120);
      if (s && !out.includes(s)) out.push(s);
    }
  }
  return out.slice(0, 60);
}

export function businessInfoFromDfs(result: unknown): BusinessInfo | null {
  const first = items(result).find(isObj);
  if (!first) return null;
  const rating = ratingOf(first.rating);
  const votes = isObj(first.rating) ? num(first.rating.votes_count) : undefined;
  const parsed = BusinessInfoSchema.safeParse({
    title: str(first.title, 300),
    category: str(first.category, 200),
    additionalCategories: (Array.isArray(first.additional_categories)
      ? first.additional_categories
      : []
    )
      .map((c) => str(c, 200))
      .filter((c): c is string => Boolean(c))
      .slice(0, 30),
    cid: str(first.cid, 40),
    placeId: str(first.place_id, 200),
    rating: rating !== undefined && rating >= 0 && rating <= 5 ? rating : undefined,
    reviewsCount: votes !== undefined && Number.isInteger(votes) && votes >= 0 ? votes : undefined,
    website: str(first.url, 500),
    phone: str(first.phone, 50),
    address: str(first.address, 500),
    isClaimed: typeof first.is_claimed === 'boolean' ? first.is_claimed : undefined,
    attributes: attributeList(first.attributes),
    lat: num(first.latitude),
    lng: num(first.longitude),
  });
  if (!parsed.success) return null;
  // Drop undefined keys so stored records stay compact.
  return Object.fromEntries(
    Object.entries(parsed.data).filter(([, v]) => v !== undefined),
  ) as BusinessInfo;
}

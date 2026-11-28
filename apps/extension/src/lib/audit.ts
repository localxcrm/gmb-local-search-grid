import {
  cidFromFeatureId,
  kgSearchUrl,
  mapsCidUrl,
  reviewWriteUrl,
  reviewsUrl,
} from '@gbp/maps-parser';
import type { PlaceDetails } from '@gbp/shared';
import { t, type MessageKey } from './i18n';
import { secondaryCategories } from './ui/badges';
import { formatDecimal } from './i18n/format';

/** Minimum review count for the completeness checklist. */
export const MIN_REVIEWS = 10;
/** Minimum rating for the completeness checklist. */
export const MIN_RATING = 4;

export interface AuditField {
  id: keyof PlaceDetails | 'secondaryCategories' | 'coordinates';
  label: string;
  /** Text shown and copied; undefined when the page did not provide it. */
  value?: string;
  /** Safe http(s) link for the value, when it is one. */
  href?: string;
  /** Shown instead of "not found" when there is no value (e.g. "Unknown"). */
  missingLabel?: string;
}

export interface AuditLink {
  id: 'writeReview' | 'reviews' | 'posts' | 'mapsCid';
  label: string;
  href?: string;
  /** Why the link is unavailable. */
  missing?: string;
}

export type CheckStatus = 'pass' | 'fail' | 'unknown';

export interface ChecklistItem {
  id: string;
  label: string;
  status: CheckStatus;
}

/** Only http(s) URLs become links (never `javascript:` and the like). */
export function safeHttpUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function field(id: AuditField['id'], label: MessageKey, value?: string, href?: string): AuditField {
  return { id, label: t(label), value: value || undefined, href };
}

/** CID from the place, or derived from its feature id. */
export function placeCid(place: PlaceDetails): string | undefined {
  return (
    place.cid ?? (place.featureId ? (cidFromFeatureId(place.featureId) ?? undefined) : undefined)
  );
}

export function buildAuditFields(place: PlaceDetails): AuditField[] {
  const secondary = secondaryCategories(place);
  const coords =
    place.lat !== undefined && place.lng !== undefined ? `${place.lat}, ${place.lng}` : undefined;
  const claimed =
    place.claimed === undefined ? undefined : place.claimed ? t('common.yes') : t('common.no');
  return [
    field('name', 'audit.field.name', place.name),
    field('primaryCategory', 'audit.field.primaryCategory', place.primaryCategory),
    field('secondaryCategories', 'audit.field.secondaryCategories', secondary.join(', ')),
    field('placeId', 'audit.field.placeId', place.placeId),
    field('cid', 'audit.field.cid', placeCid(place)),
    field('kgId', 'audit.field.kgId', place.kgId),
    field('featureId', 'audit.field.featureId', place.featureId),
    field('coordinates', 'audit.field.coordinates', coords),
    // No value means the page did not say, which is not the same as "No".
    {
      ...field('claimed', 'audit.field.claimed', claimed),
      missingLabel: t('audit.check.unknown'),
    },
    field('address', 'audit.field.address', place.address),
    field('phone', 'audit.field.phone', place.phone),
    field('website', 'audit.field.website', place.website, safeHttpUrl(place.website)),
    field('rating', 'audit.field.rating', place.rating?.toString()),
    field('reviewCount', 'audit.field.reviewCount', place.reviewCount?.toString()),
  ];
}

export function buildAuditLinks(place: PlaceDetails): AuditLink[] {
  const cid = placeCid(place);
  const needs = (key: MessageKey) => t('audit.linkUnavailable', { field: t(key) });
  return [
    place.placeId
      ? {
          id: 'writeReview',
          label: t('audit.link.writeReview'),
          href: reviewWriteUrl(place.placeId),
        }
      : {
          id: 'writeReview',
          label: t('audit.link.writeReview'),
          missing: needs('audit.field.placeId'),
        },
    place.placeId
      ? { id: 'reviews', label: t('audit.link.reviews'), href: reviewsUrl(place.placeId) }
      : { id: 'reviews', label: t('audit.link.reviews'), missing: needs('audit.field.placeId') },
    place.kgId
      ? { id: 'posts', label: t('audit.link.posts'), href: kgSearchUrl(place.kgId) }
      : { id: 'posts', label: t('audit.link.posts'), missing: needs('audit.field.kgId') },
    cid
      ? { id: 'mapsCid', label: t('audit.link.mapsCid'), href: mapsCidUrl(cid) }
      : { id: 'mapsCid', label: t('audit.link.mapsCid'), missing: needs('audit.field.cid') },
  ];
}

const has = (value: string | undefined): CheckStatus => (value?.trim() ? 'pass' : 'fail');

/**
 * Simple completeness checklist. Business hours are not part of PlaceDetails
 * yet, so they are not checked. Rating and claimed status are "unknown" when
 * the page did not expose them.
 */
export function buildChecklist(place: PlaceDetails): ChecklistItem[] {
  return [
    { id: 'website', label: t('audit.check.website'), status: has(place.website) },
    { id: 'phone', label: t('audit.check.phone'), status: has(place.phone) },
    { id: 'address', label: t('audit.check.address'), status: has(place.address) },
    {
      id: 'secondary',
      label: t('audit.check.secondary'),
      status: secondaryCategories(place).length > 0 ? 'pass' : 'fail',
    },
    {
      id: 'reviews',
      label: t('audit.check.reviews', { min: MIN_REVIEWS }),
      status:
        place.reviewCount === undefined
          ? 'unknown'
          : place.reviewCount >= MIN_REVIEWS
            ? 'pass'
            : 'fail',
    },
    {
      id: 'rating',
      label: t('audit.check.rating', { min: formatDecimal(MIN_RATING, 1) }),
      status: place.rating === undefined ? 'unknown' : place.rating >= MIN_RATING ? 'pass' : 'fail',
    },
    {
      id: 'claimed',
      label: t('audit.check.claimed'),
      status: place.claimed === undefined ? 'unknown' : place.claimed ? 'pass' : 'fail',
    },
  ];
}

import { z } from 'zod';

/**
 * Size limits. Far above anything Maps shows (a profile has at most 10
 * categories, a Place ID is under 300 characters), so real data never trips
 * them; they keep a forged or broken multi-megabyte value out of storage.
 */
export const MAX_PLACE_NAME_CHARS = 500;
export const MAX_PLACE_CATEGORY_CHARS = 200;
export const MAX_PLACE_CATEGORIES = 50;
export const MAX_PLACE_ID_CHARS = 512;
export const MAX_PLACE_ADDRESS_CHARS = 1000;
export const MAX_PLACE_PHONE_CHARS = 100;
export const MAX_PLACE_WEBSITE_CHARS = 4096;

/** Decimal-string ids (CID, KG id, etc.) can exceed Number.MAX_SAFE_INTEGER, so keep them as strings. */
const idString = z.string().min(1).max(MAX_PLACE_ID_CHARS);
const category = z.string().min(1).max(MAX_PLACE_CATEGORY_CHARS);

/**
 * Normalized place data extracted from what Maps already loaded in the page.
 * Only `name`, `primaryCategory` and `categories` are always present.
 */
export const PlaceDetailsSchema = z.object({
  name: z.string().min(1).max(MAX_PLACE_NAME_CHARS),
  primaryCategory: category,
  /** All categories, primary first. */
  categories: z.array(category).max(MAX_PLACE_CATEGORIES),
  /** Google Place ID (ChIJ...). */
  placeId: idString.optional(),
  /** Customer id (decimal string). */
  cid: idString.optional(),
  /** Feature id in `0x...:0x...` form. */
  featureId: idString.optional(),
  /** Knowledge Graph id (e.g. `/g/...`). */
  kgId: idString.optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  address: z.string().max(MAX_PLACE_ADDRESS_CHARS).optional(),
  phone: z.string().max(MAX_PLACE_PHONE_CHARS).optional(),
  website: z.string().max(MAX_PLACE_WEBSITE_CHARS).optional(),
  rating: z.number().min(0).max(5).optional(),
  reviewCount: z.number().int().nonnegative().optional(),
  claimed: z.boolean().optional(),
  /**
   * True when the record came from a reduced entry (a sponsored result, which
   * carries little more than the name and the primary category): a field that
   * is absent is then unknown, not known to be empty.
   */
  partial: z.boolean().optional(),
});

export type PlaceDetails = z.infer<typeof PlaceDetailsSchema>;

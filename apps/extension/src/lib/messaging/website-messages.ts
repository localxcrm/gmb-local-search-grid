import { z } from 'zod';
import { LlmProviderSchema } from './ai-messages';

/**
 * Website Audit routes (`website/*`) between the side panel and the service
 * worker. The audit fetches only the website of the profile (its home page
 * and at most two inner pages), after the user granted Chrome's permission
 * for that one site, and compares it with the profile.
 */

export const MAX_INNER_PAGES = 2;
export const MAX_WEBSITE_HISTORY = 20;
/** Largest HTML document read (bytes). */
export const MAX_PAGE_BYTES = 2 * 1024 * 1024;
export const PAGE_TIMEOUT_MS = 15_000;

const short = (max: number) => z.string().trim().max(max);

/** `Mo 09:00-17:00` (two-letter English day, 24 h times). */
export const HoursLineSchema = z.string().regex(/^(Mo|Tu|We|Th|Fr|Sa|Su) \d{2}:\d{2}-\d{2}:\d{2}$/);

/** What the audit knows about the profile. Only name, address and phone are ever exported. */
export const WebsiteProfileSchema = z.strictObject({
  name: short(300).min(1),
  address: short(500).optional(),
  phone: short(60).optional(),
  primaryCategory: short(120).optional(),
  city: short(120).optional(),
  neighborhood: short(120).optional(),
  /** Opening hours of the profile, when the extension can read them (not yet). */
  hours: z.array(HoursLineSchema).max(28).optional(),
});
export type WebsiteProfile = z.infer<typeof WebsiteProfileSchema>;

const id = z.string().min(1).max(64);

export const WebsiteRunRequestSchema = z.object({
  type: z.literal('website/run'),
  url: z.string().trim().min(1).max(2000),
  profile: WebsiteProfileSchema,
  /** Also read up to two inner pages (contact / about) linked from the home page. */
  includeInner: z.boolean().default(true),
});

export const WebsiteRequestSchema = z.discriminatedUnion('type', [
  WebsiteRunRequestSchema,
  z.object({ type: z.literal('website/list') }),
  z.object({ type: z.literal('website/delete'), id }),
  z.object({ type: z.literal('website/clear') }),
  z.object({ type: z.literal('website/export'), id }),
  z.object({
    type: z.literal('website/suggest-meta'),
    id,
    provider: LlmProviderSchema.optional(),
  }),
]);
export type WebsiteRequest = z.infer<typeof WebsiteRequestSchema>;

export const CHECK_GROUPS = ['nap', 'relevance', 'hours', 'quality'] as const;
export const CheckGroupSchema = z.enum(CHECK_GROUPS);
export type CheckGroup = z.infer<typeof CheckGroupSchema>;

/**
 * pass: fine (NAP: match). warn: needs attention (NAP: partial). fail:
 * wrong or absent (NAP: missing). na: could not be checked.
 */
export const CheckStatusSchema = z.enum(['pass', 'warn', 'fail', 'na']);
export type WebsiteCheckStatus = z.infer<typeof CheckStatusSchema>;

export const WEBSITE_CHECK_IDS = [
  'nap.name',
  'nap.address',
  'nap.phone',
  'title.category',
  'title.city',
  'description.category',
  'description.city',
  'headings.place',
  'content.city',
  'content.neighborhood',
  'hours',
  'https',
  'viewport',
  'h1.single',
  'title.length',
  'description.length',
  'canonical',
  'schema.localbusiness',
  'schema.name',
  'schema.phone',
  'schema.address',
  'social.links',
  'map.link',
  'images.alt',
  'noindex',
] as const;
export const WebsiteCheckIdSchema = z.enum(WEBSITE_CHECK_IDS);
export type WebsiteCheckId = z.infer<typeof WebsiteCheckIdSchema>;

export const WebsiteCheckSchema = z.strictObject({
  id: WebsiteCheckIdSchema,
  group: CheckGroupSchema,
  status: CheckStatusSchema,
  /** Weight in the score (0 for informational checks). */
  weight: z.number().int().min(0).max(20),
  /** What the site shows (page text, a count, a list). */
  found: z.string().max(400).optional(),
  /** The profile value it was compared with. */
  expected: z.string().max(500).optional(),
  /** Extra hint, e.g. `call_tracking` or `profile_hours_unavailable`. */
  note: z.string().max(40).optional(),
});
export type WebsiteCheck = z.infer<typeof WebsiteCheckSchema>;

export const WebsitePageSchema = z.strictObject({
  url: z.string().max(2000),
  status: z.enum(['ok', 'skipped']),
  /** Why an inner page was skipped (short code). */
  reason: z.string().max(40).optional(),
  bytes: z.number().int().nonnegative(),
});
export type WebsitePage = z.infer<typeof WebsitePageSchema>;

/** Facts read from the site, shown next to the checks. */
export const WebsiteSiteSchema = z.strictObject({
  title: z.string().max(1000).nullable(),
  metaDescription: z.string().max(1000).nullable(),
  h1: z.array(z.string().max(300)).max(10),
  phones: z.array(z.string().max(40)).max(10),
  schemaTypes: z.array(z.string().max(80)).max(20),
  /** Opening hours found in the site's structured data (`Mo 09:00-17:00`). */
  hours: z.array(z.string().max(40)).max(28),
  social: z.array(z.string().max(60)).max(12),
});
export type WebsiteSite = z.infer<typeof WebsiteSiteSchema>;

export const WebsiteAuditSchema = z.strictObject({
  id,
  createdAt: z.number().int().nonnegative(),
  /** URL asked for and the one the home page was finally read from. */
  url: z.string().max(2000),
  finalUrl: z.string().max(2000),
  pages: z
    .array(WebsitePageSchema)
    .min(1)
    .max(1 + MAX_INNER_PAGES),
  profile: WebsiteProfileSchema,
  /** 0 to 100. */
  score: z.number().int().min(0).max(100),
  checks: z.array(WebsiteCheckSchema).max(WEBSITE_CHECK_IDS.length),
  /** Checks to fix, most important first. */
  fixes: z.array(WebsiteCheckIdSchema).max(WEBSITE_CHECK_IDS.length),
  site: WebsiteSiteSchema,
});
export type WebsiteAudit = z.infer<typeof WebsiteAuditSchema>;

export const WEBSITE_EXPORT_FORMAT = 'gbp-maps-extension.website-audit';

/**
 * Exported audit: data of the user's own website plus the three profile
 * fields used in the comparison. Category, city, neighborhood and hours of
 * the profile are left out, and so is the `expected` side of the checks that
 * used them.
 */
export const WebsiteExportSchema = z.strictObject({
  format: z.literal(WEBSITE_EXPORT_FORMAT),
  version: z.literal(1),
  exportedAt: z.number().int().nonnegative(),
  audit: WebsiteAuditSchema.omit({ profile: true }).extend({
    profile: WebsiteProfileSchema.pick({ name: true, address: true, phone: true }),
  }),
});
export type WebsiteExport = z.infer<typeof WebsiteExportSchema>;

export const MetaSuggestionSchema = z.strictObject({
  title: z.string().min(1).max(70),
  description: z.string().min(1).max(170),
  provider: LlmProviderSchema,
  model: z.string().max(100),
});
export type MetaSuggestion = z.infer<typeof MetaSuggestionSchema>;

/** Suggested lengths, in characters. */
export const TITLE_RANGE = Object.freeze({ min: 30, max: 60 });
export const DESCRIPTION_RANGE = Object.freeze({ min: 70, max: 160 });

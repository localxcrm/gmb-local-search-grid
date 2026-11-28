import { z } from 'zod';

/**
 * AI routes between our extension pages and the service worker. Generation
 * runs only in the service worker, with the user's own OpenAI or Anthropic
 * key; content scripts can never reach these routes.
 */

export const AI_KINDS = [
  'post',
  'review_reply',
  'description',
  'faq',
  'category_finder',
  'service_finder',
  'social_post',
] as const;
export const AiKindSchema = z.enum(AI_KINDS);
export type AiKind = z.infer<typeof AiKindSchema>;

export const LLM_PROVIDERS = ['openai', 'anthropic'] as const;
export const LlmProviderSchema = z.enum(LLM_PROVIDERS);
export type LlmProvider = z.infer<typeof LlmProviderSchema>;

export const AiToneSchema = z.enum(['friendly', 'professional', 'apologetic']);
export type AiTone = z.infer<typeof AiToneSchema>;

export const AiLanguageSchema = z.enum(['auto', 'en', 'pt', 'es']);
export type AiLanguage = z.infer<typeof AiLanguageSchema>;

/** Hard character limits of each output (Google's limits for posts and descriptions). */
export const OUTPUT_LIMITS: Readonly<Record<AiKind, number>> = Object.freeze({
  post: 1500,
  review_reply: 4096,
  description: 750,
  faq: 6000,
  category_finder: 2500,
  service_finder: 5000,
  social_post: 700,
});

/** Kinds whose output is a list of `Name :: detail` lines (see lib/ai/suggestions.ts). */
export const SUGGESTION_KINDS = ['category_finder', 'service_finder'] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];
export function isSuggestionKind(kind: AiKind): kind is SuggestionKind {
  return (SUGGESTION_KINDS as readonly string[]).includes(kind);
}

export const SUGGESTION_MIN = 3;
export const SUGGESTION_MAX = 15;
/** Per-item caps (characters) of a suggestion's name and detail. */
export const SUGGESTION_LIMITS: Readonly<Record<SuggestionKind, { name: number; detail: number }>> =
  Object.freeze({
    category_finder: { name: 80, detail: 160 },
    /** Service descriptions are capped at 300 characters, like the profile editor. */
    service_finder: { name: 120, detail: 300 },
  });

export const SOCIAL_NETWORKS = ['facebook', 'instagram'] as const;
export const SocialNetworkSchema = z.enum(SOCIAL_NETWORKS);
export type SocialNetwork = z.infer<typeof SocialNetworkSchema>;

export const FAQ_MIN = 5;
export const FAQ_MAX = 10;
export const MAX_AI_HISTORY = 20;

const shortText = (max: number) => z.string().trim().max(max);

export const AiProfileSchema = z.object({
  name: shortText(300).min(1),
  categories: z.array(shortText(120).min(1)).max(20),
  city: shortText(120).optional(),
  services: z.array(shortText(120).min(1)).max(30).optional(),
});
export type AiProfile = z.infer<typeof AiProfileSchema>;

export const AiGenerateParamsSchema = z.object({
  kind: AiKindSchema,
  /** Omitted: the first configured provider (OpenAI, then Anthropic). */
  provider: LlmProviderSchema.optional(),
  profile: AiProfileSchema,
  tone: AiToneSchema.default('friendly'),
  language: AiLanguageSchema.default('auto'),
  /** The user's own notes (topic, offer, key points). */
  brief: shortText(1500).optional(),
  /** Review to answer (third-party text). */
  review: z
    .object({
      text: z.string().max(10_000).optional(),
      rating: z.number().int().min(1).max(5).optional(),
    })
    .optional(),
  /** Text from the business website pasted by the user (third-party text). */
  websiteText: z.string().max(20_000).optional(),
  /** Competitor names (third-party text). */
  competitors: z.array(z.string().max(300)).max(10).optional(),
  faqCount: z.number().int().min(FAQ_MIN).max(FAQ_MAX).default(6),
  /** Category Finder: categories used by nearby competitors (third-party text). */
  competitorCategories: z.array(z.string().trim().min(1).max(120)).max(40).optional(),
  /** Category / Service Finder: how many suggestions to ask for. */
  suggestionCount: z.number().int().min(SUGGESTION_MIN).max(SUGGESTION_MAX).default(8),
  /** Social post: the network it is written for. */
  network: SocialNetworkSchema.default('facebook'),
});
export type AiGenerateParams = z.input<typeof AiGenerateParamsSchema>;
export type AiGenerateParamsParsed = z.output<typeof AiGenerateParamsSchema>;

export const AiGenerateRequestSchema = z.object({
  type: z.literal('ai/generate'),
  params: AiGenerateParamsSchema,
});
export const AiHistoryListRequestSchema = z.object({ type: z.literal('ai/history-list') });
export const AiHistoryDeleteRequestSchema = z.object({
  type: z.literal('ai/history-delete'),
  id: z.string().min(1).max(64),
});
export const AiHistoryClearRequestSchema = z.object({ type: z.literal('ai/history-clear') });
export const AiHistoryExportRequestSchema = z.object({ type: z.literal('ai/history-export') });

export const AiRequestSchema = z.discriminatedUnion('type', [
  AiGenerateRequestSchema,
  AiHistoryListRequestSchema,
  AiHistoryDeleteRequestSchema,
  AiHistoryClearRequestSchema,
  AiHistoryExportRequestSchema,
]);
export type AiRequest = z.infer<typeof AiRequestSchema>;

export const AiWarningSchema = z.enum(['truncated', 'faq_too_few', 'empty']);
export type AiWarning = z.infer<typeof AiWarningSchema>;

/** One generation, as kept in the local AI history (user content, exportable). */
export const AiGenerationSchema = z.strictObject({
  id: z.string().min(1).max(64),
  createdAt: z.number().int().nonnegative(),
  kind: AiKindSchema,
  provider: LlmProviderSchema,
  model: z.string().max(100),
  tone: AiToneSchema,
  language: AiLanguageSchema,
  text: z.string().max(10_000),
  chars: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  warnings: z.array(AiWarningSchema),
});
export type AiGeneration = z.infer<typeof AiGenerationSchema>;

export const AI_HISTORY_FORMAT = 'gbp-maps-extension.ai-history';
export const AiHistoryExportSchema = z.strictObject({
  format: z.literal(AI_HISTORY_FORMAT),
  version: z.literal(1),
  exportedAt: z.number().int().nonnegative(),
  generations: z.array(AiGenerationSchema).max(MAX_AI_HISTORY),
});
export type AiHistoryExport = z.infer<typeof AiHistoryExportSchema>;

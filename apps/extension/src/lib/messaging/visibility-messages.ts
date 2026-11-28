import { z } from 'zod';
import { LlmProviderSchema } from './ai-messages';

/**
 * AI visibility check (`ai-visibility/*`): asks the configured LLM providers
 * the same "which businesses would you recommend" question several times and
 * counts how often the profile is named. It measures the model through its
 * API, without web search; it is not what a consumer assistant shows.
 */

export const VISIBILITY_DEFAULT_RUNS = 3;
export const VISIBILITY_MAX_RUNS = 5;
/** Names kept from one answer. */
export const VISIBILITY_MAX_NAMES = 10;
export const VISIBILITY_MAX_COMPETITORS = 10;
export const MAX_VISIBILITY_HISTORY = 30;

export const VisibilityParamsSchema = z.object({
  /** Name of the business to look for in the answers (never sent to the model). */
  profileName: z.string().trim().min(1).max(300),
  keyword: z.string().trim().min(1).max(100),
  city: z.string().trim().min(1).max(120),
  /** Times each provider is asked. */
  runs: z.number().int().min(1).max(VISIBILITY_MAX_RUNS).default(VISIBILITY_DEFAULT_RUNS),
  /** Omitted: every provider with a saved key. */
  providers: z.array(LlmProviderSchema).min(1).max(2).optional(),
});
export type VisibilityParams = z.input<typeof VisibilityParamsSchema>;
export type VisibilityParamsParsed = z.output<typeof VisibilityParamsSchema>;

const id = z.string().min(1).max(64);

export const AiVisibilityRequestSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ai-visibility/run'), params: VisibilityParamsSchema }),
  z.object({ type: z.literal('ai-visibility/list') }),
  z.object({ type: z.literal('ai-visibility/delete'), id }),
  z.object({ type: z.literal('ai-visibility/clear') }),
  z.object({ type: z.literal('ai-visibility/export') }),
]);
export type AiVisibilityRequest = z.infer<typeof AiVisibilityRequestSchema>;

const name = z.string().max(200);
const position = z.number().min(1).max(VISIBILITY_MAX_NAMES);

/** One answer of one provider. */
export const VisibilityRunSchema = z.strictObject({
  /** Business names in the order the model listed them. */
  names: z.array(name).max(VISIBILITY_MAX_NAMES),
  /** 1-based position of the profile in that list; null when it is not there. */
  position: position.nullable(),
  /** Short error code when the call failed (then `names` is empty). */
  error: z.string().max(40).optional(),
});
export type VisibilityRun = z.infer<typeof VisibilityRunSchema>;

export const VisibilityStatsSchema = z.strictObject({
  /** Answers asked for. */
  runs: z.number().int().nonnegative(),
  /** Answers that came back. */
  completed: z.number().int().nonnegative(),
  /** Answers that name the profile. */
  mentions: z.number().int().nonnegative(),
  /** Average position over the answers that name it; null when none does. */
  avgPosition: z.number().min(1).nullable(),
});
export type VisibilityStats = z.infer<typeof VisibilityStatsSchema>;

export const VisibilityCompetitorSchema = z.strictObject({
  name,
  /** Answers that name this business. */
  count: z.number().int().positive(),
  avgPosition: z.number().min(1),
});
export type VisibilityCompetitor = z.infer<typeof VisibilityCompetitorSchema>;

export const VisibilityProviderResultSchema = z.strictObject({
  provider: LlmProviderSchema,
  model: z.string().max(100),
  stats: VisibilityStatsSchema,
  runs: z.array(VisibilityRunSchema).max(VISIBILITY_MAX_RUNS),
});
export type VisibilityProviderResult = z.infer<typeof VisibilityProviderResultSchema>;

/** One check, as kept in the local history (model output plus the user's own inputs). */
export const VisibilityCheckSchema = z.strictObject({
  id,
  createdAt: z.number().int().nonnegative(),
  profileName: z.string().max(300),
  keyword: z.string().max(100),
  city: z.string().max(120),
  runsPerProvider: z.number().int().min(1).max(VISIBILITY_MAX_RUNS),
  providers: z.array(VisibilityProviderResultSchema).min(1).max(2),
  overall: VisibilityStatsSchema,
  competitors: z.array(VisibilityCompetitorSchema).max(VISIBILITY_MAX_COMPETITORS),
});
export type VisibilityCheck = z.infer<typeof VisibilityCheckSchema>;

export const VISIBILITY_EXPORT_FORMAT = 'gbp-maps-extension.ai-visibility';
export const VisibilityExportSchema = z.strictObject({
  format: z.literal(VISIBILITY_EXPORT_FORMAT),
  version: z.literal(1),
  exportedAt: z.number().int().nonnegative(),
  /** What the numbers mean, so an exported file is not misread. */
  note: z.string().max(400),
  checks: z.array(VisibilityCheckSchema).max(MAX_VISIBILITY_HISTORY),
});
export type VisibilityExport = z.infer<typeof VisibilityExportSchema>;

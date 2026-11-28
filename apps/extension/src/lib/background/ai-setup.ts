import type { MessageResponse } from '@gbp/shared';
import { buildAiHistoryExport, type AiHistoryStore } from '../ai/history';
import { buildPrompt, checkOutput, selectProvider } from '../ai/prompt';
import { formatSuggestions, parseSuggestions } from '../ai/suggestions';
import { errorCode } from '../geogrid/errors';
import {
  AiGenerateParamsSchema,
  AiRequestSchema,
  isSuggestionKind,
  type AiGenerateParamsParsed,
  type AiGeneration,
  type AiRequest,
  type LlmProvider,
} from '../messaging/ai-messages';
import type { GenerateInput, GenerateOutput } from '../providers/llm';
import { definePageModule } from './modules';

export interface AiSetupDeps {
  store: AiHistoryStore;
  /** byok.generate: the user's own OpenAI or Anthropic key, read only in the service worker. */
  generate: (provider: LlmProvider, input: GenerateInput) => Promise<GenerateOutput>;
  /** Providers with a saved key (vault status, no secret). */
  configured: () => Promise<string[]>;
  now: () => number;
  newId: () => string;
}

function ok<T>(data: T): MessageResponse<T> {
  return { ok: true, data };
}

/**
 * Category and Service Finder answers are re-written as clean `Name :: detail`
 * lines: capped per item, without repeats and without what the profile has.
 */
function canonicalText(params: AiGenerateParamsParsed, raw: string): string {
  if (!isSuggestionKind(params.kind)) return raw;
  const exclude =
    params.kind === 'category_finder' ? params.profile.categories : (params.profile.services ?? []);
  const cleaned = raw
    .trim()
    .replace(/^```[a-z]*\n?/i, '')
    .replace(/\n?```$/, '');
  return formatSuggestions(
    parseSuggestions(params.kind, cleaned, { exclude, maxItems: params.suggestionCount }),
  );
}

/**
 * `ai/*` routes. The prompt is built here, from validated
 * params, and sent straight to OpenAI or Anthropic: never through our API.
 */
export function createAiModule(deps: AiSetupDeps) {
  async function handle(msg: AiRequest): Promise<MessageResponse<unknown>> {
    try {
      switch (msg.type) {
        case 'ai/generate': {
          const params = AiGenerateParamsSchema.parse(msg.params);
          const choice = selectProvider(await deps.configured(), params.provider);
          if (!choice.ok) return { ok: false, error: choice.error };
          const prompt = buildPrompt(params);
          const out = await deps.generate(choice.provider, prompt);
          const checked = checkOutput(params.kind, canonicalText(params, out.text));
          if (!checked.text) return { ok: false, error: 'empty_output' };
          const generation: AiGeneration = {
            id: deps.newId(),
            createdAt: deps.now(),
            kind: params.kind,
            provider: choice.provider,
            model: out.model.slice(0, 100),
            tone: params.tone,
            language: params.language,
            text: checked.text,
            chars: checked.chars,
            limit: checked.limit,
            warnings: checked.warnings,
          };
          await deps.store.add(generation);
          return ok(generation);
        }
        case 'ai/history-list':
          return ok(await deps.store.list());
        case 'ai/history-delete':
          await deps.store.delete(msg.id);
          return ok(null);
        case 'ai/history-clear':
          await deps.store.clear();
          return ok(null);
        case 'ai/history-export':
          return ok(buildAiHistoryExport(await deps.store.list(), deps.now()));
      }
    } catch (err) {
      return { ok: false, error: errorCode(err) };
    }
  }

  return definePageModule({ prefix: 'ai/', schema: AiRequestSchema, handle });
}

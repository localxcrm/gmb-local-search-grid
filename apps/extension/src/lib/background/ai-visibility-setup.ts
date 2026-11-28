import type { MessageResponse } from '@gbp/shared';
import {
  buildVisibilityPrompt,
  parseRecommendations,
  positionOf,
  topCompetitors,
  visibilityStats,
} from '../ai/visibility';
import { buildVisibilityExport, type VisibilityStore } from '../ai/visibility-store';
import { errorCode } from '../geogrid/errors';
import { LLM_PROVIDERS, type LlmProvider } from '../messaging/ai-messages';
import {
  AiVisibilityRequestSchema,
  type AiVisibilityRequest,
  type VisibilityCheck,
  type VisibilityParamsParsed,
  type VisibilityProviderResult,
  type VisibilityRun,
} from '../messaging/visibility-messages';
import type { GenerateInput, GenerateOutput } from '../providers/llm';
import { definePageModule } from './modules';

export interface AiVisibilitySetupDeps {
  store: VisibilityStore;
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
 * `ai-visibility/*` routes. Each provider is asked the same
 * question `runs` times, one call after the other; providers run side by
 * side. Calls go straight to OpenAI / Anthropic with the user's key.
 */
export function createAiVisibilityModule(deps: AiVisibilitySetupDeps) {
  async function askProvider(
    provider: LlmProvider,
    params: VisibilityParamsParsed,
  ): Promise<VisibilityProviderResult> {
    const prompt = buildVisibilityPrompt(params);
    const runs: VisibilityRun[] = [];
    let model = '';
    for (let i = 0; i < params.runs; i++) {
      try {
        const out = await deps.generate(provider, prompt);
        model = out.model.slice(0, 100);
        const names = parseRecommendations(out.text).map((n) => n.slice(0, 200));
        runs.push({ names, position: positionOf(names, params.profileName) });
      } catch (err) {
        runs.push({ names: [], position: null, error: errorCode(err) });
      }
    }
    return { provider, model, stats: visibilityStats(runs), runs };
  }

  async function run(params: VisibilityParamsParsed): Promise<MessageResponse<unknown>> {
    const configured = await deps.configured();
    const available = LLM_PROVIDERS.filter((p) => configured.includes(p));
    if (available.length === 0) return { ok: false, error: 'not_configured' };
    const wanted = params.providers ? [...new Set(params.providers)] : available;
    if (wanted.some((p) => !available.includes(p))) {
      return { ok: false, error: 'provider_not_configured' };
    }
    const providers = await Promise.all(wanted.map((p) => askProvider(p, params)));
    const allRuns = providers.flatMap((p) => p.runs);
    const overall = visibilityStats(allRuns);
    // Nothing came back at all: report why instead of saving an empty check.
    if (overall.completed === 0) {
      return { ok: false, error: allRuns.find((r) => r.error)?.error ?? 'internal_error' };
    }
    const check: VisibilityCheck = {
      id: deps.newId(),
      createdAt: deps.now(),
      profileName: params.profileName,
      keyword: params.keyword,
      city: params.city,
      runsPerProvider: params.runs,
      providers,
      overall,
      competitors: topCompetitors(allRuns, params.profileName),
    };
    await deps.store.add(check);
    return ok(check);
  }

  async function handle(msg: AiVisibilityRequest): Promise<MessageResponse<unknown>> {
    try {
      switch (msg.type) {
        case 'ai-visibility/run':
          return await run(msg.params);
        case 'ai-visibility/list':
          return ok(await deps.store.list());
        case 'ai-visibility/delete':
          await deps.store.delete(msg.id);
          return ok(null);
        case 'ai-visibility/clear':
          await deps.store.clear();
          return ok(null);
        case 'ai-visibility/export':
          return ok(buildVisibilityExport(await deps.store.list(), deps.now()));
      }
    } catch (err) {
      return { ok: false, error: errorCode(err) };
    }
  }

  return definePageModule({
    prefix: 'ai-visibility/',
    schema: AiVisibilityRequestSchema,
    handle,
  });
}

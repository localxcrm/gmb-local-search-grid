import { z } from 'zod';
import type { AnthropicSecret } from '../byok/provider-meta';
import { ProviderError, httpErrorCode } from './errors';
import type { FetchProvider } from './fetch-provider';
import {
  GENERATE_TIMEOUT_MS,
  GenerateInputSchema,
  TEST_TIMEOUT_MS,
  type GenerateInput,
  type GenerateOutput,
} from './llm';

/** Anthropic Messages API client (service worker only). */

export const ANTHROPIC_BASE = 'https://api.anthropic.com/v1';
export const ANTHROPIC_VERSION = '2023-06-01';
export const DEFAULT_ANTHROPIC_MODEL = 'claude-haiku-5-5';

const ErrorBodySchema = z.looseObject({
  error: z.looseObject({ type: z.string().nullish(), message: z.string().nullish() }),
});

const MessageResponseSchema = z.looseObject({
  model: z.string(),
  content: z.array(z.looseObject({ type: z.string(), text: z.string().nullish() })),
  usage: z.looseObject({ input_tokens: z.number(), output_tokens: z.number() }).nullish(),
});

/** Keeps the HTTP status and error type only; the message is used for classification, not shown. */
function anthropicError(status: number, body: unknown): ProviderError {
  const parsed = ErrorBodySchema.safeParse(body);
  const type = parsed.success ? parsed.data.error.type : undefined;
  const message = parsed.success ? (parsed.data.error.message ?? '') : '';
  const detail = [`HTTP ${status}`, type].filter(Boolean).join(' ');
  if (status === 400 && /credit balance/i.test(message)) {
    return new ProviderError('insufficient_quota', detail, status);
  }
  if (status === 529) return new ProviderError('provider_unavailable', detail, status);
  return new ProviderError(httpErrorCode(status), detail, status);
}

export function createAnthropicClient(
  fetchProvider: FetchProvider,
  secret: AnthropicSecret,
  options: { defaultModel?: string } = {},
) {
  const defaultModel = options.defaultModel ?? DEFAULT_ANTHROPIC_MODEL;
  const headers = {
    'x-api-key': secret.apiKey,
    'anthropic-version': ANTHROPIC_VERSION,
    // Required for calls from a browser context (our service worker).
    'anthropic-dangerous-direct-browser-access': 'true',
    'Content-Type': 'application/json',
  };

  async function messages(payload: Record<string, unknown>, timeoutMs: number) {
    const { status, body } = await fetchProvider(`${ANTHROPIC_BASE}/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      timeoutMs,
    });
    if (status !== 200) throw anthropicError(status, body);
    const parsed = MessageResponseSchema.safeParse(body);
    if (!parsed.success) throw new ProviderError('bad_response', undefined, status);
    return parsed.data;
  }

  return {
    /** Connection test: smallest possible message (max_tokens 1). */
    async test(): Promise<void> {
      await messages(
        { model: defaultModel, max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] },
        TEST_TIMEOUT_MS,
      );
    },

    async generate(input: GenerateInput): Promise<GenerateOutput> {
      const { system, user, maxTokens, model } = GenerateInputSchema.parse(input);
      const data = await messages(
        {
          model: model ?? defaultModel,
          max_tokens: maxTokens,
          ...(system ? { system } : {}),
          messages: [{ role: 'user', content: user }],
        },
        GENERATE_TIMEOUT_MS,
      );
      return {
        text: data.content
          .filter((block) => block.type === 'text')
          .map((block) => block.text ?? '')
          .join(''),
        model: data.model,
        usage: {
          inputTokens: data.usage?.input_tokens ?? 0,
          outputTokens: data.usage?.output_tokens ?? 0,
        },
      };
    },
  };
}

export type AnthropicClient = ReturnType<typeof createAnthropicClient>;

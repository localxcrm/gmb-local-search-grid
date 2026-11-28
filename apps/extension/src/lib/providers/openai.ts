import { z } from 'zod';
import type { OpenAiSecret } from '../byok/provider-meta';
import { ProviderError, httpErrorCode } from './errors';
import type { FetchProvider } from './fetch-provider';
import {
  GENERATE_TIMEOUT_MS,
  GenerateInputSchema,
  TEST_TIMEOUT_MS,
  type GenerateInput,
  type GenerateOutput,
} from './llm';

/** OpenAI client (service worker only). Bearer auth with the user's key. */

export const OPENAI_BASE = 'https://api.openai.com/v1';
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

const ErrorBodySchema = z.looseObject({
  error: z.looseObject({ type: z.string().nullish(), code: z.string().nullish() }),
});

const ChatResponseSchema = z.looseObject({
  model: z.string(),
  choices: z.array(z.looseObject({ message: z.looseObject({ content: z.string().nullish() }) })),
  usage: z.looseObject({ prompt_tokens: z.number(), completion_tokens: z.number() }).nullish(),
});

const ImageResponseSchema = z.looseObject({
  data: z.array(z.looseObject({ b64_json: z.string().nullish() })).min(1),
  output_format: z.string().nullish(),
  usage: z.looseObject({ input_tokens: z.number(), output_tokens: z.number() }).nullish(),
});

/** Image generation can take much longer than a text completion. */
export const IMAGE_TIMEOUT_MS = 120_000;

export const ImageInputSchema = z.object({
  prompt: z.string().min(1).max(32_000),
  model: z.string().regex(/^[A-Za-z0-9._:-]{1,100}$/),
  size: z.enum(['1024x1024', '1536x1024', '1024x1536']),
  quality: z.enum(['low', 'medium', 'high']),
});
export type ImageInput = z.infer<typeof ImageInputSchema>;

export interface ImageOutput {
  /** Base64 JPEG bytes. */
  base64: string;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  model: string;
  usage: { inputTokens: number; outputTokens: number } | null;
}

const IMAGE_MIME = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

/**
 * OpenAI error messages can echo a masked key, so only the HTTP status and
 * the error type/code are kept, never the message.
 */
function openAiError(status: number, body: unknown): ProviderError {
  const parsed = ErrorBodySchema.safeParse(body);
  const code = parsed.success ? parsed.data.error.code : undefined;
  const type = parsed.success ? parsed.data.error.type : undefined;
  const detail = [`HTTP ${status}`, type, code].filter(Boolean).join(' ');
  if (status === 429 && code === 'insufficient_quota') {
    return new ProviderError('insufficient_quota', detail, status);
  }
  return new ProviderError(httpErrorCode(status), detail, status);
}

export function createOpenAiClient(
  fetchProvider: FetchProvider,
  secret: OpenAiSecret,
  options: { defaultModel?: string } = {},
) {
  const defaultModel = options.defaultModel ?? DEFAULT_OPENAI_MODEL;
  const auth = { Authorization: `Bearer ${secret.apiKey}` };

  return {
    /** Connection test: lists models (no tokens used). */
    async test(): Promise<void> {
      const { status, body } = await fetchProvider(`${OPENAI_BASE}/models`, {
        headers: auth,
        timeoutMs: TEST_TIMEOUT_MS,
      });
      if (status !== 200) throw openAiError(status, body);
    },

    async generate(input: GenerateInput): Promise<GenerateOutput> {
      const { system, user, maxTokens, model } = GenerateInputSchema.parse(input);
      const { status, body } = await fetchProvider(`${OPENAI_BASE}/chat/completions`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model ?? defaultModel,
          messages: [
            ...(system ? [{ role: 'system', content: system }] : []),
            { role: 'user', content: user },
          ],
          max_completion_tokens: maxTokens,
        }),
        timeoutMs: GENERATE_TIMEOUT_MS,
      });
      if (status !== 200) throw openAiError(status, body);
      const parsed = ChatResponseSchema.safeParse(body);
      if (!parsed.success) throw new ProviderError('bad_response', undefined, status);
      return {
        text: parsed.data.choices[0]?.message.content ?? '',
        model: parsed.data.model,
        usage: {
          inputTokens: parsed.data.usage?.prompt_tokens ?? 0,
          outputTokens: parsed.data.usage?.completion_tokens ?? 0,
        },
      };
    },

    /**
     * One image from `POST /v1/images/generations` (GPT image models, which
     * always answer with base64). Parameters follow the API reference as of
     * 2026-11-18: `model` is required, JPEG output keeps the reply small.
     */
    async image(input: ImageInput): Promise<ImageOutput> {
      const { prompt, model, size, quality } = ImageInputSchema.parse(input);
      const { status, body } = await fetchProvider(`${OPENAI_BASE}/images/generations`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          prompt,
          n: 1,
          size,
          quality,
          output_format: 'jpeg',
          output_compression: 90,
        }),
        timeoutMs: IMAGE_TIMEOUT_MS,
      });
      if (status !== 200) throw openAiError(status, body);
      const parsed = ImageResponseSchema.safeParse(body);
      const base64 = parsed.success ? parsed.data.data[0]?.b64_json : null;
      if (!parsed.success || !base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
        throw new ProviderError('bad_response', undefined, status);
      }
      const format = parsed.data.output_format ?? 'jpeg';
      return {
        base64,
        mime: IMAGE_MIME[format as keyof typeof IMAGE_MIME] ?? 'image/jpeg',
        model,
        usage: parsed.data.usage
          ? {
              inputTokens: parsed.data.usage.input_tokens,
              outputTokens: parsed.data.usage.output_tokens,
            }
          : null,
      };
    },
  };
}

export type OpenAiClient = ReturnType<typeof createOpenAiClient>;

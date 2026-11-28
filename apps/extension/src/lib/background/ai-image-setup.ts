import type { MessageResponse } from '@gbp/shared';
import { actualImageCost, buildImagePrompt, estimateImageCost } from '../ai/image';
import { errorCode } from '../geogrid/errors';
import {
  AiImageRequestSchema,
  DEFAULT_IMAGE_MODEL,
  ImageModelSchema,
  type AiImageRequest,
  type GeneratedImage,
  type ImageEstimate,
} from '../messaging/ai-image-messages';
import type { ImageInput, ImageOutput } from '../providers/openai';
import { definePageModule } from './modules';

export interface AiImageSetupDeps {
  /** byok.image: the user's own OpenAI key, read only in the service worker. */
  image: (input: ImageInput) => Promise<ImageOutput>;
  /** Providers with a saved key (vault status, no secret). */
  configured: () => Promise<string[]>;
  /** Image model saved in Settings (anything invalid falls back to the default). */
  model: () => Promise<unknown>;
  now: () => number;
  /** Called every few seconds while the image is being made (keeps the service worker awake). */
  keepAlive?: () => void;
}

const KEEP_ALIVE_MS = 20_000;

function ok<T>(data: T): MessageResponse<T> {
  return { ok: true, data };
}

/**
 * `ai-image/*` routes. The estimate is shown first; generating
 * needs the estimate the user accepted, and is refused when the price changed
 * in between (other model, size or quality). Nothing is stored.
 */
export function createAiImageModule(deps: AiImageSetupDeps) {
  async function currentModel(): Promise<string> {
    const parsed = ImageModelSchema.safeParse(await deps.model().catch(() => undefined));
    return parsed.success ? parsed.data : DEFAULT_IMAGE_MODEL;
  }

  async function handle(msg: AiImageRequest): Promise<MessageResponse<unknown>> {
    try {
      const model = await currentModel();
      const { size, quality } = msg.params;
      const estimateUsd = estimateImageCost(model, size, quality);
      const openAiConfigured = (await deps.configured()).includes('openai');
      if (msg.type === 'ai-image/estimate') {
        const estimate: ImageEstimate = { model, size, quality, estimateUsd, openAiConfigured };
        return ok(estimate);
      }
      // Images need the OpenAI endpoint; an Anthropic key alone is not enough.
      if (!openAiConfigured) return { ok: false, error: 'openai_required' };
      if (msg.confirmedCost !== estimateUsd) return { ok: false, error: 'estimate_changed' };
      const timer = deps.keepAlive ? setInterval(deps.keepAlive, KEEP_ALIVE_MS) : undefined;
      let out: ImageOutput;
      try {
        out = await deps.image({ prompt: buildImagePrompt(msg.params), model, size, quality });
      } finally {
        clearInterval(timer);
      }
      const image: GeneratedImage = {
        base64: out.base64,
        mime: out.mime,
        model: out.model.slice(0, 100),
        size,
        quality,
        createdAt: deps.now(),
        estimateUsd,
        costUsd: actualImageCost(model, out.usage),
      };
      return ok(image);
    } catch (err) {
      return { ok: false, error: errorCode(err) };
    }
  }

  return definePageModule({ prefix: 'ai-image/', schema: AiImageRequestSchema, handle });
}

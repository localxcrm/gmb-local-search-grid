import { z } from 'zod';
import { AiProfileSchema } from './ai-messages';

/**
 * Image generator routes (`ai-image/*`) between our extension pages and the
 * service worker. Images come from the OpenAI image endpoint with the user's
 * own OpenAI key; there is no Anthropic equivalent, so the tool is disabled
 * without an OpenAI key. The image travels back as base64 and is turned into
 * a local blob by the page: it is never stored or sent anywhere else.
 */

/** Sizes every current GPT image model accepts. */
export const IMAGE_SIZES = ['1024x1024', '1536x1024', '1024x1536'] as const;
export const ImageSizeSchema = z.enum(IMAGE_SIZES);
export type ImageSize = z.infer<typeof ImageSizeSchema>;

export const IMAGE_QUALITIES = ['low', 'medium', 'high'] as const;
export const ImageQualitySchema = z.enum(IMAGE_QUALITIES);
export type ImageQuality = z.infer<typeof ImageQualitySchema>;

export const IMAGE_STYLES = ['photo', 'illustration', 'flat'] as const;
export const ImageStyleSchema = z.enum(IMAGE_STYLES);
export type ImageStyle = z.infer<typeof ImageStyleSchema>;

/** Model id as typed in Settings (letters, digits, dot, dash, colon, underscore). */
export const ImageModelSchema = z.string().regex(/^[A-Za-z0-9._:-]{1,100}$/);
/**
 * Default image model. Checked against the OpenAI API reference on
 * 2026-11-18: `POST /v1/images/generations` has no default model, and
 * `gpt-image-1-mini` is the cheapest listed model with a published
 * per-image price table. Change it in Settings when OpenAI retires it.
 */
export const DEFAULT_IMAGE_MODEL = 'gpt-image-1-mini';
/** chrome.storage.sync key of the image model chosen in Settings. */
export const IMAGE_MODEL_KEY = 'ai:image-model';

export const MAX_IMAGE_TOPIC = 500;

export const ImageParamsSchema = z.object({
  profile: AiProfileSchema,
  /** What the picture is about (the user's own words). */
  topic: z.string().trim().min(1).max(MAX_IMAGE_TOPIC),
  style: ImageStyleSchema.default('photo'),
  size: ImageSizeSchema.default('1024x1024'),
  quality: ImageQualitySchema.default('low'),
});
export type ImageParams = z.input<typeof ImageParamsSchema>;
export type ImageParamsParsed = z.output<typeof ImageParamsSchema>;

export const ImageEstimateRequestSchema = z.object({
  type: z.literal('ai-image/estimate'),
  params: ImageParamsSchema,
});
export const ImageGenerateRequestSchema = z.object({
  type: z.literal('ai-image/generate'),
  params: ImageParamsSchema,
  /** The estimate the user saw and accepted; null when the model has no published price. */
  confirmedCost: z.number().min(0).max(100).nullable(),
});
export const AiImageRequestSchema = z.discriminatedUnion('type', [
  ImageEstimateRequestSchema,
  ImageGenerateRequestSchema,
]);
export type AiImageRequest = z.infer<typeof AiImageRequestSchema>;

export const ImageEstimateSchema = z.object({
  model: z.string().max(100),
  size: ImageSizeSchema,
  quality: ImageQualitySchema,
  /** Approximate cost of one image (USD); null when the model has no published per-image price. */
  estimateUsd: z.number().nonnegative().nullable(),
  /** Whether an OpenAI key is saved. */
  openAiConfigured: z.boolean(),
});
export type ImageEstimate = z.infer<typeof ImageEstimateSchema>;

/** About 9 MB of image data, far above what one 1536-pixel JPEG needs. */
export const MAX_IMAGE_BASE64_CHARS = 12_000_000;

export const GeneratedImageSchema = z.object({
  /** Base64 image bytes (no data: prefix). */
  base64: z.string().min(1).max(MAX_IMAGE_BASE64_CHARS),
  mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  model: z.string().max(100),
  size: ImageSizeSchema,
  quality: ImageQualitySchema,
  createdAt: z.number().int().nonnegative(),
  estimateUsd: z.number().nonnegative().nullable(),
  /** Cost computed from the token usage OpenAI reported; null when it reported none. */
  costUsd: z.number().nonnegative().nullable(),
});
export type GeneratedImage = z.infer<typeof GeneratedImageSchema>;

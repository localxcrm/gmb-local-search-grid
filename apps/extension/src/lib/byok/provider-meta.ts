import { z } from 'zod';
import { DATAFORSEO_SIGNUP_URL } from '../constants';

/**
 * BYOK provider metadata shared by the service worker and our extension pages.
 * UI-safe: no crypto, no network, no secrets. The vault and the HTTP clients
 * (src/lib/vault, src/lib/providers) are service-worker only.
 */

export const PROVIDER_IDS = ['openai', 'anthropic', 'dataforseo'] as const;
export const ProviderIdSchema = z.enum(PROVIDER_IDS);
export type ProviderId = z.infer<typeof ProviderIdSchema>;

/** Host of each provider. Must match `optional_host_permissions` in wxt.config.ts. */
export const PROVIDER_HOSTS: Readonly<Record<ProviderId, string>> = Object.freeze({
  openai: 'api.openai.com',
  anthropic: 'api.anthropic.com',
  dataforseo: 'api.dataforseo.com',
});

/**
 * Where the user creates or finds the credentials this card asks for (checked 2026-11-18).
 * DataForSEO: the sign-up (referral) link; the API login and password are then under
 * API Access in the DataForSEO dashboard.
 */
export const PROVIDER_KEY_URLS: Readonly<Record<ProviderId, string>> = Object.freeze({
  openai: 'https://platform.openai.com/api-keys',
  anthropic: 'https://platform.claude.com/settings/keys',
  dataforseo: DATAFORSEO_SIGNUP_URL,
});

/** Match pattern passed to `permissions.request` / `permissions.contains`. */
export function providerOriginPattern(provider: ProviderId): string {
  return `https://${PROVIDER_HOSTS[provider]}/*`;
}

const apiKey = z
  .string()
  .trim()
  .min(8)
  .max(512)
  .regex(/^[\x21-\x7e]+$/, 'printable ASCII without spaces');

export const OpenAiSecretSchema = z.object({ apiKey }).strict();
export const AnthropicSecretSchema = z.object({ apiKey }).strict();
export const DataForSeoSecretSchema = z
  .object({
    login: z.string().trim().min(1).max(256),
    password: z.string().min(1).max(256),
  })
  .strict();

export type OpenAiSecret = z.infer<typeof OpenAiSecretSchema>;
export type AnthropicSecret = z.infer<typeof AnthropicSecretSchema>;
export type DataForSeoSecret = z.infer<typeof DataForSeoSecretSchema>;

export interface ProviderSecrets {
  openai: OpenAiSecret;
  anthropic: AnthropicSecret;
  dataforseo: DataForSeoSecret;
}

export const PROVIDER_SECRET_SCHEMAS = {
  openai: OpenAiSecretSchema,
  anthropic: AnthropicSecretSchema,
  dataforseo: DataForSeoSecretSchema,
} as const satisfies { [P in ProviderId]: z.ZodType<ProviderSecrets[P]> };

/** A provider with a saved secret. Never carries the secret itself. */
export const ConfiguredProviderSchema = z.object({
  provider: ProviderIdSchema,
  updatedAt: z.number(),
});
export type ConfiguredProvider = z.infer<typeof ConfiguredProviderSchema>;

/** Shortest PIN accepted to unlock (PINs set before the minimum was raised). */
export const PIN_MIN_LENGTH = 4;
/** Shortest PIN that can be set: the lockout does not survive a copied profile, length does. */
export const NEW_PIN_MIN_LENGTH = 8;
export const PIN_MAX_LENGTH = 64;
export const PinSchema = z.string().min(PIN_MIN_LENGTH).max(PIN_MAX_LENGTH);
export const NewPinSchema = z.string().min(NEW_PIN_MIN_LENGTH).max(PIN_MAX_LENGTH);

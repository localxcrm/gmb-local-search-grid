import { z } from 'zod';
import {
  AnthropicSecretSchema,
  ConfiguredProviderSchema,
  DataForSeoSecretSchema,
  OpenAiSecretSchema,
  NewPinSchema,
  PinSchema,
  ProviderIdSchema,
} from '../byok/provider-meta';

/**
 * Messages between our extension pages (options, side panel) and the service
 * worker for the BYOK key vault. Pages send commands and plaintext only on
 * "save"; the service worker only ever answers with status, never a secret.
 * Content scripts can never reach these routes (see router.ts).
 */

const provider = ProviderIdSchema;

export const VaultStatusRequestSchema = z.object({ type: z.literal('vault/status') });

export const VaultSaveRequestSchema = z.object({
  type: z.literal('vault/save'),
  entry: z.discriminatedUnion('provider', [
    z.object({ provider: z.literal('openai'), secret: OpenAiSecretSchema }),
    z.object({ provider: z.literal('anthropic'), secret: AnthropicSecretSchema }),
    z.object({ provider: z.literal('dataforseo'), secret: DataForSeoSecretSchema }),
  ]),
});

export const VaultTestRequestSchema = z.object({ type: z.literal('vault/test'), provider });
export const VaultDeleteRequestSchema = z.object({ type: z.literal('vault/delete'), provider });
export const VaultPinEnableRequestSchema = z.object({
  type: z.literal('vault/pin-enable'),
  pin: NewPinSchema,
});
export const VaultPinChangeRequestSchema = z.object({
  type: z.literal('vault/pin-change'),
  currentPin: PinSchema,
  newPin: NewPinSchema,
});
export const VaultPinDisableRequestSchema = z.object({
  type: z.literal('vault/pin-disable'),
  pin: PinSchema,
});
export const VaultUnlockRequestSchema = z.object({
  type: z.literal('vault/unlock'),
  pin: PinSchema,
});
export const VaultLockRequestSchema = z.object({ type: z.literal('vault/lock') });
export const VaultWipeRequestSchema = z.object({ type: z.literal('vault/wipe') });

export const VaultRequestSchema = z.discriminatedUnion('type', [
  VaultStatusRequestSchema,
  VaultSaveRequestSchema,
  VaultTestRequestSchema,
  VaultDeleteRequestSchema,
  VaultPinEnableRequestSchema,
  VaultPinChangeRequestSchema,
  VaultPinDisableRequestSchema,
  VaultUnlockRequestSchema,
  VaultLockRequestSchema,
  VaultWipeRequestSchema,
]);
export type VaultRequest = z.infer<typeof VaultRequestSchema>;

/** chrome.storage.local key bumped on every vault change, so pages know to refresh their status. */
export const VAULT_REV_KEY = 'vault:rev';

export function isVaultMessageType(raw: unknown): boolean {
  return (
    typeof raw === 'object' &&
    raw !== null &&
    typeof (raw as { type?: unknown }).type === 'string' &&
    (raw as { type: string }).type.startsWith('vault/')
  );
}

/** Reply to every vault request except `vault/test`. */
export const VaultStatusSchema = z.object({
  pinEnabled: z.boolean(),
  /** PIN on and not unlocked in this browser session: secrets cannot be read. */
  locked: z.boolean(),
  failedAttempts: z.number().int().nonnegative(),
  /** Epoch ms until which unlock attempts are refused, or null. */
  lockedOutUntil: z.number().nullable(),
  configured: z.array(ConfiguredProviderSchema),
});
export type VaultStatus = z.infer<typeof VaultStatusSchema>;

/** Provider-side failure codes. Never contain or echo a secret. */
export const ProviderErrorCodeSchema = z.enum([
  'unauthorized',
  'forbidden',
  'ip_not_whitelisted',
  'payment_required',
  'insufficient_quota',
  'rate_limited',
  'provider_unavailable',
  'timeout',
  'network',
  'bad_response',
  'api_error',
]);
export type ProviderErrorCode = z.infer<typeof ProviderErrorCodeSchema>;

/** Reply data of `vault/test`. */
export const ProviderTestResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), balanceUsd: z.number().optional() }),
  z.object({
    status: z.literal('error'),
    code: ProviderErrorCodeSchema,
    /** Short, redacted provider status (e.g. DataForSEO status code and message). */
    detail: z.string().max(300).optional(),
  }),
]);
export type ProviderTestResult = z.infer<typeof ProviderTestResultSchema>;

/**
 * Envelope-level errors of vault routes (`{ ok: false, error }`). Provider
 * failures during a test come back as `ProviderTestResult` instead.
 */
export const VAULT_ERRORS = [
  'invalid_message',
  'internal_error',
  'vault_locked',
  'not_configured',
  'permission_required',
  'pin_invalid',
  'pin_locked_out',
  'pin_not_enabled',
  'pin_already_enabled',
  'vault_corrupted',
] as const;
export type VaultErrorCode = (typeof VAULT_ERRORS)[number];

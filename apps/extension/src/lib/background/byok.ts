import type { MessageResponse } from '@gbp/shared';
import { providerOriginPattern, type ProviderId } from '../byok/provider-meta';
import type {
  ProviderTestResult,
  VaultErrorCode,
  VaultRequest,
  VaultStatus,
} from '../messaging/vault-messages';
import { createAnthropicClient } from '../providers/anthropic';
import { createDataForSeoClient, type DataForSeoClient } from '../providers/dataforseo';
import { ProviderError } from '../providers/errors';
import type { FetchProvider } from '../providers/fetch-provider';
import type { GenerateInput, GenerateOutput } from '../providers/llm';
import { createOpenAiClient, type ImageInput, type ImageOutput } from '../providers/openai';
import { VaultError, type Vault } from '../vault';

/**
 * BYOK in the service worker: the only place that reads secrets from the
 * vault and hands them to provider clients. Replies to pages carry status,
 * never a secret.
 */

export interface ByokDeps {
  vault: Vault;
  fetchProvider: FetchProvider;
  /** `permissions.contains` for an origin pattern. */
  hasHostPermission: (originPattern: string) => Promise<boolean>;
  /** Default LLM models (configurable; the clients have constants as fallback). */
  models?: { openai?: string; anthropic?: string };
  /**
   * Called every `KEEP_ALIVE_MS` while a text generation is waiting for the
   * provider. Chrome stops an idle service worker after about 30 s even with
   * a fetch pending; any extension API call resets that timer.
   */
  keepAlive?: () => void;
}

export const KEEP_ALIVE_MS = 20_000;

export class ByokError extends Error {
  constructor(readonly code: VaultErrorCode) {
    super(code);
    this.name = 'ByokError';
  }
}

export function createByok(deps: ByokDeps) {
  async function requirePermission(provider: ProviderId): Promise<void> {
    if (!(await deps.hasHostPermission(providerOriginPattern(provider)))) {
      throw new ByokError('permission_required');
    }
  }

  async function secretOf<P extends ProviderId>(provider: P) {
    await requirePermission(provider);
    const secret = await deps.vault.getSecret(provider);
    if (!secret) throw new ByokError('not_configured');
    return secret;
  }

  async function llm(provider: 'openai' | 'anthropic') {
    if (provider === 'openai') {
      return createOpenAiClient(deps.fetchProvider, await secretOf('openai'), {
        ...(deps.models?.openai ? { defaultModel: deps.models.openai } : {}),
      });
    }
    return createAnthropicClient(deps.fetchProvider, await secretOf('anthropic'), {
      ...(deps.models?.anthropic ? { defaultModel: deps.models.anthropic } : {}),
    });
  }

  return {
    /** Connection test. Provider failures come back as a result, not a throw. */
    async test(provider: ProviderId): Promise<ProviderTestResult> {
      try {
        if (provider === 'dataforseo') {
          const client = createDataForSeoClient(deps.fetchProvider, await secretOf('dataforseo'));
          const { balanceUsd } = await client.userData();
          return { status: 'ok', balanceUsd };
        }
        await (await llm(provider)).test();
        return { status: 'ok' };
      } catch (err) {
        if (err instanceof ProviderError && err.code !== 'permission_required') {
          return { status: 'error', code: err.code, ...(err.detail ? { detail: err.detail } : {}) };
        }
        throw err;
      }
    },

    /**
     * Text generation for every LLM route (AI texts, AI visibility, website
     * meta suggestions). Keeps the service worker awake while the provider answers.
     */
    async generate(
      provider: 'openai' | 'anthropic',
      input: GenerateInput,
    ): Promise<GenerateOutput> {
      const client = await llm(provider);
      const timer = deps.keepAlive ? setInterval(deps.keepAlive, KEEP_ALIVE_MS) : undefined;
      try {
        return await client.generate(input);
      } finally {
        clearInterval(timer);
      }
    },

    /** One image from OpenAI. There is no other image provider: Anthropic keys cannot do this. */
    async image(input: ImageInput): Promise<ImageOutput> {
      return createOpenAiClient(deps.fetchProvider, await secretOf('openai')).image(input);
    },

    /** DataForSEO client for the geogrid and audits (phase 5). */
    async dataForSeo(): Promise<DataForSeoClient> {
      return createDataForSeoClient(deps.fetchProvider, await secretOf('dataforseo'));
    },

    requirePermission,
  };
}

export type Byok = ReturnType<typeof createByok>;

function ok<T>(data: T): MessageResponse<T> {
  return { ok: true, data };
}

/** Turns known errors into envelope codes; anything else is `internal_error`, with no details. */
export function toVaultFailure(err: unknown): MessageResponse<never> {
  if (err instanceof VaultError || err instanceof ByokError) return { ok: false, error: err.code };
  if (err instanceof ProviderError && err.code === 'permission_required') {
    return { ok: false, error: 'permission_required' };
  }
  return { ok: false, error: 'internal_error' };
}

/** Handles a validated vault request from one of our extension pages. */
export async function handleVaultRequest(
  msg: VaultRequest,
  vault: Vault,
  byok: Byok,
): Promise<MessageResponse<VaultStatus | ProviderTestResult>> {
  try {
    switch (msg.type) {
      case 'vault/status':
        break;
      case 'vault/save':
        await byok.requirePermission(msg.entry.provider);
        await vault.setSecret(msg.entry.provider, msg.entry.secret);
        break;
      case 'vault/test':
        return ok(await byok.test(msg.provider));
      case 'vault/delete':
        await vault.deleteSecret(msg.provider);
        break;
      case 'vault/pin-enable':
        await vault.enablePin(msg.pin);
        break;
      case 'vault/pin-change':
        await vault.changePin(msg.currentPin, msg.newPin);
        break;
      case 'vault/pin-disable':
        await vault.disablePin(msg.pin);
        break;
      case 'vault/unlock':
        await vault.unlock(msg.pin);
        break;
      case 'vault/lock':
        await vault.lock();
        break;
      case 'vault/wipe':
        await vault.wipeAll();
        break;
    }
    return ok(await vault.status());
  } catch (err) {
    return toVaultFailure(err);
  }
}

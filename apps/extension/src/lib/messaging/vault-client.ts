import { messageResponseSchema } from '@gbp/shared';
import type { z } from 'zod';
import type { ProviderId } from '../byok/provider-meta';
import {
  ProviderTestResultSchema,
  VaultStatusSchema,
  type ProviderTestResult,
  type VaultRequest,
  type VaultStatus,
} from './vault-messages';

const StatusReplySchema = messageResponseSchema(VaultStatusSchema);
const TestReplySchema = messageResponseSchema(ProviderTestResultSchema);

type SaveEntry = Extract<VaultRequest, { type: 'vault/save' }>['entry'];

/** Error thrown by the client; `message` is the service worker's error code. */
export class VaultClientError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'VaultClientError';
  }
}

export interface VaultClient {
  status(): Promise<VaultStatus>;
  save(entry: SaveEntry): Promise<VaultStatus>;
  test(provider: ProviderId): Promise<ProviderTestResult>;
  remove(provider: ProviderId): Promise<VaultStatus>;
  enablePin(pin: string): Promise<VaultStatus>;
  changePin(currentPin: string, newPin: string): Promise<VaultStatus>;
  disablePin(pin: string): Promise<VaultStatus>;
  unlock(pin: string): Promise<VaultStatus>;
  lock(): Promise<VaultStatus>;
  wipe(): Promise<VaultStatus>;
}

/**
 * Page side (options, side panel) of the vault routes. Sends commands, gets
 * status back; there is no request that returns a secret.
 */
export function createVaultClient(
  sendMessage: (message: unknown) => Promise<unknown>,
): VaultClient {
  async function call<T>(
    message: VaultRequest,
    schema: z.ZodType<{ ok: true; data: T } | { ok: false; error: string }>,
  ): Promise<T> {
    const reply = schema.safeParse(await sendMessage(message));
    if (!reply.success) throw new VaultClientError('invalid_reply');
    if (!reply.data.ok) throw new VaultClientError(reply.data.error);
    return reply.data.data;
  }
  const status = (message: VaultRequest) => call<VaultStatus>(message, StatusReplySchema);

  return {
    status: () => status({ type: 'vault/status' }),
    save: (entry) => status({ type: 'vault/save', entry }),
    test: (provider) => call<ProviderTestResult>({ type: 'vault/test', provider }, TestReplySchema),
    remove: (provider) => status({ type: 'vault/delete', provider }),
    enablePin: (pin) => status({ type: 'vault/pin-enable', pin }),
    changePin: (currentPin, newPin) => status({ type: 'vault/pin-change', currentPin, newPin }),
    disablePin: (pin) => status({ type: 'vault/pin-disable', pin }),
    unlock: (pin) => status({ type: 'vault/unlock', pin }),
    lock: () => status({ type: 'vault/lock' }),
    wipe: () => status({ type: 'vault/wipe' }),
  };
}

/** Subscribes to vault changes (any extension context bumps `vault:rev`). */
export type VaultSubscribe = (onChange: () => void) => () => void;

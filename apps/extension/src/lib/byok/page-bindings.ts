import { browser } from 'wxt/browser';
import {
  createVaultClient,
  type VaultClient,
  type VaultSubscribe,
} from '../messaging/vault-client';
import { VAULT_REV_KEY } from '../messaging/vault-messages';
import { providerOriginPattern, type ProviderId } from './provider-meta';

/** Real browser bindings for our extension pages (options, side panel). */

export function browserVaultClient(): VaultClient {
  return createVaultClient((m) => browser.runtime.sendMessage(m));
}

/**
 * Asks for the provider's optional host permission. Must be called directly
 * from a click handler (user gesture), before any other await.
 */
export function requestProviderPermission(provider: ProviderId): Promise<boolean> {
  return browser.permissions.request({ origins: [providerOriginPattern(provider)] });
}

export const subscribeToVault: VaultSubscribe = (onChange) => {
  const listener = (changes: Record<string, unknown>, area: string) => {
    if (area === 'local' && VAULT_REV_KEY in changes) onChange();
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
};

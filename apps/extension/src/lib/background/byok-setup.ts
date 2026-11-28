import type { StorageAreaLike } from '../platform';
import { createFetchProvider, type FetchLike } from '../providers/fetch-provider';
import { createVault, type VaultKeyStore } from '../vault';
import { createByok, handleVaultRequest } from './byok';
import type { BackgroundDeps } from './router';

export interface ByokSetupDeps {
  local: StorageAreaLike;
  session: StorageAreaLike;
  /**
   * Resolves once `chrome.storage.session` is confirmed TRUSTED_CONTEXTS.
   * Session writes wait for it; a rejection makes them fail (no key is written).
   */
  sessionTrusted: Promise<void>;
  keys: VaultKeyStore;
  fetch: FetchLike;
  apiBase: string;
  hasHostPermission: (originPattern: string) => Promise<boolean>;
  now: () => number;
  /** See `ByokDeps.keepAlive`: keeps the service worker awake during a slow LLM call. */
  keepAlive?: () => void;
}

/** Builds the vault, the provider network guard and the vault routes of the service worker. */
export function createByokBackground(deps: ByokSetupDeps) {
  const session: StorageAreaLike = {
    get: (keys) => deps.session.get(keys),
    set: async (items) => {
      await deps.sessionTrusted;
      await deps.session.set(items);
    },
    remove: (keys) => deps.session.remove(keys),
  };
  const vault = createVault({ local: deps.local, session, keys: deps.keys, now: deps.now });
  const fetchProvider = createFetchProvider({
    fetch: deps.fetch,
    apiBase: deps.apiBase,
    hasHostPermission: deps.hasHostPermission,
  });
  const byok = createByok({
    vault,
    fetchProvider,
    hasHostPermission: deps.hasHostPermission,
    ...(deps.keepAlive ? { keepAlive: deps.keepAlive } : {}),
  });
  const handleVault: NonNullable<BackgroundDeps['handleVault']> = (msg) =>
    handleVaultRequest(msg, vault, byok);
  return { vault, byok, handleVault };
}

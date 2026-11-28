import { useCallback, useEffect, useState } from 'react';
import type { VaultClient, VaultSubscribe } from '@/lib/messaging/vault-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';

/** Vault status from the service worker, refreshed whenever the vault changes. */
export function useVaultStatus(client: VaultClient, subscribe?: VaultSubscribe) {
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(() => {
    client.status().then(
      (s) => {
        setStatus(s);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, [client]);

  useEffect(() => {
    refresh();
    return subscribe?.(refresh);
  }, [refresh, subscribe]);

  return { status, setStatus, refresh, failed };
}

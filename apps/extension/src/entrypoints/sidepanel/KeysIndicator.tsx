import { UnlockForm } from '@/components/keys/UnlockForm';
import { useVaultStatus } from '@/components/keys/useVaultStatus';
import { KeyStatus, Notice } from '@/components/ui';
import { PROVIDER_IDS } from '@/lib/byok/provider-meta';
import { t } from '@/lib/i18n';
import type { VaultClient, VaultSubscribe } from '@/lib/messaging/vault-client';

/** Which BYOK providers are configured, plus a PIN field when the keys are locked. */
export function KeysIndicator({
  client,
  subscribe,
}: {
  client: VaultClient;
  subscribe?: VaultSubscribe;
}) {
  const { status, setStatus } = useVaultStatus(client, subscribe);
  if (!status) return null;

  return (
    <section aria-label={t('keys.label')} data-testid="keys-indicator" className="grid gap-2">
      <KeyStatus
        label={t('keys.label')}
        items={PROVIDER_IDS.map((provider) => ({
          id: provider,
          name: t(`byok.provider.${provider}`),
          configured: status.configured.some((c) => c.provider === provider),
        }))}
        configuredText={(name) => t('keys.configured', { name })}
        missingText={(name) => t('keys.missing', { name })}
      />
      {status.pinEnabled && status.locked ? (
        // Not a live region: it holds a form, and the lock is not news while the panel is open.
        <Notice tone="warn" icon="lock" title={t('keys.locked')} role={undefined}>
          <UnlockForm client={client} status={status} onStatus={setStatus} compact />
        </Notice>
      ) : null}
    </section>
  );
}

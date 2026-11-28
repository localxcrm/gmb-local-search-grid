import { UnlockForm } from '@/components/keys/UnlockForm';
import { Notice, Section } from '@/components/ui';
import { PROVIDER_IDS, type ProviderId } from '@/lib/byok/provider-meta';
import { t } from '@/lib/i18n';
import type { VaultClient } from '@/lib/messaging/vault-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';
import { ProviderCard } from './ProviderCard';

/**
 * "API keys" section of the options page: one card per provider. Talks to the
 * service worker only through `client`; the vault status comes from the page
 * (`useVaultStatus`), which shares it with the PIN block.
 */
export function ApiKeys({
  client,
  requestPermission,
  status,
  failed,
  onStatus,
}: {
  client: VaultClient;
  requestPermission: (provider: ProviderId) => Promise<boolean>;
  status: VaultStatus | null;
  /** The status could not be read. */
  failed: boolean;
  onStatus: (status: VaultStatus) => void;
}) {
  return (
    <Section size="lg" title={t('byok.title')} titleId="keys-title" description={t('byok.intro')}>
      {failed && !status ? <Notice tone="error">{t('byok.error.internal_error')}</Notice> : null}

      {status ? (
        <>
          {status.locked ? (
            <Notice tone="warn" role="note" title={t('byok.locked')}>
              <UnlockForm client={client} status={status} onStatus={onStatus} compact />
            </Notice>
          ) : null}

          <Notice tone="info" role="note" title={t('byok.provider.dataforseo')}>
            <p data-testid="dfs-whitelist">{t('byok.dfs.whitelist')}</p>
            <p data-testid="dfs-balance-tip">{t('byok.dfs.lowBalance')}</p>
          </Notice>

          <div className="grid gap-4 md:grid-cols-3">
            {PROVIDER_IDS.map((provider) => (
              <ProviderCard
                key={provider}
                provider={provider}
                configured={status.configured.find((c) => c.provider === provider)}
                locked={status.locked}
                client={client}
                requestPermission={requestPermission}
                onStatus={onStatus}
              />
            ))}
          </div>
        </>
      ) : null}
    </Section>
  );
}

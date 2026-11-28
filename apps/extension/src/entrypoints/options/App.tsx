import { useState } from 'react';
import { browser } from 'wxt/browser';
import { useVaultStatus } from '@/components/keys/useVaultStatus';
import { PageShell } from '@/components/ui';
import {
  browserVaultClient,
  requestProviderPermission,
  subscribeToVault,
} from '@/lib/byok/page-bindings';
import { EXTENSION_NAME } from '@/lib/constants';
import { t } from '@/lib/i18n';
import { ApiKeys } from './ApiKeys';
import { GeneralSettings } from './GeneralSettings';
import { ImageModelSetting } from './ImageModelSetting';
import { PinSettings } from './PinSettings';
import { ReportHeaderSettings } from './ReportHeaderSettings';
import { SupportSection } from './SupportSection';

/**
 * The options page: the API keys across the top, then two columns (preferences on
 * the left; PIN, report header and support on the right). One vault status feeds
 * both the keys and the PIN block.
 */
export function App() {
  const [vaultClient] = useState(browserVaultClient);
  const vault = useVaultStatus(vaultClient, subscribeToVault);
  return (
    <PageShell
      title={t('options.title')}
      subtitle={EXTENSION_NAME}
      footer={<p>{t('common.nonAffiliation')}</p>}
    >
      <ApiKeys
        client={vaultClient}
        requestPermission={requestProviderPermission}
        status={vault.status}
        failed={vault.failed}
        onStatus={vault.setStatus}
      />
      <div className="grid items-start gap-6 md:grid-cols-2">
        <GeneralSettings area={browser.storage.sync}>
          <ImageModelSetting area={browser.storage.sync} />
        </GeneralSettings>
        <div className="grid gap-6">
          {vault.status ? (
            <PinSettings client={vaultClient} status={vault.status} onStatus={vault.setStatus} />
          ) : null}
          <ReportHeaderSettings area={browser.storage.local} />
          <SupportSection version={browser.runtime.getManifest().version} />
        </div>
      </div>
    </PageShell>
  );
}

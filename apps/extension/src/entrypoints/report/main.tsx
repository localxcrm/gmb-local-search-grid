import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { browser } from 'wxt/browser';
import '@/assets/tailwind.css';
import '@/styles/print.css';
import { hasWebGl } from '@/components/map/map-model';
import { browserModuleClient } from '@/lib/module-bindings';
import { loadReportHeader } from '@/lib/report/header';
import { loadSettings } from '@/lib/settings';
import { LocaleRoot } from '@/components/LocaleRoot';
import { initLocale } from '@/lib/i18n/init';
import { ReportApp, type ReportAppProps } from './App';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

const client = browserModuleClient();

// MapLibre is fetched only when a grid is printed with the base map on.
const captureMap: ReportAppProps['captureMap'] = hasWebGl()
  ? async (points, center) =>
      (await import('@/components/report/capture-map')).captureBaseMap(points, center)
  : null;

/** Closes this tab (`window.close()` alone does not close a tab the extension opened). */
function closeTab(): void {
  browser.tabs.getCurrent().then(
    (tab) => {
      if (tab?.id !== undefined) void browser.tabs.remove(tab.id);
      else window.close();
    },
    () => window.close(),
  );
}

void initLocale().then(() => {
  createRoot(root).render(
    <StrictMode>
      <LocaleRoot>
        <ReportApp
          hash={window.location.hash}
          client={client}
          loadHeader={() => loadReportHeader(browser.storage.local)}
          loadBaseMap={async () => (await loadSettings(browser.storage.sync)).baseMap}
          captureMap={captureMap}
          print={() => window.print()}
          close={closeTab}
          language={navigator.language}
        />
      </LocaleRoot>
    </StrictMode>,
  );
});

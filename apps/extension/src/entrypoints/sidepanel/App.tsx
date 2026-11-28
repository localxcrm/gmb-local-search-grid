import type { PanelView } from '@gbp/shared';
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { useVaultStatus } from '@/components/keys/useVaultStatus';
import { BaseMapModeContext } from '@/components/map/base-map-context';
import { NonAffiliation } from '@/components/NonAffiliation';
import { PanelSupportLinks } from '@/components/support/SupportLinks';
import { AppShell, Button, EmptyState, GlassCard, Icon, Notice, Spinner } from '@/components/ui';
import { browserVaultClient, subscribeToVault } from '@/lib/byok/page-bindings';
import { EXTENSION_NAME } from '@/lib/constants';
import { t } from '@/lib/i18n';
import { detectPageKind, routeKey } from '@/lib/urls';
import {
  browserModuleClient,
  downloadText,
  loadDefaultKeyword,
  releaseSitePermission,
  requestSitePermission,
  subscribeGeogridJobs,
  subscribeLoadedData,
  subscribeTeleport,
} from '@/lib/module-bindings';
import type { KindPreset, ReplySeed } from './AiView';
import { AuditView } from './AuditView';
import { KeysIndicator } from './KeysIndicator';
import { NoProfileView, StaleTabNotice } from './NoProfileView';
import { TeleportView } from './TeleportView';
import { useActiveTab } from './useActiveTab';
import { useBaseMapMode } from './useBaseMapMode';
import { PANEL_VIEWS } from './views';

// Only the section the panel opens on (the audit of the tab) is part of the first script;
// each of the others is fetched when the user first opens it.
const AiView = lazy(() => import('./AiView').then((m) => ({ default: m.AiView })));
const GeogridView = lazy(() => import('./GeogridView').then((m) => ({ default: m.GeogridView })));
const HistoryView = lazy(() => import('./HistoryView').then((m) => ({ default: m.HistoryView })));
const LocalScanView = lazy(() =>
  import('./LocalScanView').then((m) => ({ default: m.LocalScanView })),
);
const PostsView = lazy(() => import('./PostsView').then((m) => ({ default: m.PostsView })));
const ReviewsView = lazy(() => import('./ReviewsView').then((m) => ({ default: m.ReviewsView })));
const WebsiteView = lazy(() => import('./WebsiteView').then((m) => ({ default: m.WebsiteView })));

/** Shown while the script of a section arrives. */
function ViewLoading() {
  return (
    <GlassCard
      className="flex items-center gap-2 text-ink-2"
      role="status"
      data-testid="view-loading"
    >
      <Spinner />
      {t('loadAll.status.running')}
    </GlassCard>
  );
}

/** Built on each render: the labels follow the UI language. */
const panelTabs = () =>
  PANEL_VIEWS.map((v) => ({
    id: v.id,
    label: t(v.label),
    ...(v.icon ? { icon: <Icon name={v.icon} /> } : {}),
  }));

function ComingSoon({ view }: { view: PanelView }) {
  const meta = PANEL_VIEWS.find((v) => v.id === view);
  return (
    <EmptyState
      icon={meta?.icon}
      title={`${meta ? t(meta.label) : view} · ${t('common.comingSoon')}`}
      description={t('common.comingSoonBody')}
    />
  );
}

export function App() {
  const { tabId, supported, url, snapshot, content, client, reload } = useActiveTab();
  const [vaultClient] = useState(browserVaultClient);
  const [moduleClient] = useState(browserModuleClient);
  const { status: vault } = useVaultStatus(vaultClient, subscribeToVault);
  const [defaultKeyword, setDefaultKeyword] = useState('');
  useEffect(() => {
    loadDefaultKeyword().then(setDefaultKeyword, () => undefined);
  }, []);
  const baseMapMode = useBaseMapMode();
  const openOptions = () => void browser.runtime.openOptionsPage();
  const [view, setView] = useState<PanelView>('audit');
  const [replySeed, setReplySeed] = useState<ReplySeed | null>(null);
  const [aiPreset, setAiPreset] = useState<KindPreset | null>(null);
  const lastViewRequest = useRef(0);
  const autoActivated = useRef(new Set<number>());

  // Follow the section requested by an in-page button.
  useEffect(() => {
    const requested = snapshot?.state.view;
    const at = snapshot?.state.viewRequestedAt ?? 0;
    if (requested && at > lastViewRequest.current) {
      lastViewRequest.current = at;
      setView(requested);
    }
  }, [snapshot]);

  // Opening the panel (toolbar icon) counts as the click in only-on-click mode.
  useEffect(() => {
    if (!snapshot || tabId === null || !supported || snapshot.tabId !== tabId) return;
    // Once per tab: the panel stays open while the user moves between tabs.
    if (autoActivated.current.has(tabId)) return;
    autoActivated.current.add(tabId);
    const { runtime } = snapshot;
    if (runtime.enabled && runtime.clickOnly && !runtime.activated) {
      void client.activate(tabId).then(reload, () => undefined);
    }
  }, [snapshot, tabId, supported, client, reload]);

  const runtime = snapshot?.runtime;
  const state = snapshot?.state;

  // Profile of the active Google tab, when there is one (Geogrid/Teleport prefill).
  const tabPlace =
    tabId !== null && supported && state?.enabled !== false ? (state?.place ?? null) : null;

  let body: React.ReactNode;
  if (view === 'history') {
    body = <HistoryView client={moduleClient} download={downloadText} />;
  } else if (view === 'geogrid') {
    body = (
      <GeogridView
        place={tabPlace}
        client={moduleClient}
        vault={vault}
        defaultKeyword={defaultKeyword}
        subscribeJobs={subscribeGeogridJobs}
        openOptions={openOptions}
      />
    );
  } else if (view === 'teleport') {
    body = (
      <TeleportView
        place={tabPlace}
        tabId={tabId}
        client={moduleClient}
        defaultKeyword={defaultKeyword}
        subscribe={subscribeTeleport}
      />
    );
  } else if (view === 'ai') {
    body = (
      <AiView
        place={tabPlace}
        client={moduleClient}
        vault={vault}
        openOptions={openOptions}
        download={downloadText}
        seed={replySeed}
        places={state?.places ?? []}
        preset={aiPreset}
      />
    );
  } else if (view === 'website') {
    body = (
      <WebsiteView
        place={tabPlace}
        client={moduleClient}
        vault={vault}
        download={downloadText}
        requestPermission={requestSitePermission}
        releasePermission={releaseSitePermission}
      />
    );
  } else if (tabId === null || !supported) {
    body = <Notice>{t('panel.unsupportedTab')}</Notice>;
  } else if (content && content.tabId === tabId && !content.alive && !content.loading) {
    // No content script answers and the service worker could not put one there.
    body = <StaleTabNotice onReload={() => void browser.tabs.reload(tabId)} />;
  } else if (snapshot && !snapshot.globalEnabled) {
    body = <Notice>{t('panel.disabledGlobally')}</Notice>;
  } else if (state && !state.enabled) {
    body = <Notice>{t('panel.disabledOnTab')}</Notice>;
  } else if (runtime?.clickOnly && !runtime.activated) {
    body = (
      <Notice
        actions={
          <Button
            variant="primary"
            onClick={() => void client.activate(tabId).then(reload, () => undefined)}
          >
            {t('panel.analyzeNow')}
          </Button>
        }
      >
        {t('panel.pendingClick')}
      </Notice>
    );
  } else if (view === 'reviews') {
    body = (
      <ReviewsView
        // What is on screen (a saved set being viewed, the loaded list) belongs to one tab.
        key={tabId}
        tabId={tabId}
        place={state?.place ?? null}
        client={moduleClient}
        vault={vault}
        openOptions={openOptions}
        download={downloadText}
        subscribeLoaded={subscribeLoadedData}
        onReply={(review) => {
          setReplySeed({
            ...(review.text ? { text: review.text } : {}),
            rating: review.rating,
            nonce: Date.now(),
          });
          setView('ai');
        }}
      />
    );
  } else if (view === 'posts') {
    body = (
      <PostsView
        key={tabId}
        tabId={tabId}
        place={state?.place ?? null}
        client={moduleClient}
        vault={vault}
        openOptions={openOptions}
        download={downloadText}
        subscribeLoaded={subscribeLoadedData}
      />
    );
  } else if (view === 'local-scan') {
    body = (
      <LocalScanView
        places={state?.places ?? []}
        url={state?.url}
        target={state?.place ?? null}
        client={moduleClient}
        vault={vault}
        openOptions={openOptions}
        download={downloadText}
      />
    );
  } else if (view !== 'audit') {
    body = <ComingSoon view={view} />;
  } else if (state?.place) {
    body = (
      <AuditView
        place={state.place}
        source={state.placeSource}
        onFindCategories={() => {
          setAiPreset({ kind: 'category_finder', nonce: Date.now() });
          setView('ai');
        }}
      />
    );
  } else {
    const pageUrl = url ?? state?.url ?? '';
    body = (
      <NoProfileView
        pageKind={detectPageKind(pageUrl)}
        pageKey={`${tabId}:${routeKey(pageUrl)}`}
        places={state?.places ?? []}
        onOpen={(place) => void client.openListed(tabId, place).catch(() => undefined)}
        onReadAgain={() => void client.requestPlace(tabId).then(reload, () => undefined)}
      />
    );
  }

  const canToggle = tabId !== null && supported && snapshot?.globalEnabled === true;

  return (
    <AppShell
      title={EXTENSION_NAME}
      tabs={panelTabs()}
      tabsLabel={t('ui.modules')}
      activeTab={view}
      onTabChange={setView}
      tabToggle={{
        label: t('panel.enabledOnTab'),
        checked: state?.enabled ?? true,
        disabled: !canToggle,
        onChange: (checked) => {
          if (tabId !== null)
            void client.setTabEnabled(tabId, checked).then(reload, () => undefined);
        },
      }}
      onOpenSettings={openOptions}
      settingsLabel={t('panel.settings')}
      toolbar={
        view === 'audit' && state?.place ? (
          <Button
            size="sm"
            iconStart={<Icon name="refresh" size={14} />}
            onClick={() =>
              tabId !== null && void client.requestPlace(tabId).then(reload, () => undefined)
            }
          >
            {t('panel.refresh')}
          </Button>
        ) : undefined
      }
      footer={
        <>
          <KeysIndicator client={vaultClient} subscribe={subscribeToVault} />
          <PanelSupportLinks version={browser.runtime.getManifest().version} />
          <NonAffiliation />
        </>
      }
    >
      <BaseMapModeContext.Provider value={baseMapMode}>
        <Suspense fallback={<ViewLoading />}>{body}</Suspense>
      </BaseMapModeContext.Provider>
    </AppShell>
  );
}

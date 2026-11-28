import { useState, type ReactNode } from 'react';
import {
  AppShell,
  EmptyState,
  Icon,
  KeyStatus,
  type IconName,
  type TabItem,
} from '@/components/ui';
import { EXTENSION_NAME } from '@/lib/constants';
import { NON_AFFILIATION, providers } from './data';

export type PanelTab =
  | 'audit'
  | 'geogrid'
  | 'teleport'
  | 'ai'
  | 'reviews'
  | 'posts'
  | 'local-scan'
  | 'website'
  | 'history';

const TABS: ReadonlyArray<{ id: PanelTab; label: string; icon: IconName }> = [
  { id: 'audit', label: 'Audit', icon: 'audit' },
  { id: 'geogrid', label: 'Geogrid', icon: 'geogrid' },
  { id: 'teleport', label: 'Teleport', icon: 'teleport' },
  { id: 'ai', label: 'AI', icon: 'ai' },
  { id: 'reviews', label: 'Reviews', icon: 'reviews' },
  { id: 'posts', label: 'Posts', icon: 'posts' },
  { id: 'local-scan', label: 'Local Scan', icon: 'localScan' },
  { id: 'website', label: 'Website', icon: 'website' },
  { id: 'history', label: 'History', icon: 'history' },
];

export const PANEL_TAB_ITEMS: ReadonlyArray<TabItem<PanelTab>> = TABS.map((tab) => ({
  id: tab.id,
  label: tab.label,
  icon: <Icon name={tab.icon} />,
}));

/** The side panel frame around a mock screen: the nine modules, switch, Settings, footer. */
export function PanelFrame({
  initial,
  screens,
  toolbars = {},
}: {
  initial: PanelTab;
  screens: Partial<Record<PanelTab, ReactNode>>;
  toolbars?: Partial<Record<PanelTab, ReactNode>>;
}) {
  const [tab, setTab] = useState<PanelTab>(initial);
  const [enabled, setEnabled] = useState(true);
  const label = TABS.find((item) => item.id === tab)?.label ?? tab;

  return (
    <AppShell
      title={EXTENSION_NAME}
      tabs={PANEL_TAB_ITEMS}
      activeTab={tab}
      onTabChange={setTab}
      tabToggle={{ label: 'On for this tab', checked: enabled, onChange: setEnabled }}
      onOpenSettings={() => undefined}
      toolbar={toolbars[tab]}
      footer={
        <>
          <KeyStatus
            label="API keys"
            items={providers.map((p) => ({
              id: p.id,
              name: p.name,
              configured: p.state === 'connected',
            }))}
          />
          <p>{NON_AFFILIATION}</p>
        </>
      }
    >
      {screens[tab] ?? (
        <EmptyState
          icon={TABS.find((item) => item.id === tab)?.icon}
          title={`${label} is not part of the gallery`}
          description="Audit, Geogrid and Reviews are mounted with mock data. The other modules follow the same blocks."
        />
      )}
    </AppShell>
  );
}

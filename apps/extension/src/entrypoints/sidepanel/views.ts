import type { PanelView } from '@gbp/shared';
import type { IconName } from '@/components/ui';
import type { MessageKey } from '@/lib/i18n';

/**
 * The tabs of the side panel, in order. Adding a module is one line here (plus its
 * view in `App.tsx`); the tab bar scrolls sideways when they do not fit.
 */
export const PANEL_VIEWS: ReadonlyArray<{
  id: PanelView;
  label: MessageKey;
  /** Icon of the tab, from the kit's set. A tab without one shows only its label. */
  icon?: IconName;
  ready: boolean;
}> = [
  { id: 'audit', label: 'panel.view.audit', icon: 'audit', ready: true },
  { id: 'geogrid', label: 'panel.view.geogrid', icon: 'geogrid', ready: true },
  { id: 'teleport', label: 'panel.view.teleport', icon: 'teleport', ready: true },
  { id: 'ai', label: 'panel.view.ai', icon: 'ai', ready: true },
  { id: 'reviews', label: 'panel.view.reviews', icon: 'reviews', ready: true },
  { id: 'posts', label: 'panel.view.posts', icon: 'posts', ready: true },
  { id: 'local-scan', label: 'panel.view.local-scan', icon: 'localScan', ready: true },
  { id: 'website', label: 'panel.view.website', icon: 'website', ready: true },
  { id: 'history', label: 'panel.view.history', icon: 'history', ready: true },
];

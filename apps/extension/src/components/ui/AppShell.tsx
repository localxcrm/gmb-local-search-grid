import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { IconButton } from './IconButton';
import { Icon } from './icons';
import { Logo } from './Logo';
import { Switch } from './Switch';
import { TabBar, tabId, tabPanelId, type TabItem } from './TabBar';
import { t } from '@/lib/i18n';

export interface AppShellToggle {
  /** "On for this tab". */
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

export interface AppShellProps<T extends string> extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'title'
> {
  /** Product name, next to the logo. It is the page's `h1`. */
  title: string;
  /** Replaces the default `<Logo />`. */
  logo?: ReactNode;
  /** The modules. */
  tabs: ReadonlyArray<TabItem<T>>;
  activeTab: T;
  onTabChange: (id: T) => void;
  /** Accessible name of the tab list. */
  tabsLabel?: string;
  /** The per-tab on/off switch in the header. */
  tabToggle?: AppShellToggle;
  /** Shows the Settings button when given. */
  onOpenSettings?: () => void;
  settingsLabel?: string;
  /** Actions of the current view, right-aligned above its content ("Refresh"). */
  toolbar?: ReactNode;
  /** Under the content: key status, the non-affiliation note. */
  footer?: ReactNode;
  /** Prefix of the tab and panel ids. */
  idPrefix?: string;
  /** Content of the active tab. */
  children: ReactNode;
}

/**
 * The frame of the side panel: a floating glass header (logo, name, per-tab switch,
 * Settings, the module tabs), the active tab's panel and a footer. The header is the
 * only blurred layer; everything in `children` scrolls under it.
 */
export function AppShell<T extends string>({
  title,
  logo,
  tabs,
  activeTab,
  onTabChange,
  tabsLabel = t('ui.modules'),
  tabToggle,
  onOpenSettings,
  settingsLabel = t('panel.settings'),
  toolbar,
  footer,
  idPrefix = 'app',
  className,
  children,
  ...rest
}: AppShellProps<T>) {
  return (
    <div className={cx('ui-app', className)} {...rest}>
      <header className="ui-app__bar ui-glass">
        <div className="ui-app__brand">
          {logo ?? <Logo size={24} />}
          <h1 className="ui-app__title" title={title}>
            {title}
          </h1>
          {tabToggle ? (
            <Switch
              className="ui-app__status"
              labelClassName="ui-app__status-label"
              labelFirst
              label={tabToggle.label}
              checked={tabToggle.checked}
              disabled={tabToggle.disabled}
              onChange={(event) => tabToggle.onChange(event.target.checked)}
            />
          ) : null}
          {onOpenSettings ? (
            <IconButton label={settingsLabel} size="sm" onClick={onOpenSettings}>
              <Icon name="settings" />
            </IconButton>
          ) : null}
        </div>
        <TabBar
          label={tabsLabel}
          items={tabs}
          value={activeTab}
          onChange={onTabChange}
          idPrefix={idPrefix}
        />
      </header>
      <main className="ui-app__main">
        {toolbar ? <div className="ui-app__toolbar">{toolbar}</div> : null}
        <div
          role="tabpanel"
          id={tabPanelId(idPrefix, activeTab)}
          aria-labelledby={tabId(idPrefix, activeTab)}
          className="ui-app__panel"
        >
          {children}
        </div>
      </main>
      {footer ? <footer className="ui-app__footer">{footer}</footer> : null}
    </div>
  );
}

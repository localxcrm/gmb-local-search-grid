// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/kit';
import { click } from '@/test/react';
import { AppShell } from './AppShell';
import type { TabItem } from './TabBar';

type Id = 'audit' | 'geogrid';
const TABS: ReadonlyArray<TabItem<Id>> = [
  { id: 'audit', label: 'Audit' },
  { id: 'geogrid', label: 'Geogrid' },
];

describe('AppShell', () => {
  it('names the page, the tab list and the panel of the active tab', () => {
    const view = render(
      <AppShell title="Rank Grid" tabs={TABS} activeTab="geogrid" onTabChange={() => undefined}>
        content
      </AppShell>,
    );
    expect(view.$('h1')?.textContent).toBe('Rank Grid');
    expect(view.$('[role="tablist"]')?.getAttribute('aria-label')).toBe('Modules');
    const panel = view.$('[role="tabpanel"]');
    const tab = view.$('[role="tab"][aria-selected="true"]');
    expect(tab?.textContent).toBe('Geogrid');
    expect(panel?.id).toBe(tab?.getAttribute('aria-controls'));
    expect(panel?.getAttribute('aria-labelledby')).toBe(tab?.id);
    expect(panel?.textContent).toBe('content');
    expect(view.$('main')?.contains(panel)).toBe(true);
  });

  it('blurs one layer only: the header', () => {
    const view = render(
      <AppShell title="Rank Grid" tabs={TABS} activeTab="audit" onTabChange={() => undefined}>
        content
      </AppShell>,
    );
    const glass = view.container.querySelectorAll('.ui-glass');
    expect(glass.length).toBe(1);
    expect(glass[0]?.tagName).toBe('HEADER');
  });

  it('reports tab changes', async () => {
    const onTabChange = vi.fn();
    const view = render(
      <AppShell title="Rank Grid" tabs={TABS} activeTab="audit" onTabChange={onTabChange}>
        content
      </AppShell>,
    );
    await click(view.$('[data-tab="geogrid"]'));
    expect(onTabChange).toHaveBeenCalledWith('geogrid');
  });

  it('has a named per-tab switch and a named Settings button only when asked', async () => {
    const onChange = vi.fn();
    const onOpenSettings = vi.fn();
    const bare = render(
      <AppShell title="Rank Grid" tabs={TABS} activeTab="audit" onTabChange={() => undefined}>
        content
      </AppShell>,
    );
    expect(bare.$('[role="switch"]')).toBeNull();
    expect(bare.$('.ui-icon-btn')).toBeNull();

    const view = render(
      <AppShell
        title="Rank Grid"
        tabs={TABS}
        activeTab="audit"
        onTabChange={() => undefined}
        tabToggle={{ label: 'On for this tab', checked: true, onChange }}
        onOpenSettings={onOpenSettings}
      >
        content
      </AppShell>,
    );
    const toggle = view.$<HTMLInputElement>('[role="switch"]');
    expect(toggle?.checked).toBe(true);
    expect(toggle?.closest('label')?.textContent).toBe('On for this tab');
    await click(toggle);
    expect(onChange).toHaveBeenCalledWith(false);

    const settings = view.$('button[aria-label="Settings"]');
    await click(settings);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('renders the toolbar above the panel and the footer under it', () => {
    const view = render(
      <AppShell
        title="Rank Grid"
        tabs={TABS}
        activeTab="audit"
        onTabChange={() => undefined}
        toolbar={<button type="button">Refresh</button>}
        footer={<p>Not affiliated</p>}
        idPrefix="panel"
        data-testid="shell"
      >
        content
      </AppShell>,
    );
    expect(view.$('.ui-app__toolbar')?.textContent).toBe('Refresh');
    expect(view.$('footer')?.textContent).toBe('Not affiliated');
    expect(view.$('[role="tabpanel"]')?.id).toBe('panel-panel-audit');
    expect(view.$('.ui-app')?.getAttribute('data-testid')).toBe('shell');
  });
});

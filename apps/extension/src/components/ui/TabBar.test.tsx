// @vitest-environment happy-dom
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { press, render } from '@/test/kit';
import { click } from '@/test/react';
import { TabBar, tabId, tabPanelId, type TabItem } from './TabBar';

type Id = 'audit' | 'geogrid' | 'teleport' | 'reviews';
const ITEMS: ReadonlyArray<TabItem<Id>> = [
  { id: 'audit', label: 'Audit', icon: <svg data-testid="icon" /> },
  { id: 'geogrid', label: 'Geogrid' },
  { id: 'teleport', label: 'Teleport', disabled: true },
  { id: 'reviews', label: 'Reviews' },
];

function Harness({ initial = 'audit', onChange }: { initial?: Id; onChange?: (id: Id) => void }) {
  const [value, setValue] = useState<Id>(initial);
  return (
    <TabBar
      label="Modules"
      idPrefix="t"
      items={ITEMS}
      value={value}
      onChange={(id) => {
        setValue(id);
        onChange?.(id);
      }}
    />
  );
}

const selected = (view: ReturnType<typeof render>) =>
  view.$('[role="tab"][aria-selected="true"]')?.getAttribute('data-tab');

describe('TabBar', () => {
  it('builds the ids the panel needs', () => {
    expect(tabId('t', 'audit')).toBe('t-tab-audit');
    expect(tabPanelId('t', 'audit')).toBe('t-panel-audit');
  });

  it('is a named tab list whose tabs point at their panels', () => {
    const view = render(<Harness />);
    const list = view.$('[role="tablist"]');
    expect(list?.getAttribute('aria-label')).toBe('Modules');
    expect(list?.getAttribute('aria-orientation')).toBe('horizontal');
    const tabs = [...view.container.querySelectorAll('[role="tab"]')];
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Audit', 'Geogrid', 'Teleport', 'Reviews']);
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
      'false',
      'false',
    ]);
    expect(tabs[0]?.id).toBe('t-tab-audit');
    expect(tabs[0]?.getAttribute('aria-controls')).toBe('t-panel-audit');
    expect(tabs.every((tab) => tab.getAttribute('type') === 'button')).toBe(true);
    expect((tabs[2] as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps one tab in the Tab order: the selected one', () => {
    const view = render(<Harness initial="geogrid" />);
    const stops = [...view.container.querySelectorAll('[role="tab"]')].map((tab) =>
      tab.getAttribute('tabindex'),
    );
    expect(stops).toEqual(['-1', '0', '-1', '-1']);
  });

  it('hides the icon from screen readers, so the name is the label alone', () => {
    const view = render(<Harness />);
    const icon = view.$('[data-testid="icon"]');
    expect(icon?.closest('[aria-hidden="true"]')?.className).toBe('ui-tab__icon');
  });

  it('selects on click', async () => {
    const onChange = vi.fn();
    const view = render(<Harness onChange={onChange} />);
    await click(view.$('[data-tab="reviews"]'));
    expect(onChange).toHaveBeenCalledWith('reviews');
    expect(selected(view)).toBe('reviews');
  });

  it('moves with the arrows, skips disabled tabs, wraps and moves the focus', async () => {
    const view = render(<Harness />);
    const list = view.$('[role="tablist"]');
    await press(list, 'ArrowRight');
    expect(selected(view)).toBe('geogrid');
    expect(document.activeElement?.id).toBe('t-tab-geogrid');
    await press(list, 'ArrowRight');
    expect(selected(view)).toBe('reviews');
    await press(list, 'ArrowRight');
    expect(selected(view)).toBe('audit');
    await press(list, 'ArrowLeft');
    expect(selected(view)).toBe('reviews');
    expect(document.activeElement?.id).toBe('t-tab-reviews');
  });

  it('jumps with Home and End and ignores other keys', async () => {
    const onChange = vi.fn();
    const view = render(<Harness initial="geogrid" onChange={onChange} />);
    const list = view.$('[role="tablist"]');
    await press(list, 'End');
    expect(selected(view)).toBe('reviews');
    await press(list, 'Home');
    expect(selected(view)).toBe('audit');
    onChange.mockClear();
    await press(list, 'a');
    await press(list, 'ArrowDown');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('exposes the layout variant and passes attributes through', () => {
    const view = render(
      <TabBar
        label="Views"
        idPrefix="v"
        variant="fill"
        items={ITEMS}
        value="audit"
        onChange={() => undefined}
        data-testid="tabs"
      />,
    );
    const root = view.$('.ui-tabs');
    expect(root?.getAttribute('data-variant')).toBe('fill');
    expect(root?.getAttribute('data-testid')).toBe('tabs');
  });
});

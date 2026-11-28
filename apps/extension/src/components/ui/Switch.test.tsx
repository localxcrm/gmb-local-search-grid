// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/kit';
import { click } from '@/test/react';
import { Switch } from './Switch';

describe('Switch', () => {
  it('is a checkbox with the switch role, named by its label', () => {
    const view = render(<Switch label="On for this tab" defaultChecked />);
    const input = view.$<HTMLInputElement>('input');
    expect(input?.type).toBe('checkbox');
    expect(input?.getAttribute('role')).toBe('switch');
    expect(input?.checked).toBe(true);
    expect(input?.closest('label')?.textContent).toBe('On for this tab');
    expect(view.$('label')?.getAttribute('data-layout')).toBe('inline');
  });

  it('reports the new state', async () => {
    const onChange = vi.fn();
    const view = render(
      <Switch label="Only on click" onChange={(event) => onChange(event.target.checked)} />,
    );
    await click(view.$('input'));
    expect(onChange).toHaveBeenLastCalledWith(true);
    await click(view.$('input'));
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it('puts the text after the switch inline, and before it in a row or with labelFirst', () => {
    const order = (view: ReturnType<typeof render>) =>
      [...(view.$('label')?.children ?? [])].map((child) => child.tagName);
    expect(order(render(<Switch label="a" />))).toEqual(['INPUT', 'SPAN']);
    expect(order(render(<Switch label="a" layout="row" />))).toEqual(['SPAN', 'INPUT']);
    expect(order(render(<Switch label="a" labelFirst />))).toEqual(['SPAN', 'INPUT']);
  });

  it('shows the hint, marks the disabled state and accepts label classes', () => {
    const view = render(
      <Switch
        label="Disabled"
        hint="Nothing is read until you ask."
        layout="row"
        disabled
        className="ui-app__status"
        labelClassName="ui-app__status-label"
      />,
    );
    expect(view.$('.ui-switch__hint')?.textContent).toBe('Nothing is read until you ask.');
    expect(view.$('label')?.getAttribute('data-disabled')).toBe('');
    expect(view.$('label')?.className).toBe('ui-switch ui-app__status');
    expect(view.$('.ui-switch__text')?.className).toBe('ui-switch__text ui-app__status-label');
    expect(view.$<HTMLInputElement>('input')?.disabled).toBe(true);
  });
});

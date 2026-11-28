// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/kit';
import { typeInto } from '@/test/react';
import { Input } from './Input';

describe('Input', () => {
  it('is a medium text input on its own, named by the caller', () => {
    const view = render(<Input aria-label="Filter" placeholder="Filter" />);
    const input = view.$<HTMLInputElement>('input');
    expect(input?.type).toBe('text');
    expect(input?.getAttribute('aria-label')).toBe('Filter');
    expect(input?.getAttribute('data-size')).toBe('md');
    expect(input?.hasAttribute('data-mono')).toBe(false);
    expect(view.$('.ui-input-group')).toBeNull();
  });

  it('reports what is typed', async () => {
    const onChange = vi.fn();
    const view = render(
      <Input aria-label="Keyword" onChange={(event) => onChange(event.target.value)} />,
    );
    await typeInto(view.$<HTMLInputElement>('input'), 'dentist near me');
    expect(onChange).toHaveBeenCalledWith('dentist near me');
  });

  it('takes the size, the monospace flag, the type and its own id', () => {
    const view = render(
      <Input id="login" type="email" size="sm" mono className="w-full" aria-label="API login" />,
    );
    const input = view.$<HTMLInputElement>('input');
    expect(input?.id).toBe('login');
    expect(input?.type).toBe('email');
    expect(input?.getAttribute('data-size')).toBe('sm');
    expect(input?.getAttribute('data-mono')).toBe('');
    expect(input?.className).toBe('ui-input w-full');
  });

  it('keeps the adornments out of the name: icon and unit are hidden', () => {
    const view = render(
      <Input aria-label="Radius" start={<svg data-testid="pin" />} end="mi" defaultValue="3" />,
    );
    const group = view.$('.ui-input-group');
    expect(group?.getAttribute('data-start')).toBe('');
    expect(group?.getAttribute('data-end')).toBe('');
    expect(view.$('.ui-input-group__start')?.getAttribute('aria-hidden')).toBe('true');
    const unit = view.$('.ui-input-group__end');
    expect(unit?.getAttribute('aria-hidden')).toBe('true');
    expect(unit?.textContent).toBe('mi');
    expect(group?.querySelector('input')?.value).toBe('3');
  });

  it('accepts aria-invalid as a boolean or as a string', () => {
    const view = render(
      <>
        <Input aria-label="a" aria-invalid="true" />
        <Input aria-label="b" aria-invalid />
        <Input aria-label="c" aria-invalid="false" />
      </>,
    );
    const states = [...view.container.querySelectorAll('input')].map((input) =>
      input.getAttribute('aria-invalid'),
    );
    expect(states).toEqual(['true', 'true', 'false']);
  });
});

// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { choose, render } from '@/test/kit';
import { Select } from './Select';

describe('Select', () => {
  it('is a native select with its options and a decorative chevron', () => {
    const view = render(
      <Select aria-label="Sort by" defaultValue="newest">
        <option value="newest">Newest</option>
        <option value="lowest">Lowest rating</option>
      </Select>,
    );
    const select = view.$<HTMLSelectElement>('select');
    expect(select?.getAttribute('aria-label')).toBe('Sort by');
    expect(select?.value).toBe('newest');
    expect(select?.options.length).toBe(2);
    expect(select?.getAttribute('data-size')).toBe('md');
    const chevron = view.$('.ui-select-wrap__chevron');
    expect(chevron?.getAttribute('aria-hidden')).toBe('true');
    expect(select?.contains(chevron)).toBe(false);
  });

  it('reports the choice', async () => {
    const onChange = vi.fn();
    const view = render(
      <Select aria-label="Radius" defaultValue="3" onChange={(e) => onChange(e.target.value)}>
        <option value="3">3 mi</option>
        <option value="5">5 mi</option>
      </Select>,
    );
    await choose(view.$<HTMLSelectElement>('select'), '5');
    expect(onChange).toHaveBeenCalledWith('5');
  });

  it('takes the size, its own id, classes and the disabled state', () => {
    const view = render(
      <Select id="sort" size="sm" className="w-full" aria-label="Sort by" disabled>
        <option>Newest</option>
      </Select>,
    );
    const select = view.$<HTMLSelectElement>('select');
    expect(select?.id).toBe('sort');
    expect(select?.getAttribute('data-size')).toBe('sm');
    expect(select?.className).toBe('ui-select w-full');
    expect(select?.disabled).toBe(true);
  });
});

// @vitest-environment happy-dom
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/kit';
import { click } from '@/test/react';
import { Checkbox } from './Checkbox';

function Mixed() {
  const [mixed, setMixed] = useState(true);
  return (
    <>
      <Checkbox label="Some selected" indeterminate={mixed} />
      <button type="button" onClick={() => setMixed(false)}>
        clear
      </button>
    </>
  );
}

describe('Checkbox', () => {
  it('is named by the label that wraps it, hint included', () => {
    const view = render(<Checkbox label="Include competitors" hint="Up to 20 businesses." />);
    const input = view.$<HTMLInputElement>('input');
    expect(input?.type).toBe('checkbox');
    const label = input?.closest('label');
    expect(label?.textContent).toBe('Include competitorsUp to 20 businesses.');
    expect(view.$('.ui-check__hint')?.textContent).toBe('Up to 20 businesses.');
    expect(label?.hasAttribute('data-disabled')).toBe(false);
  });

  it('toggles and reports it', async () => {
    const onChange = vi.fn();
    const view = render(
      <Checkbox label="Include the map" onChange={(event) => onChange(event.target.checked)} />,
    );
    const input = view.$<HTMLInputElement>('input');
    await click(input);
    expect(onChange).toHaveBeenLastCalledWith(true);
    expect(input?.checked).toBe(true);
    await click(input);
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it('sets the mixed state on the node and clears it', async () => {
    const view = render(<Mixed />);
    const input = view.$<HTMLInputElement>('input');
    expect(input?.indeterminate).toBe(true);
    await click(view.$('button'));
    expect(input?.indeterminate).toBe(false);
  });

  it('marks the row when disabled and passes attributes to the input', () => {
    const view = render(
      <Checkbox label="Disabled" disabled defaultChecked name="map" className="mt-1" />,
    );
    const input = view.$<HTMLInputElement>('input');
    expect(input?.disabled).toBe(true);
    expect(input?.checked).toBe(true);
    expect(input?.name).toBe('map');
    expect(view.$('label')?.getAttribute('data-disabled')).toBe('');
    expect(view.$('label')?.className).toBe('ui-check mt-1');
  });
});

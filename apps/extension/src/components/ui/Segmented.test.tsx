// @vitest-environment happy-dom
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/kit';
import { click } from '@/test/react';
import { Segmented, type SegmentedOption } from './Segmented';

type Size = '5' | '7' | '9';
const OPTIONS: ReadonlyArray<SegmentedOption<Size>> = [
  { value: '5', label: '5×5' },
  { value: '7', label: '7×7' },
  { value: '9', label: '9×9', disabled: true },
];

function Harness({ onChange }: { onChange?: (value: Size) => void }) {
  const [value, setValue] = useState<Size>('7');
  return (
    <Segmented
      label="Grid size"
      options={OPTIONS}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
    />
  );
}

describe('Segmented', () => {
  it('is a named group of real radios that share one name', () => {
    const view = render(<Harness />);
    const group = view.$('fieldset');
    expect(group?.getAttribute('aria-label')).toBe('Grid size');
    const radios = [...view.container.querySelectorAll<HTMLInputElement>('input')];
    expect(radios.map((radio) => radio.type)).toEqual(['radio', 'radio', 'radio']);
    expect(new Set(radios.map((radio) => radio.name)).size).toBe(1);
    expect(radios[0]?.name).toBeTruthy();
    expect(radios.map((radio) => radio.closest('label')?.textContent)).toEqual([
      '5×5',
      '7×7',
      '9×9',
    ]);
    expect(radios.map((radio) => radio.checked)).toEqual([false, true, false]);
    expect(radios[2]?.disabled).toBe(true);
  });

  it('reports the choice and moves the checked radio', async () => {
    const onChange = vi.fn();
    const view = render(<Harness onChange={onChange} />);
    await click(view.$('input[value="5"]'));
    expect(onChange).toHaveBeenCalledWith('5');
    expect(view.$<HTMLInputElement>('input[value="5"]')?.checked).toBe(true);
    expect(view.$<HTMLInputElement>('input[value="7"]')?.checked).toBe(false);
  });

  it('keeps two groups apart, and takes a name and attributes', () => {
    const view = render(
      <>
        <Harness />
        <Segmented
          label="Mode"
          name="mode"
          className="w-full"
          data-testid="mode"
          value="live"
          onChange={() => undefined}
          options={[
            { value: 'live', label: 'Live' },
            { value: 'economy', label: 'Economy' },
          ]}
        />
      </>,
    );
    const [first, second] = [...view.container.querySelectorAll('fieldset')];
    const firstName = first?.querySelector('input')?.name;
    expect(second?.querySelector('input')?.name).toBe('mode');
    expect(firstName).not.toBe('mode');
    expect(second?.className).toBe('ui-seg w-full');
    expect(second?.getAttribute('data-testid')).toBe('mode');
    expect(second?.hasAttribute('aria-describedby')).toBe(false);
  });
});

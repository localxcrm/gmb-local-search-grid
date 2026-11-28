// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/kit';
import { click } from '@/test/react';
import { Radio, RadioGroup } from './Radio';

describe('Radio and RadioGroup', () => {
  it('names the group with a legend and each radio with its label', () => {
    const view = render(
      <RadioGroup legend="Tone">
        <Radio name="tone" value="friendly" label="Friendly" defaultChecked />
        <Radio name="tone" value="formal" label="Formal" />
        <Radio
          name="tone"
          value="apologetic"
          label="Apologetic"
          hint="Suggested for 1 and 2 stars."
        />
      </RadioGroup>,
    );
    const group = view.$('fieldset');
    expect(group?.querySelector('legend')?.textContent).toBe('Tone');
    expect(group?.firstElementChild?.tagName).toBe('LEGEND');
    const radios = [...view.container.querySelectorAll<HTMLInputElement>('input')];
    expect(radios.map((radio) => radio.type)).toEqual(['radio', 'radio', 'radio']);
    expect(radios.map((radio) => radio.closest('label')?.textContent)).toEqual([
      'Friendly',
      'Formal',
      'ApologeticSuggested for 1 and 2 stars.',
    ]);
    expect(radios.map((radio) => radio.checked)).toEqual([true, false, false]);
  });

  it('reports the choice', async () => {
    const onChange = vi.fn();
    const view = render(
      <RadioGroup legend="Tone">
        <Radio name="tone" value="friendly" label="Friendly" defaultChecked />
        <Radio
          name="tone"
          value="formal"
          label="Formal"
          onChange={(event) => onChange(event.target.value)}
        />
      </RadioGroup>,
    );
    const formal = view.$<HTMLInputElement>('input[value="formal"]');
    await click(formal);
    expect(onChange).toHaveBeenCalledWith('formal');
    expect(formal?.checked).toBe(true);
    expect(view.$<HTMLInputElement>('input[value="friendly"]')?.checked).toBe(false);
  });

  it('marks a disabled radio and passes attributes through', () => {
    const view = render(
      <RadioGroup legend="Mode" className="mt-2" disabled={false} data-testid="mode">
        <Radio name="mode" value="live" label="Live" disabled className="w-full" />
      </RadioGroup>,
    );
    expect(view.$('fieldset')?.className).toBe('ui-radio-group mt-2');
    expect(view.$('fieldset')?.getAttribute('data-testid')).toBe('mode');
    expect(view.$('label')?.getAttribute('data-disabled')).toBe('');
    expect(view.$('label')?.className).toBe('ui-check w-full');
    expect(view.$<HTMLInputElement>('input')?.disabled).toBe(true);
  });
});

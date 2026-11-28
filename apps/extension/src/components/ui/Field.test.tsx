// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { referencedText, render } from '@/test/kit';
import { Field } from './Field';
import { Input } from './Input';
import { Segmented } from './Segmented';
import { Select } from './Select';
import { Textarea } from './Textarea';

describe('Field', () => {
  it('labels its control with for/id', () => {
    const view = render(
      <Field label="Keyword">
        <Input />
      </Field>,
    );
    const label = view.$<HTMLLabelElement>('label');
    const input = view.$<HTMLInputElement>('input');
    expect(label?.textContent).toBe('Keyword');
    expect(input?.id).toBeTruthy();
    expect(label?.htmlFor).toBe(input?.id);
    expect(input?.hasAttribute('aria-describedby')).toBe(false);
    expect(input?.hasAttribute('aria-invalid')).toBe(false);
  });

  it('describes the control with the hint', () => {
    const view = render(
      <Field label="Keyword" hint="What people type in the search.">
        <Input />
      </Field>,
    );
    expect(referencedText(view.$('input'), 'aria-describedby')).toBe(
      'What people type in the search.',
    );
  });

  it('announces an error, marks the control invalid and reads the error before the hint', () => {
    const view = render(
      <Field label="API key" error="The provider refused this key (401)." hint="Stored encrypted.">
        <Input />
      </Field>,
    );
    const input = view.$('input');
    const error = view.$('.ui-field__error');
    expect(error?.getAttribute('role')).toBe('alert');
    expect(error?.textContent).toBe('The provider refused this key (401).');
    expect(error?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(input?.getAttribute('aria-invalid')).toBe('true');
    expect(referencedText(input, 'aria-describedby')).toBe(
      'The provider refused this key (401). | Stored encrypted.',
    );
  });

  it('marks a required control, with a star that is not read', () => {
    const view = render(
      <Field label="Keyword" required>
        <Input />
      </Field>,
    );
    expect(view.$<HTMLInputElement>('input')?.required).toBe(true);
    expect(view.$('.ui-field__required')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('uses the id given in htmlFor', () => {
    const view = render(
      <Field label="Keyword" htmlFor="keyword" className="col-span-2" data-testid="field">
        <Input />
      </Field>,
    );
    expect(view.$('input')?.id).toBe('keyword');
    expect(view.$<HTMLLabelElement>('label')?.htmlFor).toBe('keyword');
    expect(view.$('.ui-field')?.className).toBe('ui-field col-span-2');
    expect(view.$('.ui-field')?.getAttribute('data-testid')).toBe('field');
  });

  it('keeps what the control sets itself and adds its description to the field’s', () => {
    const view = render(
      <>
        <p id="own-help">Own help</p>
        <Field label="Keyword" hint="Field hint" error="Field error">
          <Input aria-describedby="own-help" aria-invalid={false} required={false} />
        </Field>
      </>,
    );
    const input = view.$<HTMLInputElement>('input');
    expect(referencedText(input, 'aria-describedby')).toBe('Own help | Field error | Field hint');
    expect(input?.getAttribute('aria-invalid')).toBe('false');
    expect(input?.required).toBe(false);
  });

  it('wires a select and a textarea the same way', () => {
    const view = render(
      <>
        <Field label="Radius" hint="In miles">
          <Select>
            <option value="3">3 mi</option>
          </Select>
        </Field>
        <Field label="Notes" error="Too long">
          <Textarea />
        </Field>
      </>,
    );
    const [radius, notes] = [...view.container.querySelectorAll('label')];
    const select = view.$('select');
    const textarea = view.$('textarea');
    expect(radius?.htmlFor).toBe(select?.id);
    expect(referencedText(select, 'aria-describedby')).toBe('In miles');
    expect(notes?.htmlFor).toBe(textarea?.id);
    expect(textarea?.getAttribute('aria-invalid')).toBe('true');
    expect(referencedText(textarea, 'aria-describedby')).toBe('Too long');
  });

  it('in group mode shows the label as text only: the group names itself', () => {
    const view = render(
      <Field label="Grid size" group hint="More points cost more.">
        <Segmented
          label="Grid size"
          value="7"
          onChange={() => undefined}
          options={[
            { value: '5', label: '5×5' },
            { value: '7', label: '7×7' },
          ]}
        />
      </Field>,
    );
    expect(view.$('label.ui-field__label')).toBeNull();
    const text = view.$('span.ui-field__label');
    expect(text?.textContent).toBe('Grid size');
    expect(text?.getAttribute('aria-hidden')).toBe('true');
    const group = view.$('fieldset');
    expect(group?.getAttribute('aria-label')).toBe('Grid size');
    expect(group?.hasAttribute('id')).toBe(false);
    expect(referencedText(group, 'aria-describedby')).toBe('More points cost more.');
  });
});

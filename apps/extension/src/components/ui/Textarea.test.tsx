// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { Textarea } from './Textarea';

describe('Textarea', () => {
  it('is a four-row textarea by default, named by the caller', () => {
    const view = render(<Textarea aria-label="Notes for the AI" placeholder="Tone, offers" />);
    const area = view.$<HTMLTextAreaElement>('textarea');
    expect(area?.getAttribute('aria-label')).toBe('Notes for the AI');
    expect(area?.getAttribute('rows')).toBe('4');
    expect(area?.className).toBe('ui-textarea');
    expect(area?.hasAttribute('aria-invalid')).toBe(false);
  });

  it('takes rows, id, classes, the invalid state and a description', () => {
    const view = render(
      <>
        <p id="notes-help">Sent to the model</p>
        <Textarea
          id="notes"
          rows={8}
          className="font-mono"
          aria-label="Notes"
          aria-invalid="true"
          aria-describedby="notes-help"
          required
          defaultValue="Friendly"
        />
      </>,
    );
    const area = view.$<HTMLTextAreaElement>('textarea');
    expect(area?.id).toBe('notes');
    expect(area?.getAttribute('rows')).toBe('8');
    expect(area?.className).toBe('ui-textarea font-mono');
    expect(area?.getAttribute('aria-invalid')).toBe('true');
    expect(area?.getAttribute('aria-describedby')).toBe('notes-help');
    expect(area?.required).toBe(true);
    expect(area?.value).toBe('Friendly');
  });
});

// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/kit';
import { click } from '@/test/react';
import { CopyButton, CopyField, CopyFieldList, copyText } from './CopyField';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('copyText', () => {
  it('writes to the clipboard', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await copyText('ChIJexample');
    expect(writeText).toHaveBeenCalledWith('ChIJexample');
  });

  it('falls back to a selection when the clipboard refuses, and cleans up', async () => {
    vi.stubGlobal('navigator', {
      clipboard: { writeText: () => Promise.reject(new Error('denied')) },
    });
    let copied = '';
    const exec = vi.fn(() => {
      copied = document.querySelector('textarea')?.value ?? '';
      return true;
    });
    Object.defineProperty(document, 'execCommand', { value: exec, configurable: true });
    try {
      await copyText('41.88260, -87.62330');
    } finally {
      delete (document as { execCommand?: unknown }).execCommand;
    }
    expect(exec).toHaveBeenCalledWith('copy');
    expect(copied).toBe('41.88260, -87.62330');
    expect(document.querySelector('textarea')).toBeNull();
  });
});

describe('CopyButton', () => {
  it('is named after what it copies and passes the value on', async () => {
    const onCopy = vi.fn();
    const view = render(<CopyButton value="7284519930461827355" label="CID" onCopy={onCopy} />);
    const button = view.$('button');
    expect(button?.getAttribute('aria-label')).toBe('Copy CID');
    expect(view.$('[role="status"]')?.textContent).toBe('');
    await click(button);
    expect(onCopy).toHaveBeenCalledWith('7284519930461827355');
  });

  it('confirms to the eye and to screen readers, then goes back', async () => {
    const view = render(
      <CopyButton value="abc" label="Place ID" onCopy={() => undefined} feedbackMs={150} />,
    );
    const button = view.$('button');
    expect(view.$('svg')?.getAttribute('data-icon')).toBe('copy');
    await click(button);
    expect(button?.getAttribute('data-state')).toBe('done');
    expect(view.$('svg')?.getAttribute('data-icon')).toBe('check');
    expect(view.$('[role="status"]')?.textContent).toBe('Copied: Place ID');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    expect(button?.hasAttribute('data-state')).toBe(false);
    expect(view.$('[role="status"]')?.textContent).toBe('');
  });

  it('does not confirm a copy that failed', async () => {
    const view = render(
      <CopyButton value="abc" label="Place ID" onCopy={() => Promise.reject(new Error('no'))} />,
    );
    await click(view.$('button'));
    expect(view.$('[role="status"]')?.textContent).toBe('');
    expect(view.$('button')?.hasAttribute('data-state')).toBe(false);
  });

  it('takes its texts from props', async () => {
    const view = render(
      <CopyButton
        value="abc"
        label="ID do local"
        copyLabel="Copiar"
        copiedLabel="Copiado"
        onCopy={() => undefined}
      />,
    );
    expect(view.$('button')?.getAttribute('aria-label')).toBe('Copiar ID do local');
    await click(view.$('button'));
    expect(view.$('[role="status"]')?.textContent).toBe('Copiado: ID do local');
  });
});

describe('CopyField', () => {
  it('is a term and its value in a description list, with a copy button', async () => {
    const onCopy = vi.fn();
    const view = render(
      <CopyFieldList className="mt-2">
        <CopyField label="Place ID" value="ChIJexample" onCopy={onCopy} />
      </CopyFieldList>,
    );
    expect(view.$('dl')?.className).toBe('ui-kv mt-2');
    expect(view.$('dl dt')?.textContent).toBe('Place ID');
    const value = view.$('dl dd .ui-copyfield__value');
    expect(value?.textContent).toBe('ChIJexample');
    expect(value?.hasAttribute('data-plain')).toBe(false);
    await click(view.$('button[aria-label="Copy Place ID"]'));
    expect(onCopy).toHaveBeenCalledWith('ChIJexample');
  });

  it('shows a missing value in words and offers nothing to copy', () => {
    const view = render(
      <CopyFieldList>
        <CopyField label="KG ID" />
        <CopyField label="Feature ID" missing="Não encontrado" />
      </CopyFieldList>,
    );
    const values = [...view.container.querySelectorAll('.ui-copyfield__missing')];
    expect(values.map((value) => value.textContent)).toEqual(['Not found', 'Não encontrado']);
    expect(view.$('button')).toBeNull();
    expect(view.$('.ui-copyfield__spacer')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('can show the value as a safe external link, or as plain text', () => {
    const view = render(
      <CopyFieldList>
        <CopyField
          label="Review link"
          value="https://example.com/review"
          href="https://example.com/review"
          onCopy={() => undefined}
        />
        <CopyField label="Address" value="120 Harbor Lane" plain data-testid="address" />
      </CopyFieldList>,
    );
    const link = view.$<HTMLAnchorElement>('a');
    expect(link?.textContent).toBe('https://example.com/review');
    expect(link?.getAttribute('href')).toBe('https://example.com/review');
    expect(link?.target).toBe('_blank');
    expect(link?.rel).toBe('noopener noreferrer');
    const address = view.$('[data-testid="address"]');
    expect(address?.querySelector('.ui-copyfield__value')?.getAttribute('data-plain')).toBe('');
    expect(address?.querySelector('button')?.getAttribute('aria-label')).toBe('Copy Address');
  });
});

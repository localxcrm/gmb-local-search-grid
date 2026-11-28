// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { KeyStatus, type KeyStatusItem } from './KeyStatus';

const ITEMS: KeyStatusItem[] = [
  { id: 'dataforseo', name: 'DataForSEO', configured: true },
  { id: 'openai', name: 'OpenAI', configured: false },
];

describe('KeyStatus', () => {
  it('is a named group whose visible label is not read twice', () => {
    const view = render(<KeyStatus label="API keys" items={ITEMS} />);
    const group = view.$('.ui-keys');
    expect(group?.getAttribute('role')).toBe('group');
    expect(group?.getAttribute('aria-label')).toBe('API keys');
    const label = view.$('.ui-keys__label');
    expect(label?.textContent).toBe('API keys');
    expect(label?.getAttribute('aria-hidden')).toBe('true');
  });

  it('says the state of each key in words, with a different icon', () => {
    const view = render(<KeyStatus label="API keys" items={ITEMS} />);
    const chip = (id: string) => view.$(`[data-provider="${id}"]`);
    expect(chip('dataforseo')?.getAttribute('data-configured')).toBe('true');
    expect(chip('openai')?.getAttribute('data-configured')).toBe('false');
    expect(chip('dataforseo')?.querySelector('.sr-only')?.textContent).toBe(
      'DataForSEO: configured',
    );
    expect(chip('openai')?.querySelector('.sr-only')?.textContent).toBe('OpenAI: not configured');
    expect(chip('openai')?.getAttribute('title')).toBe('OpenAI: not configured');
    expect(chip('dataforseo')?.querySelector('svg')?.getAttribute('data-icon')).toBe('check');
    expect(chip('openai')?.querySelector('svg')?.getAttribute('data-icon')).toBe('minus');
    // The bare name is visual only: the sentence above replaces it for screen readers.
    expect(chip('openai')?.querySelector('span[aria-hidden="true"]')?.textContent).toBe('OpenAI');
  });

  it('never shows a key value: only names and states', () => {
    const view = render(<KeyStatus label="API keys" items={ITEMS} />);
    expect(view.container.textContent).toBe(
      'API keysDataForSEODataForSEO: configuredOpenAIOpenAI: not configured',
    );
  });

  it('takes the sentences and attributes from the caller', () => {
    const view = render(
      <KeyStatus
        label="Chaves"
        items={ITEMS}
        configuredText={(name) => `${name}: salva`}
        missingText={(name) => `${name}: falta`}
        className="mt-2"
        data-testid="keys"
      />,
    );
    expect(view.$('[data-provider="dataforseo"] .sr-only')?.textContent).toBe('DataForSEO: salva');
    expect(view.$('[data-provider="openai"] .sr-only')?.textContent).toBe('OpenAI: falta');
    expect(view.$('.ui-keys')?.className).toBe('ui-keys mt-2');
    expect(view.$('.ui-keys')?.getAttribute('data-testid')).toBe('keys');
  });
});

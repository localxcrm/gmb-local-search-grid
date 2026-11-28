// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { BUY_ME_A_COFFEE_URL, GITHUB_URL } from '@/lib/constants';
import { mount } from '@/test/react';
import { SupportSection } from './SupportSection';

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

describe('Support section', () => {
  it('links to the support address, with the extension and version in the subject', () => {
    view = mount(<SupportSection email="help@example.org" version="1.2.3" />);
    const link = view.$<HTMLAnchorElement>('[data-testid="support-email"]');
    expect(link?.textContent).toContain('help@example.org');
    const url = new URL(link!.getAttribute('href')!);
    expect(url.protocol).toBe('mailto:');
    expect(url.pathname).toBe('help@example.org');
    expect(url.searchParams.get('subject')).toMatch(/^GMB Local Search Grid 1\.2\.3 – Support$/);
  });

  it('offers a second e-mail for ideas and update requests, with its own subject and template', () => {
    view = mount(<SupportSection email="help@example.org" version="1.2.3" />);
    const link = view.$<HTMLAnchorElement>('[data-testid="support-idea"]');
    expect(link?.textContent).toBe('Suggest an idea or ask for an update');
    const url = new URL(link!.getAttribute('href')!);
    expect(url.pathname).toBe('help@example.org');
    expect(url.searchParams.get('subject')).toBe(
      'GMB Local Search Grid 1.2.3 – Idea or update request',
    );
    expect(url.searchParams.get('body')).toContain('What would you like to see?');
  });

  it('shows the coffee link, in a new tab, next to the support links', () => {
    view = mount(<SupportSection email="help@example.org" version="1.2.3" />);
    const coffee = view.$<HTMLAnchorElement>('[data-testid="coffee-link"]');
    expect(coffee?.getAttribute('href')).toBe(BUY_ME_A_COFFEE_URL);
    expect(coffee?.getAttribute('target')).toBe('_blank');
    expect(coffee?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(coffee?.textContent).toBe('Buy me a coffee ☕');
    expect(view.$('[data-testid="support-coffee"]')?.textContent).toContain(
      'This extension is free',
    );
  });

  it('links to GitHub to contribute or report a bug, in a new tab', () => {
    view = mount(<SupportSection email="" />);
    const github = view.$<HTMLAnchorElement>('[data-testid="support-github"]');
    expect(github?.getAttribute('href')).toBe(GITHUB_URL);
    expect(GITHUB_URL).toBe('https://github.com/localxcrm/gmb-local-search-grid');
    expect(github?.getAttribute('target')).toBe('_blank');
    expect(github?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(github?.textContent).toBe('Contribute or report a bug on GitHub');
  });

  it('leaves the e-mail links out while no address is configured, the coffee link stays', () => {
    view = mount(<SupportSection email="" />);
    expect(view.$('[data-testid="support-email"]')).toBeNull();
    expect(view.$('[data-testid="support-idea"]')).toBeNull();
    expect(view.$('[data-testid="coffee-link"]')).not.toBeNull();
  });
});

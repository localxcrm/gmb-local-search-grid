// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { BUY_ME_A_COFFEE_URL, GITHUB_URL } from '@/lib/constants';
import { mount } from '@/test/react';
import { PanelSupportLinks } from './SupportLinks';

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

describe('PanelSupportLinks', () => {
  it('shows the coffee link and an idea e-mail with the version', () => {
    view = mount(<PanelSupportLinks email="help@example.org" version="2.0.0" />);
    const coffee = view.$<HTMLAnchorElement>('[data-testid="coffee-link"]');
    expect(coffee?.getAttribute('href')).toBe(BUY_ME_A_COFFEE_URL);
    expect(coffee?.getAttribute('target')).toBe('_blank');
    expect(coffee?.getAttribute('rel')).toBe('noopener noreferrer');
    const idea = view.$<HTMLAnchorElement>('[data-testid="idea-link"]');
    expect(idea?.textContent).toBe('Suggest an idea');
    const url = new URL(idea!.getAttribute('href')!);
    expect(url.pathname).toBe('help@example.org');
    expect(url.searchParams.get('subject')).toBe(
      'GMB Local Search Grid 2.0.0 – Idea or update request',
    );
    expect(view.container.textContent).toContain('Free, no account needed');
  });

  it('links to the source code on GitHub in a new tab', () => {
    view = mount(<PanelSupportLinks email="" />);
    const github = view.$<HTMLAnchorElement>('[data-testid="github-link"]');
    expect(github?.getAttribute('href')).toBe(GITHUB_URL);
    expect(github?.getAttribute('target')).toBe('_blank');
    expect(github?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(github?.textContent).toBe('Source code on GitHub');
  });

  it('drops the idea link without an address', () => {
    view = mount(<PanelSupportLinks email="" />);
    expect(view.$('[data-testid="idea-link"]')).toBeNull();
    expect(view.$('[data-testid="coffee-link"]')).not.toBeNull();
  });
});

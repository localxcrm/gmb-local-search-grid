// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { PageShell } from './PageShell';

describe('PageShell', () => {
  it('has one h1, the subtitle, the actions, a main and a footer', () => {
    const view = render(
      <PageShell
        title="Settings"
        subtitle="Rank Grid"
        actions={<span>Key saved</span>}
        footer={<p>Not affiliated</p>}
      >
        <p>content</p>
      </PageShell>,
    );
    expect(view.container.querySelectorAll('h1').length).toBe(1);
    expect(view.$('h1')?.textContent).toBe('Settings');
    expect(view.$('.ui-page__subtitle')?.textContent).toBe('Rank Grid');
    expect(view.$('.ui-page__actions')?.textContent).toBe('Key saved');
    expect(view.$('main')?.textContent).toBe('content');
    expect(view.$('footer')?.textContent).toBe('Not affiliated');
  });

  it('uses the comfortable density and blurs the header only', () => {
    const view = render(<PageShell title="Settings">content</PageShell>);
    expect(view.$('.ui-page')?.getAttribute('data-density')).toBe('comfortable');
    const glass = view.container.querySelectorAll('.ui-glass');
    expect(glass.length).toBe(1);
    expect(glass[0]?.tagName).toBe('HEADER');
    expect(view.$('.ui-page__subtitle')).toBeNull();
    expect(view.$('footer')).toBeNull();
  });

  it('hides the default logo from screen readers and accepts another one', () => {
    const plain = render(<PageShell title="Settings">content</PageShell>);
    expect(plain.$('header svg')?.getAttribute('aria-hidden')).toBe('true');
    const custom = render(
      <PageShell title="Settings" logo={<span data-testid="mark" />}>
        content
      </PageShell>,
    );
    expect(custom.$('header svg')).toBeNull();
    expect(custom.$('[data-testid="mark"]')).not.toBeNull();
  });

  it('sets the column width and keeps the caller’s style and attributes', () => {
    const view = render(
      <PageShell title="Settings" width={720} style={{ color: 'red' }} id="options">
        content
      </PageShell>,
    );
    const root = view.$('.ui-page');
    expect(root?.style.getPropertyValue('--page-width')).toBe('720px');
    expect(root?.style.color).toBe('red');
    expect(root?.id).toBe('options');
  });
});

// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { Logo } from './Logo';

describe('Logo', () => {
  it('is decorative by default: the product name sits next to it', () => {
    const view = render(<Logo />);
    const logo = view.$('svg');
    expect(logo?.getAttribute('aria-hidden')).toBe('true');
    expect(logo?.hasAttribute('role')).toBe(false);
    expect(logo?.getAttribute('focusable')).toBe('false');
    expect(logo?.getAttribute('width')).toBe('24');
    expect(logo?.getAttribute('height')).toBe('24');
  });

  it('becomes a named image when it stands alone', () => {
    const view = render(<Logo title="Rank Grid" size={48} className="shrink-0" />);
    const logo = view.$('svg');
    expect(logo?.getAttribute('role')).toBe('img');
    expect(logo?.getAttribute('aria-label')).toBe('Rank Grid');
    expect(logo?.hasAttribute('aria-hidden')).toBe(false);
    expect(logo?.getAttribute('class')).toBe('shrink-0');
  });

  it('draws the small cut under 28 px and the full mark from there up', () => {
    const cut = (size: number) => {
      const logo = render(<Logo size={size} />).$('svg');
      return [logo?.getAttribute('data-logo'), logo?.getAttribute('viewBox')];
    };
    expect(cut(16)).toEqual(['small', '0 0 32 32']);
    expect(cut(27)).toEqual(['small', '0 0 32 32']);
    expect(cut(28)).toEqual(['full', '0 0 64 64']);
    expect(cut(128)).toEqual(['full', '0 0 64 64']);
  });

  it('keeps its gradients apart when the mark is on the page more than once', () => {
    const view = render(
      <>
        <Logo size={24} />
        <Logo size={32} />
        <Logo size={32} />
      </>,
    );
    const ids = [...view.container.querySelectorAll('[id]')].map((node) => node.id);
    expect(ids.length).toBe(1 + 4 + 4);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => /^[\w-]+$/.test(id))).toBe(true);
    for (const node of view.container.querySelectorAll('[fill^="url("]')) {
      const id = /^url\(#(.+)\)$/.exec(node.getAttribute('fill') ?? '')?.[1];
      expect(node.closest('svg')?.querySelector(`[id="${id}"]`)).not.toBeNull();
    }
  });

  it('uses the brand greens only', () => {
    const view = render(
      <>
        <Logo size={24} />
        <Logo size={64} />
      </>,
    );
    const colours = new Set<string>();
    for (const node of view.container.querySelectorAll('[fill], [stroke], [stop-color]')) {
      for (const attribute of ['fill', 'stroke', 'stop-color']) {
        const value = node.getAttribute(attribute);
        if (value?.startsWith('#')) colours.add(value.toLowerCase());
      }
    }
    expect([...colours].sort()).toEqual([
      '#0a0e0d',
      '#16a34a',
      '#22c55e',
      '#2a3531',
      '#4ade80',
      '#bbf7d0',
      '#dcfce7',
      '#ffffff',
    ]);
  });
});

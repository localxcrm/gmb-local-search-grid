// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { Icon, ICON_NAMES } from './icons';

describe('Icon', () => {
  it('draws every icon of the set on the same 20 px grid, with strokes that follow the text colour', () => {
    const view = render(
      <>
        {ICON_NAMES.map((name) => (
          <Icon key={name} name={name} />
        ))}
      </>,
    );
    const icons = [...view.container.querySelectorAll(':scope > svg')];
    expect(icons.length).toBe(ICON_NAMES.length);
    expect(icons.length).toBeGreaterThan(30);
    for (const icon of icons) {
      const name = icon.getAttribute('data-icon');
      expect(icon.getAttribute('viewBox'), name ?? '').toBe('0 0 20 20');
      expect(icon.getAttribute('stroke'), name ?? '').toBe('currentColor');
      expect(icon.childElementCount, name ?? '').toBeGreaterThan(0);
    }
    expect(new Set(icons.map((icon) => icon.getAttribute('data-icon'))).size).toBe(icons.length);
  });

  it('is self-contained: no images, no references outside the file', () => {
    const view = render(
      <>
        {ICON_NAMES.map((name) => (
          <Icon key={name} name={name} />
        ))}
      </>,
    );
    expect(view.container.querySelector('image, use, [href], [style]')).toBeNull();
    expect(view.container.innerHTML).not.toContain('url(');
  });

  it('is decorative by default and a named image with a title', () => {
    const plain = render(<Icon name="settings" />);
    expect(plain.$('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(plain.$('svg')?.hasAttribute('role')).toBe(false);
    expect(plain.$('svg')?.getAttribute('focusable')).toBe('false');
    expect(plain.$('svg')?.getAttribute('width')).toBe('16');

    const named = render(<Icon name="warn" title="Warning" size={20} className="text-warn" />);
    const icon = named.$('svg');
    expect(icon?.getAttribute('role')).toBe('img');
    expect(icon?.getAttribute('aria-label')).toBe('Warning');
    expect(icon?.hasAttribute('aria-hidden')).toBe(false);
    expect(icon?.getAttribute('width')).toBe('20');
    expect(icon?.getAttribute('class')).toBe('text-warn');
  });
});

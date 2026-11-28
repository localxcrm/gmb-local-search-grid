// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { referencedText, render } from '@/test/kit';
import { formatCount, Progress } from './Progress';

describe('formatCount', () => {
  it('writes "done of total" with thousands separators', () => {
    expect(formatCount(320, 881)).toBe('320 of 881');
    expect(formatCount(1200, 8810)).toBe('1,200 of 8,810');
  });
});

describe('Progress', () => {
  it('is a progress bar named by its label, with the count as its value text', () => {
    const view = render(<Progress label="Loading reviews" value={320} max={881} count />);
    const bar = view.$('[role="progressbar"]');
    expect(referencedText(bar, 'aria-labelledby')).toBe('Loading reviews');
    expect(bar?.getAttribute('aria-valuemin')).toBe('0');
    expect(bar?.getAttribute('aria-valuemax')).toBe('881');
    expect(bar?.getAttribute('aria-valuenow')).toBe('320');
    expect(bar?.getAttribute('aria-valuetext')).toBe('320 of 881');
    expect(view.$('.ui-progress__count')?.textContent).toBe('320 of 881');
    expect(view.$('.ui-progress__bar')?.style.width.startsWith('36.3')).toBe(true);
    expect(view.$('.ui-progress')?.hasAttribute('data-indeterminate')).toBe(false);
  });

  it('has no value while the total is unknown', () => {
    const view = render(<Progress label="Reading the page" count />);
    const bar = view.$('[role="progressbar"]');
    expect(bar?.hasAttribute('aria-valuenow')).toBe(false);
    expect(bar?.hasAttribute('aria-valuetext')).toBe(false);
    expect(view.$('.ui-progress')?.getAttribute('data-indeterminate')).toBe('');
    expect(view.$('.ui-progress__count')).toBeNull();
    expect(view.$('.ui-progress__bar')?.style.width).toBe('');
  });

  it('clamps the value and survives a zero total', () => {
    const over = render(<Progress label="a" value={150} />);
    expect(over.$('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('100');
    expect(over.$('.ui-progress__bar')?.style.width).toBe('100%');
    const under = render(<Progress label="b" value={-5} />);
    expect(under.$('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0');
    const zero = render(<Progress label="c" value={3} max={0} />);
    expect(zero.$('[role="progressbar"]')?.getAttribute('aria-valuemax')).toBe('1');
    expect(zero.$('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('1');
  });

  it('takes a count written by the caller', () => {
    const view = render(<Progress label="5 stars" value={668} max={881} count="668" />);
    expect(view.$('.ui-progress__count')?.textContent).toBe('668');
    expect(view.$('[role="progressbar"]')?.getAttribute('aria-valuetext')).toBe('668');
  });

  it('keeps a hidden label as the name', () => {
    const view = render(<Progress label="Uploading" labelHidden value={10} />);
    expect(referencedText(view.$('[role="progressbar"]'), 'aria-labelledby')).toBe('Uploading');
    expect(view.$('.ui-progress__head')).toBeNull();
    expect(view.$('.ui-progress > .sr-only')?.textContent).toBe('Uploading');

    const counted = render(<Progress label="Uploading" labelHidden value={10} count />);
    expect(counted.$('.ui-progress__head .sr-only')?.textContent).toBe('Uploading');
    expect(counted.$('.ui-progress__count')?.textContent).toBe('10 of 100');
  });

  it('takes tone, size and attributes', () => {
    const view = render(
      <Progress label="1 star" value={27} tone="error" size="sm" className="mt-1" id="one" />,
    );
    const root = view.$('.ui-progress');
    expect(root?.getAttribute('data-tone')).toBe('error');
    expect(root?.getAttribute('data-size')).toBe('sm');
    expect(root?.className).toBe('ui-progress mt-1');
    expect(root?.id).toBe('one');
    const plain = render(<Progress label="x" value={1} />);
    expect(plain.$('.ui-progress')?.getAttribute('data-tone')).toBe('action');
    expect(plain.$('.ui-progress')?.getAttribute('data-size')).toBe('md');
  });
});

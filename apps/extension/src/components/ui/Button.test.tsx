// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/kit';
import { click } from '@/test/react';
import { Button } from './Button';

describe('Button', () => {
  it('is a secondary, medium, type="button" button named by its text', () => {
    const view = render(<Button>Test connection</Button>);
    const button = view.$<HTMLButtonElement>('button');
    expect(button?.textContent).toBe('Test connection');
    expect(button?.type).toBe('button');
    expect(button?.getAttribute('data-variant')).toBe('secondary');
    expect(button?.getAttribute('data-size')).toBe('md');
    expect(button?.hasAttribute('aria-busy')).toBe(false);
    expect(button?.hasAttribute('aria-disabled')).toBe(false);
  });

  it('exposes variant, size, tone and block as data attributes', () => {
    const view = render(
      <Button variant="ghost" size="sm" tone="neutral" block type="submit" className="mt-2">
        Remove
      </Button>,
    );
    const button = view.$<HTMLButtonElement>('button');
    expect(button?.getAttribute('data-variant')).toBe('ghost');
    expect(button?.getAttribute('data-size')).toBe('sm');
    expect(button?.getAttribute('data-tone')).toBe('neutral');
    expect(button?.getAttribute('data-block')).toBe('');
    expect(button?.type).toBe('submit');
    expect(button?.className).toBe('ui-btn mt-2');
  });

  it('calls onClick', async () => {
    const onClick = vi.fn();
    const view = render(<Button onClick={onClick}>Run scan</Button>);
    await click(view.$('button'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('while loading says it is busy, keeps the focus and its name, and ignores clicks', async () => {
    const onClick = vi.fn();
    const view = render(
      <Button loading onClick={onClick} iconStart={<svg data-testid="icon" />}>
        Scanning
      </Button>,
    );
    const button = view.$<HTMLButtonElement>('button');
    expect(button?.getAttribute('aria-busy')).toBe('true');
    expect(button?.getAttribute('aria-disabled')).toBe('true');
    expect(button?.disabled).toBe(false);
    expect(button?.textContent).toBe('Scanning');
    expect(view.$('.ui-spinner')?.getAttribute('aria-hidden')).toBe('true');
    expect(view.$('[data-testid="icon"]')).toBeNull();
    await click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('is disabled natively when disabled', async () => {
    const onClick = vi.fn();
    const view = render(
      <Button disabled onClick={onClick}>
        Save PIN
      </Button>,
    );
    expect(view.$<HTMLButtonElement>('button')?.disabled).toBe(true);
    await click(view.$('button'));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('places the icons around the text', () => {
    const view = render(
      <Button iconStart={<svg data-testid="start" />} iconEnd={<svg data-testid="end" />}>
        Open
      </Button>,
    );
    const icons = [...view.container.querySelectorAll('.ui-btn__icon svg')];
    expect(icons.map((icon) => icon.getAttribute('data-testid'))).toEqual(['start', 'end']);
  });
});

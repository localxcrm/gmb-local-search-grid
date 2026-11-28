// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/kit';
import { click } from '@/test/react';
import { IconButton } from './IconButton';
import { Icon } from './icons';

describe('IconButton', () => {
  it('takes its name from the label, also as the tooltip', () => {
    const view = render(
      <IconButton label="Settings">
        <Icon name="settings" />
      </IconButton>,
    );
    const button = view.$<HTMLButtonElement>('button');
    expect(button?.getAttribute('aria-label')).toBe('Settings');
    expect(button?.title).toBe('Settings');
    expect(button?.type).toBe('button');
    expect(button?.textContent).toBe('');
    expect(view.$('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('exposes variant and size, and keeps a custom tooltip', () => {
    const view = render(
      <IconButton label="Refresh" variant="secondary" size="sm" title="Refresh (R)">
        <Icon name="refresh" />
      </IconButton>,
    );
    const button = view.$('button');
    expect(button?.getAttribute('data-variant')).toBe('secondary');
    expect(button?.getAttribute('data-size')).toBe('sm');
    expect(button?.getAttribute('title')).toBe('Refresh (R)');
    expect(button?.getAttribute('aria-label')).toBe('Refresh');
  });

  it('calls onClick, unless disabled', async () => {
    const onClick = vi.fn();
    const view = render(
      <>
        <IconButton label="Copy" onClick={onClick}>
          <Icon name="copy" />
        </IconButton>
        <IconButton label="Delete" onClick={onClick} disabled>
          <Icon name="trash" />
        </IconButton>
      </>,
    );
    await click(view.$('[aria-label="Copy"]'));
    await click(view.$('[aria-label="Delete"]'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

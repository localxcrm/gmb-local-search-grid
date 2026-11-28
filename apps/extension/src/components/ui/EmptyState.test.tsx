// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { EmptyState } from './EmptyState';

describe('EmptyState', () => {
  it('says what is missing, alone', () => {
    const view = render(<EmptyState title="No scans yet" />);
    expect(view.$('.ui-empty__title')?.textContent).toBe('No scans yet');
    expect(view.$('.ui-empty__icon')).toBeNull();
    expect(view.$('.ui-empty__desc')).toBeNull();
    expect(view.$('.ui-empty__action')).toBeNull();
  });

  it('adds a decorative icon, the next step and its button', () => {
    const view = render(
      <EmptyState
        icon="history"
        title="No scans yet"
        description="Run a Geogrid scan and it shows up here."
        action={<button type="button">Open Geogrid</button>}
        className="py-8"
        data-testid="empty"
      />,
    );
    const icon = view.$('.ui-empty__icon svg');
    expect(icon?.getAttribute('data-icon')).toBe('history');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(view.$('.ui-empty__desc')?.textContent).toBe('Run a Geogrid scan and it shows up here.');
    expect(view.$('.ui-empty__action button')?.textContent).toBe('Open Geogrid');
    expect(view.$('.ui-empty')?.className).toBe('ui-empty py-8');
    expect(view.$('.ui-empty')?.getAttribute('data-testid')).toBe('empty');
  });
});

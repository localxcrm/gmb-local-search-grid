// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { Spinner } from './Spinner';

describe('Spinner', () => {
  it('is decorative without a label', () => {
    const view = render(<Spinner />);
    const spinner = view.$('.ui-spinner');
    expect(spinner?.getAttribute('aria-hidden')).toBe('true');
    expect(spinner?.hasAttribute('role')).toBe(false);
    expect(spinner?.getAttribute('data-size')).toBe('md');
  });

  it('is a named status with a label', () => {
    const view = render(<Spinner label="Loading reviews" size="lg" />);
    const spinner = view.$('.ui-spinner');
    expect(spinner?.getAttribute('role')).toBe('status');
    expect(spinner?.getAttribute('aria-label')).toBe('Loading reviews');
    expect(spinner?.hasAttribute('aria-hidden')).toBe(false);
    expect(spinner?.getAttribute('data-size')).toBe('lg');
  });
});

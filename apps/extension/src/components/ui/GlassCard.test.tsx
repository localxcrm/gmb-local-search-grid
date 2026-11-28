// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { GlassCard } from './GlassCard';

describe('GlassCard', () => {
  it('is a frosted div with the medium padding by default', () => {
    const view = render(<GlassCard>content</GlassCard>);
    const card = view.$('.ui-card');
    expect(card?.tagName).toBe('DIV');
    expect(card?.getAttribute('data-tone')).toBe('frost');
    expect(card?.getAttribute('data-padding')).toBe('md');
    expect(card?.textContent).toBe('content');
  });

  it('is never a blurred layer', () => {
    const view = render(<GlassCard tone="accent">content</GlassCard>);
    expect(view.$('.ui-glass')).toBeNull();
  });

  it('renders another element, with the tone, padding, classes and attributes given', () => {
    const view = render(
      <GlassCard
        as="section"
        tone="inset"
        padding="none"
        className="grid gap-3"
        aria-label="Provider"
        aria-busy="true"
      >
        content
      </GlassCard>,
    );
    const card = view.$('section');
    expect(card?.className).toBe('ui-card grid gap-3');
    expect(card?.getAttribute('data-tone')).toBe('inset');
    expect(card?.getAttribute('data-padding')).toBe('none');
    expect(card?.getAttribute('aria-label')).toBe('Provider');
    expect(card?.getAttribute('aria-busy')).toBe('true');
  });
});

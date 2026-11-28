// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { Rating } from './Rating';

describe('Rating', () => {
  it('is one image named with the number, the scale and the review count', () => {
    const view = render(<Rating value={4.5} count={1234} />);
    const rating = view.$('.ui-rating');
    expect(rating?.getAttribute('role')).toBe('img');
    expect(rating?.getAttribute('aria-label')).toBe('4.5 out of 5, 1,234 reviews');
    expect(view.$('.ui-rating__value')?.textContent).toBe('4.5');
    expect(view.$('.ui-rating__count')?.textContent).toBe('(1,234)');
  });

  it('hides its parts, so the name is read once', () => {
    const view = render(<Rating value={4.5} count={12} />);
    const parts = [...(view.$('.ui-rating')?.children ?? [])];
    expect(parts.length).toBe(3);
    expect(parts.every((part) => part.getAttribute('aria-hidden') === 'true')).toBe(true);
  });

  it('fills the stars in proportion', () => {
    const view = render(<Rating value={2.5} />);
    expect(view.$('.ui-rating__fill')?.style.width).toBe('50%');
    expect(view.container.querySelectorAll('.ui-rating__stars > svg').length).toBe(5);
    expect(view.container.querySelectorAll('.ui-rating__fill > svg').length).toBe(5);
    expect(view.$('.ui-rating')?.getAttribute('aria-label')).toBe('2.5 out of 5');
    expect(view.$('.ui-rating__count')).toBeNull();
  });

  it('clamps the value to the scale', () => {
    const over = render(<Rating value={7} />);
    expect(over.$('.ui-rating')?.getAttribute('aria-label')).toBe('5.0 out of 5');
    expect(over.$('.ui-rating__fill')?.style.width).toBe('100%');
    const under = render(<Rating value={-1} max={10} />);
    expect(under.$('.ui-rating')?.getAttribute('aria-label')).toBe('0.0 out of 10');
    expect(under.$('.ui-rating__fill')?.style.width).toBe('0%');
    expect(under.container.querySelectorAll('.ui-rating__stars > svg').length).toBe(10);
  });

  it('can hide the number, and takes another name, the star size and attributes', () => {
    const view = render(
      <Rating
        value={4}
        showValue={false}
        size={12}
        label="4 de 5 estrelas"
        className="shrink-0"
        data-testid="stars"
      />,
    );
    const rating = view.$('.ui-rating');
    expect(view.$('.ui-rating__value')).toBeNull();
    expect(rating?.getAttribute('aria-label')).toBe('4 de 5 estrelas');
    expect(rating?.className).toBe('ui-rating shrink-0');
    expect(rating?.getAttribute('data-testid')).toBe('stars');
    expect(view.$('svg')?.getAttribute('width')).toBe('12');
  });
});

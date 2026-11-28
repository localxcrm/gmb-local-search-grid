// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { Skeleton, SkeletonLines } from './Skeleton';

describe('Skeleton', () => {
  it('is a decorative line by default', () => {
    const view = render(<Skeleton />);
    const skeleton = view.$('.ui-skeleton');
    expect(skeleton?.getAttribute('aria-hidden')).toBe('true');
    expect(skeleton?.getAttribute('data-shape')).toBe('line');
    expect(skeleton?.textContent).toBe('');
  });

  it('takes a shape, a size, classes and style', () => {
    const view = render(
      <Skeleton
        shape="circle"
        width={32}
        height="2rem"
        className="shrink-0"
        style={{ margin: 4 }}
      />,
    );
    const skeleton = view.$('.ui-skeleton');
    expect(skeleton?.getAttribute('data-shape')).toBe('circle');
    expect(skeleton?.style.width).toBe('32px');
    expect(skeleton?.style.height).toBe('2rem');
    expect(skeleton?.style.margin).toBe('4px');
    expect(skeleton?.className).toBe('ui-skeleton shrink-0');
  });
});

describe('SkeletonLines', () => {
  it('draws three lines by default, the last one shorter, all hidden', () => {
    const view = render(<SkeletonLines />);
    expect(view.$('.ui-skeleton-lines')?.getAttribute('aria-hidden')).toBe('true');
    const lines = [...view.container.querySelectorAll<HTMLElement>('.ui-skeleton')];
    expect(lines.map((line) => line.style.width)).toEqual(['100%', '100%', '60%']);
  });

  it('takes the number of lines and attributes', () => {
    const view = render(<SkeletonLines count={5} className="mt-2" data-testid="lines" />);
    expect(view.container.querySelectorAll('.ui-skeleton').length).toBe(5);
    expect(view.$('.ui-skeleton-lines')?.className).toBe('ui-skeleton-lines mt-2');
    expect(view.$('.ui-skeleton-lines')?.getAttribute('data-testid')).toBe('lines');
  });
});

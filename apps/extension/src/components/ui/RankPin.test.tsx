// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import {
  rankBand,
  RankLegend,
  RankPin,
  rankPinLabel,
  RankPinShape,
  rankPinText,
  type RankBand,
} from './RankPin';

describe('rank helpers', () => {
  it('puts a rank in its band', () => {
    expect([1, 3].map((rank) => rankBand(rank))).toEqual(['top3', 'top3']);
    expect([4, 10].map((rank) => rankBand(rank))).toEqual(['top10', 'top10']);
    expect([11, 20].map((rank) => rankBand(rank))).toEqual(['top20', 'top20']);
    expect(rankBand(21)).toBe('out');
    expect(rankBand(null)).toBe('out');
    expect(rankBand(2, 'failed')).toBe('none');
    expect(rankBand(null, 'pending')).toBe('none');
  });

  it('writes the text of a pin', () => {
    expect(rankPinText(4, 'done', 20)).toBe('4');
    expect(rankPinText(null, 'done', 20)).toBe('20+');
    expect(rankPinText(null, 'done', 100)).toBe('100+');
    expect(rankPinText(4, 'failed', 20)).toBe('×');
    expect(rankPinText(null, 'pending', 20)).toBe('…');
  });

  it('writes the spoken name of a pin', () => {
    expect(rankPinLabel(1, 'done', 20)).toBe('Rank 1, top 3');
    expect(rankPinLabel(4, 'done', 20)).toBe('Rank 4, top 10');
    expect(rankPinLabel(15, 'done', 20)).toBe('Rank 15, top 20');
    expect(rankPinLabel(34, 'done', 100)).toBe('Rank 34, outside the top 20');
    expect(rankPinLabel(null, 'done', 20)).toBe('Not in the top 20');
    expect(rankPinLabel(3, 'failed', 20)).toBe('Failed');
    expect(rankPinLabel(null, 'pending', 20)).toBe('Pending');
  });
});

describe('RankPin', () => {
  it('is an image named with the rank and its band', () => {
    const view = render(<RankPin rank={4} />);
    const pin = view.$('svg');
    expect(pin?.getAttribute('role')).toBe('img');
    expect(pin?.getAttribute('aria-label')).toBe('Rank 4, top 10');
    expect(pin?.getAttribute('width')).toBe('24');
    expect(view.$('text')?.textContent).toBe('4');
    expect(view.$('g')?.getAttribute('data-band')).toBe('top10');
  });

  it('gives each band its own outline, so they differ without colour', () => {
    const outline = (rank: number | null, status?: 'done' | 'failed') => {
      const shape = render(<RankPin rank={rank} status={status} />).$('.ui-pin__shape');
      return `${shape?.tagName.toLowerCase()}:${shape?.getAttribute('d') ?? shape?.getAttribute('r') ?? shape?.getAttribute('rx')}`;
    };
    const outlines = [outline(1), outline(4), outline(11), outline(null), outline(1, 'failed')];
    expect(new Set(outlines).size).toBe(5);
    expect(outlines.map((entry) => entry.split(':')[0])).toEqual([
      'circle',
      'rect',
      'path',
      'path',
      'circle',
    ]);
  });

  it('names what is not a rank: not found, failed, pending', () => {
    const name = (rank: number | null, status?: 'failed' | 'pending', depth?: number) => {
      const view = render(<RankPin rank={rank} status={status} depth={depth} />);
      return [view.$('svg')?.getAttribute('aria-label'), view.$('text')?.textContent];
    };
    expect(name(null)).toEqual(['Not in the top 20', '20+']);
    expect(name(null, undefined, 50)).toEqual(['Not in the top 50', '50+']);
    expect(name(2, 'failed')).toEqual(['Failed', '×']);
    expect(name(null, 'pending')).toEqual(['Pending', '…']);
  });

  it('takes the size, another name, classes and attributes', () => {
    const view = render(
      <RankPin rank={2} size={20} label="Posição 2" className="shrink-0" data-testid="pin" />,
    );
    const pin = view.$('svg');
    expect(pin?.getAttribute('aria-label')).toBe('Posição 2');
    expect(pin?.getAttribute('width')).toBe('20');
    expect(pin?.getAttribute('height')).toBe('20');
    expect(pin?.getAttribute('class')).toBe('ui-pin shrink-0');
    expect(pin?.getAttribute('data-testid')).toBe('pin');
  });
});

describe('RankPinShape', () => {
  it('is an unnamed group placed and scaled inside the caller’s SVG', () => {
    const view = render(
      <svg viewBox="0 0 100 100" role="img" aria-label="Rank by point">
        <RankPinShape rank={12} x={50} y={30} size={26} data-point="3" />
      </svg>,
    );
    const group = view.$('g');
    expect(group?.getAttribute('data-band')).toBe('top20');
    expect(group?.getAttribute('data-point')).toBe('3');
    expect(group?.getAttribute('transform')).toBe(`translate(37 17) scale(${26 / 24})`);
    expect(group?.hasAttribute('aria-label')).toBe(false);
    expect(view.$('text')?.textContent).toBe('12');
  });

  it('shrinks the type as the text gets longer', () => {
    const size = (rank: number | null) =>
      Number(
        render(
          <svg>
            <RankPinShape rank={rank} />
          </svg>,
        )
          .$('text')
          ?.getAttribute('font-size'),
      );
    expect(size(4)).toBeGreaterThan(size(12));
    expect(size(12)).toBeGreaterThan(size(null));
  });
});

describe('RankLegend', () => {
  it('lists the four bands, best first, with a decorative sample of each shape', () => {
    const view = render(<RankLegend />);
    const items = [...view.container.querySelectorAll('li')];
    expect(items.map((item) => item.textContent)).toEqual(['1–3', '4–10', '11–20', '20+']);
    const bands = items.map((item) => item.querySelector('g')?.getAttribute('data-band'));
    expect(bands).toEqual<RankBand[]>(['top3', 'top10', 'top20', 'out']);
    expect(items.every((item) => item.querySelector('svg')?.getAttribute('aria-hidden'))).toBe(
      true,
    );
  });

  it('takes the depth, its own labels and attributes', () => {
    const deep = render(<RankLegend depth={100} />);
    expect(deep.container.querySelectorAll('li')[3]?.textContent).toBe('100+');
    const custom = render(
      <RankLegend labels={['Top 3', '4 a 10', '11 a 20', 'Fora']} aria-label="Legenda" />,
    );
    expect(custom.$('ul')?.getAttribute('aria-label')).toBe('Legenda');
    expect(custom.container.querySelectorAll('li')[3]?.textContent).toBe('Fora');
  });
});

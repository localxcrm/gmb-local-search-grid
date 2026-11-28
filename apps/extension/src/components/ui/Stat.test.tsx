// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { Stat, StatGrid } from './Stat';

describe('Stat', () => {
  it('shows the label, the number, the unit and the hint', () => {
    const view = render(<Stat label="SoLV" value="27" unit="%" hint="top 3 share" />);
    expect(view.$('.ui-stat__label')?.textContent).toBe('SoLV');
    expect(view.$('.ui-stat__value')?.textContent).toBe('27%');
    expect(view.$('.ui-stat__unit')?.textContent).toBe('%');
    expect(view.$('.ui-stat__foot')?.textContent).toBe('top 3 share');
    expect(view.$('.ui-stat')?.hasAttribute('data-tone')).toBe(false);
    expect(view.$('.ui-stat')?.hasAttribute('data-flat')).toBe(false);
  });

  it('leaves the foot out when there is no hint or change', () => {
    const view = render(<Stat label="Reviews" value={881} />);
    expect(view.$('.ui-stat__foot')).toBeNull();
    expect(view.$('.ui-stat__unit')).toBeNull();
    expect(view.$('.ui-stat__value')?.textContent).toBe('881');
  });

  it('says the direction of a change in words, with a hidden arrow', () => {
    const view = render(
      <Stat label="Avg. rank" value="6.9" delta={{ value: '0.8', trend: 'up' }} hint="vs. last" />,
    );
    const delta = view.$('.ui-delta');
    expect(delta?.getAttribute('data-trend')).toBe('up');
    expect(delta?.textContent).toBe('Up 0.8');
    expect(delta?.querySelector('svg')?.getAttribute('data-icon')).toBe('arrowUp');
    expect(delta?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('takes the spoken label of the change, and draws no arrow when flat', () => {
    const down = render(
      <Stat
        label="Last 30 days"
        value="14"
        delta={{ value: '3', trend: 'down', label: 'Down by' }}
      />,
    );
    expect(down.$('.ui-delta')?.textContent).toBe('Down by 3');
    expect(down.$('.ui-delta svg')?.getAttribute('data-icon')).toBe('arrowDown');

    const flat = render(<Stat label="ATRP" value="7.6" delta={{ value: '0', trend: 'flat' }} />);
    expect(flat.$('.ui-delta')?.textContent).toBe('No change 0');
    expect(flat.$('.ui-delta svg')).toBeNull();
  });

  it('takes the tone, the flat style and attributes', () => {
    const view = render(
      <Stat label="Balance" value="$18.42" tone="ok" flat className="mt-2" data-testid="balance" />,
    );
    const stat = view.$('.ui-stat');
    expect(stat?.getAttribute('data-tone')).toBe('ok');
    expect(stat?.getAttribute('data-flat')).toBe('');
    expect(stat?.className).toBe('ui-stat mt-2');
    expect(stat?.getAttribute('data-testid')).toBe('balance');
  });
});

describe('StatGrid', () => {
  it('fits as many columns as it can unless told how many', () => {
    const auto = render(
      <StatGrid>
        <Stat label="a" value="1" />
      </StatGrid>,
    );
    expect(auto.$('.ui-stats')?.hasAttribute('data-columns')).toBe(false);
    const fixed = render(
      <StatGrid columns={2} className="mt-2">
        <Stat label="a" value="1" />
        <Stat label="b" value="2" />
      </StatGrid>,
    );
    expect(fixed.$('.ui-stats')?.getAttribute('data-columns')).toBe('2');
    expect(fixed.$('.ui-stats')?.className).toBe('ui-stats mt-2');
    expect(fixed.container.querySelectorAll('.ui-stat').length).toBe(2);
  });
});

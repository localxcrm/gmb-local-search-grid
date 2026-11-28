// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render } from '@/test/kit';
import { CostEstimate, formatCost } from './CostEstimate';

describe('formatCost', () => {
  it('keeps two decimals at least and four at most, so small costs do not round to zero', () => {
    expect(formatCost(0.16)).toBe('$0.16');
    expect(formatCost(2)).toBe('$2.00');
    expect(formatCost(0.098)).toBe('$0.098');
    expect(formatCost(0.0045)).toBe('$0.0045');
    expect(formatCost(0.00004)).toBe('$0.00');
    expect(formatCost(1.5, 'EUR')).toBe('€1.50');
  });
});

describe('CostEstimate', () => {
  it('before the run is a group named "Estimated cost" with the amount and how it was reached', () => {
    const view = render(<CostEstimate estimated={0.098} detail="49 points × $0.002" />);
    const root = view.$('.ui-cost');
    expect(root?.getAttribute('role')).toBe('group');
    expect(root?.getAttribute('aria-label')).toBe('Estimated cost');
    expect(root?.getAttribute('data-state')).toBe('estimate');
    expect(view.$('.ui-cost__label')?.textContent).toBe('Estimated cost');
    expect(view.$('.ui-cost__amount')?.textContent).toBe('$0.098');
    expect(view.$('.ui-cost__detail')?.textContent).toBe('49 points × $0.002');
    expect(view.$('.ui-cost__icon svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('after the run leads with the actual cost and keeps the estimate next to it', () => {
    const view = render(<CostEstimate estimated={0.098} actual={0.0912} />);
    const root = view.$('.ui-cost');
    expect(root?.getAttribute('aria-label')).toBe('Actual cost');
    expect(root?.getAttribute('data-state')).toBe('actual');
    expect(view.$('.ui-cost__label')?.textContent).toBe('Actual cost');
    expect(view.$('.ui-cost__amount')?.textContent).toBe('$0.0912');
    expect(view.$('.ui-cost__detail')?.textContent).toBe('Estimated cost: $0.098');
  });

  it('shows a zero actual cost and a string as given', () => {
    const free = render(<CostEstimate estimated={0.01} actual={0} />);
    expect(free.$('.ui-cost__amount')?.textContent).toBe('$0.00');
    const text = render(<CostEstimate estimated="about 10 credits" />);
    expect(text.$('.ui-cost__amount')?.textContent).toBe('about 10 credits');
  });

  it('takes its labels, the currency and attributes; no amount when nothing is known', () => {
    const view = render(
      <CostEstimate
        estimated={1.5}
        currency="EUR"
        estimatedLabel="Custo estimado"
        actualLabel="Custo real"
        className="mt-2"
        data-testid="cost"
      />,
    );
    const root = view.$('.ui-cost');
    expect(root?.getAttribute('aria-label')).toBe('Custo estimado');
    expect(root?.className).toBe('ui-cost mt-2');
    expect(root?.getAttribute('data-testid')).toBe('cost');
    expect(view.$('.ui-cost__amount')?.textContent).toBe('€1.50');
    const empty = render(<CostEstimate />);
    expect(empty.$('.ui-cost__amount')).toBeNull();
  });
});

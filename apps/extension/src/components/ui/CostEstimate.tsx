import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { Icon } from './icons';
import { t } from '@/lib/i18n';
import { intlLocale } from '@/lib/i18n/format';

/** "$0.16", "$0.0045": two decimals at least, four at most, so small costs are not rounded to zero. */
export function formatCost(amount: number, currency = 'USD'): string {
  return new Intl.NumberFormat(intlLocale(), {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(amount);
}

export interface CostEstimateProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Cost before running. A number is formatted; a string is shown as is. */
  estimated?: number | string;
  /** Cost reported after the run. When present it becomes the headline. */
  actual?: number | string;
  currency?: string;
  estimatedLabel?: string;
  actualLabel?: string;
  /** How the number was reached ("49 points x $0.002, Live mode"). */
  detail?: ReactNode;
}

/**
 * The price of a paid action. Before the run: the estimate, dashed, with how it is
 * computed. After: the actual cost, solid, with the estimate kept next to it.
 */
export function CostEstimate({
  estimated,
  actual,
  currency = 'USD',
  estimatedLabel = t('ui.cost.estimated'),
  actualLabel = t('ui.cost.actual'),
  detail,
  className,
  ...rest
}: CostEstimateProps) {
  const text = (amount: number | string) =>
    typeof amount === 'number' ? formatCost(amount, currency) : amount;
  const hasActual = actual !== undefined;
  const headline = hasActual ? actual : estimated;

  return (
    <div
      className={cx('ui-cost', className)}
      data-state={hasActual ? 'actual' : 'estimate'}
      role="group"
      aria-label={hasActual ? actualLabel : estimatedLabel}
      {...rest}
    >
      <span className="ui-cost__icon">
        <Icon name="cost" />
      </span>
      <div className="ui-cost__text">
        <span className="ui-cost__label">{hasActual ? actualLabel : estimatedLabel}</span>
        {hasActual && estimated !== undefined ? (
          <span className="ui-cost__detail ui-num">
            {estimatedLabel}: {text(estimated)}
          </span>
        ) : null}
        {detail ? <span className="ui-cost__detail">{detail}</span> : null}
      </div>
      {headline === undefined ? null : <span className="ui-cost__amount">{text(headline)}</span>}
    </div>
  );
}

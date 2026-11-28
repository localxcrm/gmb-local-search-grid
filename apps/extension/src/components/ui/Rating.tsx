import type { HTMLAttributes } from 'react';
import { cx } from './cx';
import { Icon } from './icons';
import { t } from '@/lib/i18n';
import { formatDecimal, formatNumber } from '@/lib/i18n/format';

export interface RatingProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  /** 0 to `max`; fractions fill part of a star. */
  value: number;
  max?: number;
  /** Number of reviews, shown in parentheses. */
  count?: number;
  /** Shows the number next to the stars. On by default. */
  showValue?: boolean;
  /** Side of a star in px. */
  size?: number;
  /** Replaces the generated name ("4.6 out of 5, 128 reviews"). */
  label?: string;
}

/** A star rating: the stars are a picture of the number that is written next to them. */
export function Rating({
  value,
  max = 5,
  count,
  showValue = true,
  size = 14,
  label,
  className,
  ...rest
}: RatingProps) {
  const safe = Math.min(Math.max(value, 0), max);
  const name =
    label ??
    (count === undefined
      ? t('ui.rating.label', { rating: formatDecimal(safe, 1), max })
      : t('ui.rating.labelCount', {
          rating: formatDecimal(safe, 1),
          max,
          count: formatNumber(count),
        }));
  const stars = Array.from({ length: max }, (_unused, index) => (
    <Icon key={index} name="star" size={size} strokeWidth={0} />
  ));
  return (
    <span className={cx('ui-rating', className)} role="img" aria-label={name} {...rest}>
      <span className="ui-rating__stars" aria-hidden="true">
        {stars}
        <span className="ui-rating__fill" style={{ width: `${(safe / max) * 100}%` }}>
          {stars}
        </span>
      </span>
      {showValue ? (
        <span className="ui-rating__value" aria-hidden="true">
          {formatDecimal(safe, 1)}
        </span>
      ) : null}
      {count === undefined ? null : (
        <span className="ui-rating__count" aria-hidden="true">
          ({formatNumber(count)})
        </span>
      )}
    </span>
  );
}

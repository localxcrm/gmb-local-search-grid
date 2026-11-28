import type { HTMLAttributes, ReactNode } from 'react';
import { cx, flag } from './cx';
import { Icon } from './icons';
import { t } from '@/lib/i18n';

export interface StatDelta {
  /** The change as text ("0.8", "12%"). */
  value: string;
  trend: 'up' | 'down' | 'flat';
  /** Spoken instead of the arrow ("Improved by", "Dropped by", "No change"). */
  label?: string;
}

const TREND_LABEL = {
  up: 'ui.trend.up',
  down: 'ui.trend.down',
  flat: 'ui.trend.flat',
} as const satisfies Record<StatDelta['trend'], string>;

export interface StatProps extends HTMLAttributes<HTMLDivElement> {
  /** What is measured ("Avg. rank"). */
  label: ReactNode;
  /** The number, already formatted. */
  value: ReactNode;
  /** Small unit after the number ("%", "/ 9"). */
  unit?: ReactNode;
  /** A line under the number ("49 points"). */
  hint?: ReactNode;
  /** Change against the previous scan. `trend` says whether it is good, not the sign. */
  delta?: StatDelta;
  /** Colours the number. Leave it out unless the value is clearly good or bad. */
  tone?: 'ok' | 'warn' | 'error';
  /** Inside a card: a flat well instead of a raised tile. */
  flat?: boolean;
}

/** One metric: label, big tabular number, optional unit, hint and change. */
export function Stat({
  label,
  value,
  unit,
  hint,
  delta,
  tone,
  flat = false,
  className,
  ...rest
}: StatProps) {
  return (
    <div className={cx('ui-stat', className)} data-tone={tone} data-flat={flag(flat)} {...rest}>
      <div className="ui-stat__label">{label}</div>
      <div className="ui-stat__value">
        {value}
        {unit ? <span className="ui-stat__unit">{unit}</span> : null}
      </div>
      {hint || delta ? (
        <div className="ui-stat__foot">
          {delta ? (
            <span className="ui-delta" data-trend={delta.trend}>
              {delta.trend === 'flat' ? null : (
                <Icon name={delta.trend === 'up' ? 'arrowUp' : 'arrowDown'} size={12} />
              )}
              <span className="sr-only">{delta.label ?? t(TREND_LABEL[delta.trend])} </span>
              {delta.value}
            </span>
          ) : null}
          {hint ? <span>{hint}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

export interface StatGridProps extends HTMLAttributes<HTMLDivElement> {
  /** A fixed number of columns. Left out: as many equal columns as fit. */
  columns?: 2 | 3 | 4;
}

/**
 * Lays `Stat`s out in equal columns: as many as fit (two or three in the side panel),
 * or exactly `columns` (four tiles read better as 2 × 2 than as 3 + 1).
 */
export function StatGrid({ columns, className, ...rest }: StatGridProps) {
  return <div className={cx('ui-stats', className)} data-columns={columns} {...rest} />;
}

import { useId, type HTMLAttributes, type ReactNode } from 'react';
import { cx, flag } from './cx';
import { t } from '@/lib/i18n';
import { formatNumber } from '@/lib/i18n/format';

/** "320 of 881". */
export function formatCount(value: number, max: number): string {
  return t('ui.count', { value: formatNumber(value), max: formatNumber(max) });
}

export interface ProgressProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** What is progressing ("Loading reviews"). It names the bar. */
  label: ReactNode;
  /** Keeps the label for screen readers only. */
  labelHidden?: boolean;
  /** Done so far. Leave undefined while the total is unknown: the bar slides. */
  value?: number;
  max?: number;
  /** Shows the count on the right: "320 of 881". Pass a string to write it yourself. */
  count?: boolean | string;
  tone?: 'action' | 'neutral' | 'warn' | 'error';
  size?: 'sm' | 'md';
}

/** A progress bar with an optional "320 of 881" count in tabular figures. */
export function Progress({
  label,
  labelHidden = false,
  value,
  max = 100,
  count = false,
  tone = 'action',
  size = 'md',
  className,
  ...rest
}: ProgressProps) {
  const labelId = useId();
  const indeterminate = value === undefined;
  const safeMax = max > 0 ? max : 1;
  const clamped = indeterminate ? 0 : Math.min(Math.max(value, 0), safeMax);
  const countText =
    typeof count === 'string' ? count : indeterminate ? undefined : formatCount(clamped, safeMax);
  const showHead = !labelHidden || Boolean(count);

  return (
    <div
      className={cx('ui-progress', className)}
      data-tone={tone}
      data-size={size}
      data-indeterminate={flag(indeterminate)}
      {...rest}
    >
      <div className={showHead ? 'ui-progress__head' : 'sr-only'}>
        <span id={labelId} className={labelHidden ? 'sr-only' : 'ui-progress__label'}>
          {label}
        </span>
        {count && countText ? <span className="ui-progress__count">{countText}</span> : null}
      </div>
      <div
        className="ui-progress__track"
        role="progressbar"
        aria-labelledby={labelId}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={indeterminate ? undefined : clamped}
        aria-valuetext={countText}
      >
        <div
          className="ui-progress__bar"
          style={indeterminate ? undefined : { width: `${(clamped / safeMax) * 100}%` }}
        />
      </div>
    </div>
  );
}

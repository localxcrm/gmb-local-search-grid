import type { HTMLAttributes } from 'react';
import { cx } from './cx';

export interface SpinnerProps extends HTMLAttributes<HTMLSpanElement> {
  size?: 'md' | 'lg';
  /** Accessible name ("Loading reviews"). Without it the spinner is decorative. */
  label?: string;
}

/** A small activity ring. Give it a `label` when nothing else says what is loading. */
export function Spinner({ size = 'md', label, className, ...rest }: SpinnerProps) {
  return (
    <span
      className={cx('ui-spinner', className)}
      data-size={size}
      {...(label ? { role: 'status', 'aria-label': label } : { 'aria-hidden': true })}
      {...rest}
    />
  );
}

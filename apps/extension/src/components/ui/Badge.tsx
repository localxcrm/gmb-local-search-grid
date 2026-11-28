import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';

export type BadgeTone = 'neutral' | 'brand' | 'ok' | 'warn' | 'error' | 'info' | 'solid';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  /** Small icon before the text, e.g. `<Icon name="check" size={12} />`. */
  icon?: ReactNode;
}

/**
 * A short status next to something ("Connected", "Claimed", "Live"). The words carry
 * the meaning: never rely on the colour alone.
 */
export function Badge({ tone = 'neutral', icon, className, children, ...rest }: BadgeProps) {
  return (
    <span className={cx('ui-badge', className)} data-tone={tone} {...rest}>
      {icon}
      {children}
    </span>
  );
}

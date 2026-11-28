import type { HTMLAttributes } from 'react';
import { cx } from './cx';

export interface SkeletonProps extends HTMLAttributes<HTMLSpanElement> {
  /** CSS width ("60%", 120). Full width by default. */
  width?: string | number;
  /** CSS height. 12 px (a line of text) by default. */
  height?: string | number;
  shape?: 'line' | 'circle' | 'card';
}

/**
 * A placeholder with the shape of what is loading. Decorative: say "Loading" once,
 * on the container (`aria-busy` plus a `Spinner` label or a status text).
 */
export function Skeleton({
  width,
  height,
  shape = 'line',
  className,
  style,
  ...rest
}: SkeletonProps) {
  return (
    <span
      className={cx('ui-skeleton', className)}
      data-shape={shape}
      aria-hidden="true"
      style={{ width, height, ...style }}
      {...rest}
    />
  );
}

export interface SkeletonLinesProps extends HTMLAttributes<HTMLDivElement> {
  /** How many lines. The last one is shorter. */
  count?: number;
}

/** A paragraph of skeleton lines. */
export function SkeletonLines({ count = 3, className, ...rest }: SkeletonLinesProps) {
  return (
    <div className={cx('ui-skeleton-lines', className)} aria-hidden="true" {...rest}>
      {Array.from({ length: count }, (_unused, index) => (
        <Skeleton key={index} width={index === count - 1 ? '60%' : '100%'} />
      ))}
    </div>
  );
}

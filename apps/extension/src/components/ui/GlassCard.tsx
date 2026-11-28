import type { HTMLAttributes } from 'react';
import { cx } from './cx';

export interface GlassCardProps extends HTMLAttributes<HTMLElement> {
  /** Element to render. `div` by default. */
  as?: 'div' | 'section' | 'article' | 'li' | 'form' | 'aside';
  /**
   * `frost` (default): the translucent card. `inset`: a flat well inside another card.
   * `solid`: opaque, for content that must not show the page through.
   * `accent`: frost with a green tint, for the one block to notice.
   */
  tone?: 'frost' | 'inset' | 'solid' | 'accent';
  /** `none` for a list or a table that goes edge to edge (it also clips the corners). */
  padding?: 'none' | 'md' | 'lg';
}

/**
 * The basic surface. It is frosted, not blurred: no `backdrop-filter`, so any number
 * of cards can scroll without cost.
 */
export function GlassCard({
  as: Tag = 'div',
  tone = 'frost',
  padding = 'md',
  className,
  ...rest
}: GlassCardProps) {
  return (
    <Tag className={cx('ui-card', className)} data-tone={tone} data-padding={padding} {...rest} />
  );
}

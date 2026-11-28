import type { HTMLAttributes, ReactNode } from 'react';
import { cx, flag } from './cx';
import { Icon } from './icons';
import { t } from '@/lib/i18n';

export interface PillProps extends HTMLAttributes<HTMLElement> {
  /** `li` inside a `ui-pills` list, `span` anywhere else. */
  as?: 'span' | 'li';
  /** The primary category: solid green with a star. */
  primary?: boolean;
  /** Spoken before the text of a primary pill ("Primary category"). */
  primaryLabel?: string;
  /** A placeholder ("No secondary categories"): dashed and dim. */
  muted?: boolean;
  children: ReactNode;
}

/** One category. The primary one differs by fill, weight AND a star, not only colour. */
export function Pill({
  as: Tag = 'span',
  primary = false,
  primaryLabel = t('ui.primaryCategory'),
  muted = false,
  className,
  children,
  ...rest
}: PillProps) {
  return (
    <Tag
      className={cx('ui-pill', className)}
      data-primary={flag(primary)}
      data-muted={flag(muted)}
      {...rest}
    >
      {primary ? (
        <>
          <span className="ui-pill__icon">
            <Icon name="star" size={12} />
          </span>
          <span className="sr-only">{primaryLabel}: </span>
        </>
      ) : null}
      {children}
    </Tag>
  );
}

export interface CategoryPillsProps extends Omit<HTMLAttributes<HTMLUListElement>, 'children'> {
  /** Accessible name of the list ("Categories"). */
  label: string;
  primary?: string;
  secondary?: readonly string[];
  primaryLabel?: string;
  /** Shown as a muted pill when there is no secondary category. */
  emptyLabel?: string;
}

/** The categories of a profile: the primary one first, then the secondary ones. */
export function CategoryPills({
  label,
  primary,
  secondary = [],
  primaryLabel,
  emptyLabel,
  className,
  ...rest
}: CategoryPillsProps) {
  return (
    <ul className={cx('ui-pills', className)} aria-label={label} {...rest}>
      {primary ? (
        <Pill as="li" primary primaryLabel={primaryLabel}>
          {primary}
        </Pill>
      ) : null}
      {secondary.map((category, index) => (
        <Pill as="li" key={`${category}:${index}`}>
          {category}
        </Pill>
      ))}
      {secondary.length === 0 && emptyLabel ? (
        <Pill as="li" muted>
          {emptyLabel}
        </Pill>
      ) : null}
    </ul>
  );
}

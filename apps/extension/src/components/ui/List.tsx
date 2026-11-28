import type { HTMLAttributes, LiHTMLAttributes, ReactNode } from 'react';
import { cx, flag } from './cx';

export interface ListProps extends HTMLAttributes<HTMLUListElement> {
  /** `compact` tightens the rows (long lists in the side panel). */
  density?: 'normal' | 'compact';
}

/** A list of rows separated by hairlines. Put it in a `GlassCard padding="none"`. */
export function List({ density = 'normal', className, ...rest }: ListProps) {
  return <ul className={cx('ui-list', className)} data-density={density} {...rest} />;
}

export interface ListItemProps extends Omit<LiHTMLAttributes<HTMLLIElement>, 'title' | 'onClick'> {
  /** First line, strong. */
  title?: ReactNode;
  /** Second line, dimmer. */
  meta?: ReactNode;
  /** Before the text: an icon, a `RankPin`. */
  lead?: ReactNode;
  /** After the text: a badge, a chevron, a small button (not inside an interactive row). */
  trail?: ReactNode;
  /** Makes the whole row one button. */
  onClick?: () => void;
  /** Makes the whole row one link (opens in a new tab). */
  href?: string;
  /** Tooltip and extra attributes for the row's button or link. */
  actionTitle?: string;
  /** More content under the two lines. */
  children?: ReactNode;
}

/**
 * One row. With `onClick` or `href` the whole row is a single control: do not put
 * another button inside it.
 */
export function ListItem({
  title,
  meta,
  lead,
  trail,
  onClick,
  href,
  actionTitle,
  className,
  children,
  ...rest
}: ListItemProps) {
  const inner = (
    <>
      {lead ? <span className="ui-list__lead">{lead}</span> : null}
      <span className="ui-list__content">
        {title ? <span className="ui-list__title">{title}</span> : null}
        {meta ? <span className="ui-list__meta">{meta}</span> : null}
        {children}
      </span>
      {trail ? <span className="ui-list__trail">{trail}</span> : null}
    </>
  );
  const interactive = Boolean(onClick || href);
  return (
    <li className={cx('ui-list__item', className)} data-interactive={flag(interactive)} {...rest}>
      {href ? (
        <a
          className="ui-list__action"
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          title={actionTitle}
        >
          {inner}
        </a>
      ) : onClick ? (
        <button type="button" className="ui-list__action" title={actionTitle} onClick={onClick}>
          {inner}
        </button>
      ) : (
        inner
      )}
    </li>
  );
}

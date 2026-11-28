import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { Icon, type IconName } from './icons';

export interface EmptyStateProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  /** An icon of the set. */
  icon?: IconName;
  /** What is missing ("No scans yet"). */
  title: ReactNode;
  /** What to do about it, in one or two lines. */
  description?: ReactNode;
  /** One button (or two). */
  action?: ReactNode;
}

/** What a view shows when it has nothing yet: icon, a line, the next step. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  ...rest
}: EmptyStateProps) {
  return (
    <div className={cx('ui-empty', className)} {...rest}>
      {icon ? (
        <span className="ui-empty__icon">
          <Icon name={icon} size={20} />
        </span>
      ) : null}
      <p className="ui-empty__title">{title}</p>
      {description ? <p className="ui-empty__desc">{description}</p> : null}
      {action ? <div className="ui-empty__action">{action}</div> : null}
    </div>
  );
}

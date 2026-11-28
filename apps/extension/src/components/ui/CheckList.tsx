import type { HTMLAttributes, LiHTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { Icon, type IconName } from './icons';
import { t } from '@/lib/i18n';

export type CheckStatus = 'pass' | 'fail' | 'unknown';

const STATUS_ICON: Record<CheckStatus, IconName> = { pass: 'ok', fail: 'error', unknown: 'help' };
const STATUS_TEXT = {
  pass: 'ui.check.pass',
  fail: 'ui.check.fail',
  unknown: 'ui.check.unknown',
} as const satisfies Record<CheckStatus, string>;

/** The list that holds `CheckItem`s. */
export function CheckList({ className, ...rest }: HTMLAttributes<HTMLUListElement>) {
  return <ul className={cx('ui-checks', className)} {...rest} />;
}

export interface CheckItemProps extends LiHTMLAttributes<HTMLLIElement> {
  status: CheckStatus;
  /** Spoken state; defaults to "Passed", "Failed", "Not checked". */
  statusText?: string;
  /** Small note after the text ("not available yet"). */
  note?: ReactNode;
  children: ReactNode;
}

/**
 * One line of a checklist. The state is a different icon shape per status (circle
 * with check, octagon with cross, circle with question mark) and a spoken word.
 */
export function CheckItem({
  status,
  statusText,
  note,
  className,
  children,
  ...rest
}: CheckItemProps) {
  return (
    <li className={cx('ui-checks__item', className)} data-status={status} {...rest}>
      <span className="ui-checks__icon">
        <Icon name={STATUS_ICON[status]} />
      </span>
      <span>
        <span className="sr-only">{statusText ?? t(STATUS_TEXT[status])}: </span>
        {children}
        {note ? <span className="ui-checks__note"> ({note})</span> : null}
      </span>
    </li>
  );
}

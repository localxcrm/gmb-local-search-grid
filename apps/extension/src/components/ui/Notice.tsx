import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { IconButton } from './IconButton';
import { Icon, type IconName } from './icons';
import { t } from '@/lib/i18n';

export type NoticeTone = 'neutral' | 'info' | 'ok' | 'warn' | 'error';

const TONE_ICON: Record<NoticeTone, IconName> = {
  neutral: 'info',
  info: 'info',
  ok: 'ok',
  warn: 'warn',
  error: 'error',
};

export interface NoticeProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  /** `neutral` by default (a plain hint). Each tone has its own icon shape. */
  tone?: NoticeTone;
  /** A short bold first line. */
  title?: ReactNode;
  /** Buttons under the text ("Reload tab", "Open settings"). */
  actions?: ReactNode;
  /** Shows a close button. */
  onDismiss?: () => void;
  dismissLabel?: string;
  /** Replaces the tone's icon. */
  icon?: IconName;
  children?: ReactNode;
}

/**
 * A message in the flow of the page. `error` is announced at once (`role="alert"`),
 * `ok`, `warn` and `info` politely (`role="status"`), `neutral` is not announced.
 * Pass `role` to change that.
 */
export function Notice({
  tone = 'neutral',
  title,
  actions,
  onDismiss,
  dismissLabel = t('ui.dismiss'),
  icon,
  className,
  children,
  ...rest
}: NoticeProps) {
  const role = tone === 'error' ? 'alert' : tone === 'neutral' ? undefined : 'status';
  return (
    <div className={cx('ui-notice', className)} data-tone={tone} role={role} {...rest}>
      <span className="ui-notice__icon">
        <Icon name={icon ?? TONE_ICON[tone]} />
      </span>
      <div className="ui-notice__content">
        {title ? <p className="ui-notice__title">{title}</p> : null}
        {children ? <div className="ui-notice__body">{children}</div> : null}
        {actions ? <div className="ui-notice__actions">{actions}</div> : null}
      </div>
      {onDismiss ? (
        <IconButton
          label={dismissLabel}
          size="sm"
          className="ui-notice__dismiss"
          onClick={onDismiss}
        >
          <Icon name="close" size={14} />
        </IconButton>
      ) : null}
    </div>
  );
}

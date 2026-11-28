import type { ButtonHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { cx, flag } from './cx';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** `primary`: the one main action of a block. `secondary` by default. */
  variant?: ButtonVariant;
  /** `sm` 28 px (inside rows and cards), `md` 34 px, `lg` 40 px (the action of a form). */
  size?: ButtonSize;
  /** Ghost only: `neutral` uses ink instead of the action colour (over blurred glass). */
  tone?: 'action' | 'neutral';
  /** Shows a spinner, sets `aria-busy` and ignores clicks. The label stays readable. */
  loading?: boolean;
  /** Takes the whole row. */
  block?: boolean;
  iconStart?: ReactNode;
  iconEnd?: ReactNode;
}

/**
 * A button. While `loading` it keeps the focus (it is `aria-disabled`, not `disabled`),
 * so keyboard users do not lose their place when a request starts.
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  tone,
  loading = false,
  block = false,
  iconStart,
  iconEnd,
  className,
  children,
  type = 'button',
  disabled,
  onClick,
  ...rest
}: ButtonProps) {
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (loading) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };

  return (
    <button
      type={type}
      className={cx('ui-btn', className)}
      data-variant={variant}
      data-size={size}
      data-tone={tone}
      data-block={flag(block)}
      data-loading={flag(loading)}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      disabled={disabled}
      onClick={handleClick}
      {...rest}
    >
      {loading ? <Spinner /> : iconStart ? <span className="ui-btn__icon">{iconStart}</span> : null}
      {children}
      {iconEnd ? <span className="ui-btn__icon">{iconEnd}</span> : null}
    </button>
  );
}

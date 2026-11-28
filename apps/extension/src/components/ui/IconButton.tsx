import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';

export interface IconButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'aria-label' | 'children'
> {
  /** Required: the accessible name, also shown as the tooltip. */
  label: string;
  /** The icon, e.g. `<Icon name="settings" />`. */
  children: ReactNode;
  variant?: 'ghost' | 'secondary';
  /** `sm` 28 px, `md` 34 px. */
  size?: 'sm' | 'md';
}

/** A button that shows only an icon. The name always comes from `label`. */
export function IconButton({
  label,
  children,
  variant = 'ghost',
  size = 'md',
  className,
  type = 'button',
  title,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      className={cx('ui-icon-btn', className)}
      data-variant={variant}
      data-size={size}
      aria-label={label}
      title={title ?? label}
      {...rest}
    >
      {children}
    </button>
  );
}

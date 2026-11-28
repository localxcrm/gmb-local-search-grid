import type { InputHTMLAttributes, ReactNode } from 'react';
import { cx, flag } from './cx';

export interface SwitchProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'role'> {
  /** The visible label; it is also the accessible name. */
  label: ReactNode;
  /** A second line under the label. */
  hint?: ReactNode;
  /** `row`: label on the left and the switch on the right (a settings row). */
  layout?: 'inline' | 'row';
  /** Puts the label before the switch in the `inline` layout. */
  labelFirst?: boolean;
  /** Classes for the label text (e.g. to hide it visually in a tight header). */
  labelClassName?: string;
}

/** An on/off setting that applies at once. A checkbox with `role="switch"`. */
export function Switch({
  label,
  hint,
  layout = 'inline',
  labelFirst = false,
  labelClassName,
  className,
  disabled,
  ...rest
}: SwitchProps) {
  const text = (
    <span className={cx('ui-switch__text', labelClassName)}>
      {label}
      {hint ? <span className="ui-switch__hint">{hint}</span> : null}
    </span>
  );
  const textFirst = layout === 'row' || labelFirst;
  return (
    <label
      className={cx('ui-switch', className)}
      data-layout={layout}
      data-disabled={flag(disabled)}
    >
      {textFirst ? text : null}
      <input
        type="checkbox"
        role="switch"
        className="ui-switch__input"
        disabled={disabled}
        {...rest}
      />
      {textFirst ? null : text}
    </label>
  );
}

import { useEffect, useRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { cx, flag } from './cx';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** The visible label; it is also the accessible name. */
  label: ReactNode;
  /** A second line under the label. */
  hint?: ReactNode;
  /** "Some of them": the mixed state of a select-all box. Not an HTML attribute, so it is set on the node. */
  indeterminate?: boolean;
}

/** A checkbox with its label. The whole row is the click target. */
export function Checkbox({
  label,
  hint,
  indeterminate = false,
  className,
  disabled,
  ...rest
}: CheckboxProps) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);

  return (
    <label className={cx('ui-check', className)} data-disabled={flag(disabled)}>
      <input ref={ref} type="checkbox" className="ui-check__box" disabled={disabled} {...rest} />
      <span className="ui-check__text">
        {label}
        {hint ? <span className="ui-check__hint">{hint}</span> : null}
      </span>
    </label>
  );
}

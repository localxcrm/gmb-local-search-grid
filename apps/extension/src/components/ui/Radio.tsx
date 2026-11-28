import type { FieldsetHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import { cx, flag } from './cx';

export interface RadioProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** The visible label; it is also the accessible name. */
  label: ReactNode;
  /** A second line under the label. */
  hint?: ReactNode;
}

/** One radio with its label. Put several, with the same `name`, in a `RadioGroup`. */
export function Radio({ label, hint, className, disabled, ...rest }: RadioProps) {
  return (
    <label className={cx('ui-check', className)} data-disabled={flag(disabled)}>
      <input type="radio" className="ui-check__box" disabled={disabled} {...rest} />
      <span className="ui-check__text">
        {label}
        {hint ? <span className="ui-check__hint">{hint}</span> : null}
      </span>
    </label>
  );
}

export interface RadioGroupProps extends FieldsetHTMLAttributes<HTMLFieldSetElement> {
  /** Names the group (rendered as the fieldset legend). */
  legend: ReactNode;
}

/** A named group of `Radio`s. */
export function RadioGroup({ legend, className, children, ...rest }: RadioGroupProps) {
  return (
    <fieldset className={cx('ui-radio-group', className)} {...rest}>
      <legend className="ui-radio-group__legend">{legend}</legend>
      {children}
    </fieldset>
  );
}

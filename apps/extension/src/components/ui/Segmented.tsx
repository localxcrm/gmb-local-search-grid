import { useId, type FieldsetHTMLAttributes, type ReactNode } from 'react';
import { cx } from './cx';
import { useFieldControl } from './Field';

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}

export interface SegmentedProps<T extends string> extends Omit<
  FieldsetHTMLAttributes<HTMLFieldSetElement>,
  'onChange'
> {
  /** Accessible name of the group ("Grid size"). */
  label: string;
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  /** Name of the radio inputs. Generated when omitted. */
  name?: string;
}

/**
 * One choice out of two to five short options, all visible (grid size, Live or
 * Economy). Real radio inputs: arrows move the choice, Tab leaves the group.
 * For switching views use `TabBar`.
 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  name,
  className,
  ...rest
}: SegmentedProps<T>) {
  const generated = useId();
  const group = name ?? generated;
  const field = useFieldControl({});
  return (
    <fieldset
      className={cx('ui-seg', className)}
      aria-label={label}
      aria-describedby={field['aria-describedby']}
      {...rest}
    >
      {options.map((option) => (
        <label key={option.value} className="ui-seg__option">
          <input
            type="radio"
            className="ui-seg__input"
            name={group}
            value={option.value}
            checked={option.value === value}
            disabled={option.disabled}
            onChange={() => onChange(option.value)}
          />
          <span className="ui-seg__label">{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

import type { SelectHTMLAttributes } from 'react';
import { cx } from './cx';
import { useFieldControl } from './Field';
import { Icon } from './icons';

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  /** `sm` 28 px, `md` 34 px. */
  size?: 'sm' | 'md';
}

/** A native select with the kit's look. Pass `<option>` children. */
export function Select({
  size = 'md',
  className,
  id,
  required,
  children,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  ...rest
}: SelectProps) {
  const control = useFieldControl({
    id,
    required,
    'aria-describedby': describedBy,
    'aria-invalid': invalid === undefined ? undefined : invalid === true || invalid === 'true',
  });
  return (
    <span className="ui-select-wrap">
      <select className={cx('ui-select', className)} data-size={size} {...control} {...rest}>
        {children}
      </select>
      <span className="ui-select-wrap__chevron" aria-hidden="true">
        <Icon name="chevronDown" size={14} />
      </span>
    </span>
  );
}

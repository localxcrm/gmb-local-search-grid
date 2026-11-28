import type { InputHTMLAttributes, ReactNode } from 'react';
import { cx, flag } from './cx';
import { useFieldControl } from './Field';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  /** `sm` 28 px, `md` 34 px. */
  size?: 'sm' | 'md';
  /** Monospace value (ids, keys). */
  mono?: boolean;
  /** Icon inside the field, on the left. */
  start?: ReactNode;
  /** Unit or icon inside the field, on the right ("mi", "USD"). */
  end?: ReactNode;
}

/** A text input. Inside a `Field` it takes the id, description and error state from it. */
export function Input({
  size = 'md',
  mono = false,
  start,
  end,
  className,
  type = 'text',
  id,
  required,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  ...rest
}: InputProps) {
  const control = useFieldControl({
    id,
    required,
    'aria-describedby': describedBy,
    'aria-invalid': invalid === undefined ? undefined : invalid === true || invalid === 'true',
  });
  const input = (
    <input
      type={type}
      className={cx('ui-input', className)}
      data-size={size}
      data-mono={flag(mono)}
      {...control}
      {...rest}
    />
  );
  if (!start && !end) return input;
  return (
    <span
      className="ui-input-group"
      data-start={flag(Boolean(start))}
      data-end={flag(Boolean(end))}
    >
      {start ? (
        <span className="ui-input-group__start" aria-hidden="true">
          {start}
        </span>
      ) : null}
      {input}
      {end ? (
        <span className="ui-input-group__end" aria-hidden="true">
          {end}
        </span>
      ) : null}
    </span>
  );
}

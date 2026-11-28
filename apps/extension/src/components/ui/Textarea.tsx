import type { TextareaHTMLAttributes } from 'react';
import { cx } from './cx';
import { useFieldControl } from './Field';

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement>;

/** A multi-line input. Inside a `Field` it takes the id, description and error state from it. */
export function Textarea({
  className,
  id,
  required,
  rows = 4,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  ...rest
}: TextareaProps) {
  const control = useFieldControl({
    id,
    required,
    'aria-describedby': describedBy,
    'aria-invalid': invalid === undefined ? undefined : invalid === true || invalid === 'true',
  });
  return <textarea className={cx('ui-textarea', className)} rows={rows} {...control} {...rest} />;
}

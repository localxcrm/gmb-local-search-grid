import { createContext, useContext, useId, type HTMLAttributes, type ReactNode } from 'react';
import { cx } from './cx';
import { Icon } from './icons';

/** What a control inside a `Field` needs to be wired to its label, hint and error. */
export interface FieldControlProps {
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  required?: boolean;
}

const FieldContext = createContext<FieldControlProps | null>(null);

/**
 * Props for a control (Input, Select, Textarea): the ones given by the surrounding
 * `Field`, unless the control sets its own.
 */
export function useFieldControl(own: FieldControlProps): FieldControlProps {
  const field = useContext(FieldContext);
  if (!field) return own;
  const describedBy = [own['aria-describedby'], field['aria-describedby']]
    .filter(Boolean)
    .join(' ');
  return {
    id: own.id ?? field.id,
    'aria-describedby': describedBy || undefined,
    'aria-invalid': own['aria-invalid'] ?? field['aria-invalid'],
    required: own.required ?? field.required,
  };
}

export interface FieldProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  label: ReactNode;
  /** Help under the control. */
  hint?: ReactNode;
  /** Error under the control; also marks the control as invalid. */
  error?: ReactNode;
  required?: boolean;
  /** Id of the control. Generated when omitted. */
  htmlFor?: string;
  /**
   * The child is a group that names itself (`Segmented`, `RadioGroup`): the label is
   * shown as plain text, hidden from screen readers so the name is not read twice.
   */
  group?: boolean;
  /** One control: `<Input />`, `<Select />` or `<Textarea />`. */
  children: ReactNode;
}

/** A labelled control with its hint and error, wired with `for`/`aria-describedby`. */
export function Field({
  label,
  hint,
  error,
  required,
  htmlFor,
  group = false,
  className,
  children,
  ...rest
}: FieldProps) {
  const generated = useId();
  const id = htmlFor ?? `${generated}-control`;
  const hintId = hint ? `${generated}-hint` : undefined;
  const errorId = error ? `${generated}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cx('ui-field', className)} {...rest}>
      {group ? (
        <span className="ui-field__label" aria-hidden="true">
          {label}
        </span>
      ) : (
        <label className="ui-field__label" htmlFor={id}>
          {label}
          {required ? (
            <span className="ui-field__required" aria-hidden="true">
              *
            </span>
          ) : null}
        </label>
      )}
      <FieldContext.Provider
        value={{
          id: group ? undefined : id,
          'aria-describedby': describedBy,
          'aria-invalid': error ? true : undefined,
          required,
        }}
      >
        {children}
      </FieldContext.Provider>
      {error ? (
        <p className="ui-field__error" id={errorId} role="alert">
          <Icon name="error" size={14} />
          <span>{error}</span>
        </p>
      ) : null}
      {hint ? (
        <p className="ui-field__hint" id={hintId}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

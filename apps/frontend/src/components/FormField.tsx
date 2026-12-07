import { useId } from 'react';
import type { ReactNode } from 'react';
import { RequiredMark } from './RequiredMark';
import { FieldError } from './FieldError';

export function FormField({
  label,
  required = false,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: (props: {
    id: string;
    'aria-invalid': boolean;
    'aria-describedby': string | undefined;
    required: boolean;
  }) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="form-field">
      <label htmlFor={id}>
        <span>
          {label}
          {required && <RequiredMark />}
        </span>
      </label>
      {children({
        id,
        'aria-invalid': !!error,
        'aria-describedby': error ? `${id}-error` : undefined,
        required,
      })}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

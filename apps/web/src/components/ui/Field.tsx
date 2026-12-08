import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

export const inputBaseClassName =
  'w-full rounded-xl border-2 bg-white px-4 py-2.5 text-sm text-fokak-purple placeholder:text-fokak-purple/40 transition-colors disabled:opacity-50';

function borderClassName(hasError: boolean): string {
  return hasError ? 'border-red-400 focus:border-red-500' : 'border-fokak-purple/15 focus:border-fokak-purple';
}

type TextFieldProps = {
  label: ReactNode;
  error?: ReactNode;
} & InputHTMLAttributes<HTMLInputElement>;

// Standardizes the label + input + error-message pattern repeated across
// checkout/lookup/payment forms: consistent visual style, aria-invalid and
// aria-describedby wired automatically, and the error is never conveyed by
// colour alone (a visible border colour change accompanies the red text).
export function TextField({ label, error, id, className = '', ...props }: TextFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const errorId = `${fieldId}-error`;
  return (
    <div>
      <label htmlFor={fieldId} className="mb-1.5 block text-sm font-semibold latin:font-bold text-fokak-purple">
        {label}
      </label>
      <input
        id={fieldId}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        className={`${inputBaseClassName} ${borderClassName(Boolean(error))} ${className}`}
        {...props}
      />
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

type SelectFieldProps = {
  label: ReactNode;
  error?: ReactNode;
} & SelectHTMLAttributes<HTMLSelectElement>;

export function SelectField({ label, error, id, className = '', children, ...props }: SelectFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const errorId = `${fieldId}-error`;
  return (
    <div>
      <label htmlFor={fieldId} className="mb-1.5 block text-sm font-semibold latin:font-bold text-fokak-purple">
        {label}
      </label>
      <select
        id={fieldId}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        className={`${inputBaseClassName} ${borderClassName(Boolean(error))} ${className}`}
        {...props}
      >
        {children}
      </select>
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

type TextAreaFieldProps = {
  label: ReactNode;
  error?: ReactNode;
} & TextareaHTMLAttributes<HTMLTextAreaElement>;

export function TextAreaField({ label, error, id, className = '', ...props }: TextAreaFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const errorId = `${fieldId}-error`;
  return (
    <div>
      <label htmlFor={fieldId} className="mb-1.5 block text-sm font-semibold latin:font-bold text-fokak-purple">
        {label}
      </label>
      <textarea
        id={fieldId}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        className={`${inputBaseClassName} ${borderClassName(Boolean(error))} ${className}`}
        {...props}
      />
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

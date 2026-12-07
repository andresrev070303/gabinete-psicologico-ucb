import { useState } from 'react';
import type { IdentityField } from './identity-validation';

export function useFieldErrors<Field extends string = IdentityField>() {
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<Field, string>>
  >({});
  function clearFieldError(field: Field) {
    setFieldErrors((current) =>
      current[field] ? { ...current, [field]: undefined } : current,
    );
  }
  return { fieldErrors, setFieldErrors, clearFieldError };
}

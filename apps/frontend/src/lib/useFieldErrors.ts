import { useState } from 'react';
import type { FieldErrors, IdentityField } from './identity-validation';

export function useFieldErrors() {
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  function clearFieldError(field: IdentityField) {
    setFieldErrors((current) =>
      current[field] ? { ...current, [field]: undefined } : current,
    );
  }
  return { fieldErrors, setFieldErrors, clearFieldError };
}

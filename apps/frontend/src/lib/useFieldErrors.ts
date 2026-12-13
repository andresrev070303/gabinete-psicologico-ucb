import { useState } from 'react';
import type { SetStateAction } from 'react';
import type { IdentityField } from './identity-validation';

export function useFieldErrors<Field extends string = IdentityField>() {
  const [fieldErrors, updateFieldErrors] = useState<
    Partial<Record<Field, string>>
  >({});
  function setFieldErrors(
    next: SetStateAction<Partial<Record<Field, string>>>,
  ) {
    updateFieldErrors(next);
    if (typeof window === 'undefined') return;
    const active = document.activeElement;
    const scope = active?.closest('form, dialog') ?? document;
    window.requestAnimationFrame(() => {
      scope
        .querySelector<HTMLElement>(
          'input[aria-invalid="true"], select[aria-invalid="true"], textarea[aria-invalid="true"], [role="combobox"][aria-invalid="true"]',
        )
        ?.focus({ preventScroll: false });
    });
  }
  function clearFieldError(field: Field) {
    setFieldErrors((current) =>
      current[field] ? { ...current, [field]: undefined } : current,
    );
  }
  return { fieldErrors, setFieldErrors, clearFieldError };
}

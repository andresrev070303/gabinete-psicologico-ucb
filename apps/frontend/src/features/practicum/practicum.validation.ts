import { textMessages } from '../../lib/form-validation';
export const practiceTextRules = {
  title: { label: 'La actividad', min: 3, max: 180 },
  projectLabel: { label: 'El proyecto', min: 1, max: 180 },
  description: {
    label: 'La descripción',
    max: 2000,
    optional: true,
    multiline: true,
  },
  reason: { label: 'El motivo', min: 5, max: 500, multiline: true },
} as const;
export const practiceValidationMessages = {
  ...Object.fromEntries(
    Object.entries(practiceTextRules).map(([field, rule]) => [
      field,
      textMessages(rule),
    ]),
  ),
  studentAccountId: {
    required: 'Selecciona un practicante.',
    invalid_choice: 'Selecciona un practicante disponible.',
  },
  status: {
    required: 'Selecciona un estado.',
    invalid_choice: 'Selecciona un estado válido.',
  },
};

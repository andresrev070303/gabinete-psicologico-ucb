import { getTextError, textMessages } from '../../lib/form-validation';
import type { FormErrors } from '../../lib/form-validation';
import { reservationKinds } from './agenda.types';
import type { ReservationDraft } from './agenda.types';
export const kindLabels: Readonly<Record<string, string>> = {
  consultation: 'Consulta',
  evaluation: 'Evaluación',
  session: 'Sesión',
  interview: 'Entrevista',
  practice: 'Práctica',
  other: 'Otro',
};
export const needsCase = (kind: string) =>
  ['consultation', 'evaluation', 'session'].includes(kind);
export const noteRule = {
  label: 'La nota operativa',
  optional: true,
  multiline: true,
  max: 500,
} as const;
const reference = {
  required: 'Selecciona una opción.',
  invalid_choice: 'Selecciona una opción válida.',
  invalid_reference: 'La opción ya no está disponible para tu cuenta.',
};
export const validationMessages = {
  roomId: reference,
  kind: reference,
  caseId: {
    ...reference,
    immutable_case:
      'Para cambiar el caso, cancela esta reserva y crea una nueva.',
    not_applicable: 'Este tipo de uso no lleva paciente.',
  },
  date: {
    required: 'Selecciona una fecha.',
    invalid_date: 'Ingresa una fecha válida.',
    past_date: 'Selecciona una fecha igual o posterior a hoy.',
    sunday: 'Las reservas se realizan de lunes a sábado.',
  },
  startTime: {
    required: 'Ingresa la hora de inicio.',
    invalid_time: 'Usa HH:mm, de 00:00 a 23:59.',
    past_start: 'Selecciona una hora futura.',
  },
  endTime: {
    required: 'Ingresa la hora de fin.',
    invalid_time: 'Usa HH:mm, de 00:00 a 23:59.',
    end_before_start: 'El fin debe ser posterior al inicio, en el mismo día.',
    too_long: 'La reserva puede durar hasta 2 horas.',
  },
  note: textMessages(noteRule),
};
export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith('0000'))
    return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}
export function draftErrors(
  input: ReservationDraft,
  now = Date.now(),
): FormErrors {
  const errors: FormErrors = {};
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz',
  }).format(new Date(now));
  if (!input.roomId) errors.roomId = reference.required;
  if (!reservationKinds.includes(input.kind))
    errors.kind = reference.invalid_choice;
  const hasValidDate = validDate(input.date);
  if (!hasValidDate) errors.date = validationMessages.date.invalid_date;
  else if (input.date < today) errors.date = validationMessages.date.past_date;
  else if (new Date(`${input.date}T00:00:00Z`).getUTCDay() === 0)
    errors.date = validationMessages.date.sunday;
  for (const field of ['startTime', 'endTime'] as const)
    if (!/^([01]\d|2[0-3]):[0-5]\d$/u.test(input[field]))
      errors[field] = validationMessages[field].invalid_time;
  if (hasValidDate && !errors.startTime && !errors.endTime) {
    const start = Date.parse(`${input.date}T${input.startTime}:00-04:00`),
      end = Date.parse(`${input.date}T${input.endTime}:00-04:00`);
    if (!errors.date && start <= now)
      errors.startTime = validationMessages.startTime.past_start;
    if (end <= start)
      errors.endTime = validationMessages.endTime.end_before_start;
    else if (end - start > 120 * 60_000)
      errors.endTime = validationMessages.endTime.too_long;
  }
  if (needsCase(input.kind) && !input.caseId)
    errors.caseId = reference.required;
  errors.note = getTextError(input.note ?? '', noteRule);
  return errors;
}

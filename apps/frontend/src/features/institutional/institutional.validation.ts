import { textMessages } from '../../lib/form-validation';
import type { FormErrors } from '../../lib/form-validation';
import {
  clockPattern,
  serializeSchedule,
  validCalendarDate,
} from './institutional.schedule';
import type { ScheduleInput } from './institutional.schedule';
import type { RecordKind } from './institutional.types';

export const institutionalTextRules = {
  title: { label: 'El nombre', min: 3, max: 180 },
  description: {
    label: 'La descripción',
    max: 4000,
    optional: true,
    multiline: true,
  },
  venue: { label: 'El lugar', max: 160, optional: true },
  code: { label: 'El código', max: 60, optional: true, code: true },
  name: { label: 'El nombre de la institución', min: 3, max: 200 },
} as const;
const dateMessages = {
  required: 'Selecciona la fecha de inicio.',
  invalid_date: 'Ingresa una fecha válida.',
  invalid_time: 'Ingresa una hora válida entre 00:00 y 23:59.',
  start_required: 'Selecciona una fecha de inicio antes de indicar el fin.',
  end_before_start: 'El fin debe ser posterior al inicio de la actividad.',
  end_date_before_start: 'La fecha de fin no puede ser anterior al inicio.',
  future_completed: 'Una actividad completada no puede comenzar en el futuro.',
};
export const institutionalValidationMessages = {
  ...Object.fromEntries(
    Object.entries(institutionalTextRules).map(([field, rule]) => [
      field,
      textMessages(rule),
    ]),
  ),
  startsAt: dateMessages,
  endsAt: dateMessages,
  startDate: dateMessages,
  endDate: dateMessages,
  startTime: dateMessages,
  endTime: dateMessages,
  institutionId: {
    required: 'Selecciona una institución para el convenio.',
    invalid_choice: 'Selecciona una institución válida.',
    invalid_reference:
      'La institución ya no está disponible. Actualiza las opciones.',
  },
  responsibleAccountId: {
    required: 'Selecciona un responsable.',
    invalid_choice: 'Selecciona un responsable válido.',
    invalid_reference:
      'Selecciona un responsable activo con perfil de Director o Psicólogo.',
  },
  memberAccountIds: {
    invalid_choice: 'Selecciona integrantes válidos.',
    too_many: 'El equipo no puede superar 100 integrantes.',
    duplicate: 'No repitas integrantes en el equipo.',
    invalid_reference:
      'Algún integrante ya no está disponible. Actualiza el equipo.',
  },
  projectId: {
    invalid_choice: 'Selecciona un proyecto válido.',
    invalid_reference:
      'El proyecto ya no está disponible. Actualiza las opciones.',
  },
  agreementId: {
    invalid_choice: 'Selecciona un convenio válido.',
    invalid_reference:
      'El convenio no está disponible o no corresponde a la institución seleccionada.',
  },
  kind: {
    invalid_choice: 'Selecciona un tipo de institución válido.',
    required: 'Selecciona un tipo de institución.',
  },
  type: { invalid_choice: 'Selecciona un tipo de registro válido.' },
};

export function validateSchedule(
  start: ScheduleInput,
  end: ScheduleInput,
  kind: RecordKind,
  completed = false,
): FormErrors {
  const errors: FormErrors = {};
  const startRequired = kind === 'activity' || !!end.date || !!end.time;
  if (!start.date && startRequired)
    errors.startDate =
      end.date || end.time
        ? dateMessages.start_required
        : dateMessages.required;
  else if (start.date && !validCalendarDate(start.date))
    errors.startDate = dateMessages.invalid_date;
  if (end.date && !validCalendarDate(end.date))
    errors.endDate = dateMessages.invalid_date;
  if (kind === 'activity') {
    const clock = new RegExp(`^${clockPattern}$`, 'u');
    if (!start.time) errors.startTime = 'Ingresa la hora de inicio.';
    else if (!clock.test(start.time))
      errors.startTime = dateMessages.invalid_time;
    if (end.date || end.time) {
      if (!end.date) errors.endDate = 'Selecciona la fecha de fin.';
      if (!end.time) errors.endTime = 'Ingresa la hora de fin.';
      else if (!clock.test(end.time))
        errors.endTime = dateMessages.invalid_time;
    }
  }
  const startsAt = serializeSchedule(start, kind),
    endsAt = serializeSchedule(end, kind);
  if (
    startsAt &&
    endsAt &&
    (kind === 'activity'
      ? Date.parse(endsAt) <= Date.parse(startsAt)
      : endsAt < startsAt)
  )
    errors[
      kind === 'activity' && start.date === end.date ? 'endTime' : 'endDate'
    ] =
      kind === 'activity'
        ? dateMessages.end_before_start
        : dateMessages.end_date_before_start;
  if (
    completed &&
    kind === 'activity' &&
    startsAt &&
    Date.parse(startsAt) > Date.now()
  )
    errors.startDate = dateMessages.future_completed;
  return errors;
}
export function recordFieldErrors(fields: FormErrors): FormErrors {
  const { startsAt, endsAt, ...errors } = fields;
  return {
    ...errors,
    ...(startsAt ? { startDate: startsAt } : {}),
    ...(endsAt ? { endDate: endsAt } : {}),
  };
}

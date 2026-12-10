import { BadRequestException } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';
import {
  InputIssue,
  inputId,
  inputChoice,
  optionalInputText,
  validateFields,
} from '../../../infrastructure/http/input-validation.js';
import {
  validDate,
  reservationKinds,
  needsCase,
} from '../domain/agenda.rules.js';
import type {
  ReservationDraft,
  NewReservation,
  ReservationChange,
  ListQuery,
} from '../application/agenda.contracts.js';
function object(
  value: unknown,
  allowed: readonly string[],
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    throw new Error('Unexpected fields');
  return value as Record<string, unknown>;
}
function date(value: unknown): string {
  if (!value) throw new InputIssue('required');
  if (typeof value !== 'string' || !validDate(value))
    throw new InputIssue('invalid_date');
  return value;
}
function clock(value: unknown): string {
  if (!value) throw new InputIssue('required');
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/u.test(value))
    throw new InputIssue('invalid_time');
  return value;
}
function version(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
    throw new InputIssue('invalid_choice');
  return value;
}
const fields = [
  'roomId',
  'kind',
  'date',
  'startTime',
  'endTime',
  'caseId',
  'note',
] as const;
function draft(input: Record<string, unknown>): ReservationDraft {
  const parsed = validateFields({
    roomId: () => inputId(input.roomId),
    kind: () => inputChoice(input.kind, reservationKinds),
    date: () => date(input.date),
    startTime: () => clock(input.startTime),
    endTime: () => clock(input.endTime),
    caseId: () => inputId(input.caseId, true),
    note: () => optionalInputText(input.note, 500, true),
  });
  if (needsCase(parsed.kind) && !parsed.caseId)
    throw new BadRequestException({
      code: 'validation_failed',
      fieldErrors: { caseId: 'required' },
    });
  if (!needsCase(parsed.kind) && parsed.caseId)
    throw new BadRequestException({
      code: 'validation_failed',
      fieldErrors: { caseId: 'not_applicable' },
    });
  return parsed;
}
export const parseNewReservation = (value: unknown): NewReservation => {
  const input = object(value, [...fields, 'id']);
  return {
    ...draft(input),
    ...validateFields({ id: () => inputId(input.id) }),
  };
};
export const parseReservationChange = (value: unknown): ReservationChange => {
  const input = object(value, [...fields, 'version']);
  return {
    ...draft(input),
    ...validateFields({ version: () => version(input.version) }),
  };
};
export const parseCancellation = (value: unknown) => {
  const input = object(value, ['version']);
  return validateFields({ version: () => version(input.version) });
};
export const parseList = (value: unknown): ListQuery => {
  const input = object(value, ['from', 'to', 'roomId', 'cursor']);
  const result = validateFields({
    from: () => date(input.from),
    to: () => date(input.to),
    roomId: () => inputId(input.roomId, true),
  });
  const days = (Date.parse(result.to) - Date.parse(result.from)) / 86_400_000;
  if (days < 0 || days > 42) throw new Error('Range exceeds 42 days');
  if (
    input.cursor != null &&
    (typeof input.cursor !== 'string' ||
      input.cursor.length > 256 ||
      !/^[\w-]+$/u.test(input.cursor))
  )
    throw new Error('Invalid cursor');
  return { ...result, cursor: (input.cursor as string | undefined) ?? null };
};
export const parseCaseSearch = (value: unknown) => {
  const input = object(value, ['search']);
  return (
    validateFields({ search: () => optionalInputText(input.search, 80) })
      .search ?? ''
  );
};
export const parseHolidayList = (value: unknown) => {
  const input = object(value, ['from', 'to']);
  const { from, to } = parseList(input);
  return { from, to };
};
export class AgendaInputPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly parse: (value: unknown) => T) {}
  transform(value: unknown): T {
    try {
      return this.parse(value);
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException({
        statusCode: 400,
        code: 'invalid_input',
        message: 'Revisa los datos de la reserva.',
      });
    }
  }
}

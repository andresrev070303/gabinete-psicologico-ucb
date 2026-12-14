import { isNullableText, isRecord, requestJson } from '../../lib/api-response';
import { validationMessages } from './agenda.validation';
import type {
  Room,
  CaseOption,
  Occupancy,
  ReservationDraft,
  ReservationDetails,
  ReservationPage,
  ReservationHistory,
  HolidayCalendar,
} from './agenda.types';
const messages = {
  room_conflict:
    'El ambiente acaba de ser reservado en ese horario. Elige otro ambiente u horario.',
  case_conflict:
    'Este caso ya tiene una reserva activa en ese horario en otro ambiente.',
  person_conflict:
    'La persona o el responsable asignado ya tiene una reserva que coincide con ese horario.',
  version_conflict:
    'La reserva cambió en otra ventana. Cierra el formulario y vuelve a abrirla para ver los datos actuales.',
  historical_reservation:
    'Esta reserva ya no permite cambios. El histórico se conserva.',
  immutable_case:
    'Para cambiar el caso, cancela esta reserva y crea una nueva.',
  invalid_reference:
    'El ambiente o caso ya no está disponible. Revisa las opciones.',
  duplicate:
    'La solicitud ya existe con otros datos. Cierra y vuelve a abrir el formulario.',
  invalid_input: 'Revisa los datos y el horario de la reserva.',
};
const options = { messages, validation: validationMessages };
const isRoom = (v: unknown): v is Room =>
  isRecord(v) && ['id', 'name', 'kind'].every((k) => typeof v[k] === 'string');
const isCase = (v: unknown): v is CaseOption =>
  isRecord(v) &&
  typeof v.id === 'string' &&
  typeof v.code === 'string' &&
  (v.patientName === undefined || typeof v.patientName === 'string');
const isOccupancy = (v: unknown): v is Occupancy =>
  isRecord(v) &&
  [
    'id',
    'bookedByAccountId',
    'bookedByName',
    'startsAt',
    'endsAt',
    'status',
  ].every((k) => typeof v[k] === 'string') &&
  isNullableText(v.roomId) &&
  isNullableText(v.roomName) &&
  typeof v.managed === 'boolean' &&
  Number.isSafeInteger(v.version) &&
  Number(v.version) > 0;
const isHistory = (v: unknown): v is ReservationHistory =>
  isRecord(v) &&
  [
    'id',
    'changedAt',
    'changedByName',
    'previousStartsAt',
    'previousEndsAt',
    'startsAt',
    'endsAt',
    'status',
  ].every((k) => typeof v[k] === 'string') &&
  isNullableText(v.roomName) &&
  isNullableText(v.previousRoomName);
export function isDetails(v: unknown): v is ReservationDetails {
  if (
    !isRecord(v) ||
    !isOccupancy(v.reservation) ||
    typeof v.canEdit !== 'boolean'
  )
    return false;
  const details = v.privateDetails;
  return (
    (details === undefined ||
      (isRecord(details) &&
        typeof details.kind === 'string' &&
        ['note', 'caseId', 'caseCode'].every((k) =>
          isNullableText(details[k]),
        ) &&
        (details.patientName === undefined ||
          isNullableText(details.patientName)))) &&
    (v.history === undefined ||
      (Array.isArray(v.history) && v.history.every(isHistory)))
  );
}
const isPage = (v: unknown): v is ReservationPage =>
  isRecord(v) &&
  Array.isArray(v.items) &&
  v.items.every(isOccupancy) &&
  isNullableText(v.nextCursor);
const isHolidayCalendar = (value: unknown): value is HolidayCalendar =>
  isRecord(value) &&
  ['available', 'stale', 'unavailable'].includes(
    String(value.nationalStatus),
  ) &&
  isNullableText(value.nationalUpdatedAt) &&
  ['available', 'stale', 'fallback', 'not_configured'].includes(
    String(value.departmentalStatus),
  ) &&
  isNullableText(value.departmentalUpdatedAt) &&
  Array.isArray(value.items) &&
  value.items.every(
    (item) =>
      isRecord(item) &&
      ['id', 'date', 'name'].every((key) => typeof item[key] === 'string') &&
      (item.scope === 'national' || item.scope === 'departmental') &&
      isNullableText(item.department),
  );
export const getHolidays = (from: string, to: string, signal: AbortSignal) =>
  requestJson(
    `agenda/holidays?${new URLSearchParams({ from, to })}`,
    signal,
    isHolidayCalendar,
  );
export const getRooms = (signal: AbortSignal) =>
  requestJson(
    'agenda/rooms',
    signal,
    (v): v is readonly Room[] => Array.isArray(v) && v.every(isRoom),
  );
export const getCases = (search: string, signal: AbortSignal) =>
  requestJson(
    'agenda/cases/search',
    signal,
    (v): v is readonly CaseOption[] => Array.isArray(v) && v.every(isCase),
    { method: 'POST', input: { search } },
  );
export async function getReservations(
  from: string,
  to: string,
  roomId: string,
  signal: AbortSignal,
): Promise<readonly Occupancy[]> {
  const result: Occupancy[] = [],
    seen = new Set<string>();
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ from, to });
    if (roomId) query.set('roomId', roomId);
    if (cursor) query.set('cursor', cursor);
    const page = await requestJson(
      `agenda/reservations?${query}`,
      signal,
      isPage,
    );
    result.push(...page.items);
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor))
      throw new Error(
        'No pudimos completar la carga del calendario. Actualiza la vista.',
      );
    if (cursor) seen.add(cursor);
  } while (cursor && !signal.aborted);
  return result;
}
export const getReservation = (id: string, signal: AbortSignal) =>
  requestJson(`agenda/reservations/${id}`, signal, isDetails);
export const saveReservation = (
  input: ReservationDraft,
  signal: AbortSignal,
  id: string,
  version?: number,
) =>
  requestJson(
    `agenda/reservations${version ? `/${id}` : ''}`,
    signal,
    isDetails,
    {
      ...options,
      method: version ? 'PATCH' : 'POST',
      input: { ...input, ...(version ? { version } : { id }) },
    },
  );
export const cancelReservation = (
  id: string,
  version: number,
  signal: AbortSignal,
) =>
  requestJson(`agenda/reservations/${id}/cancel`, signal, isDetails, {
    ...options,
    method: 'POST',
    input: { version },
  });

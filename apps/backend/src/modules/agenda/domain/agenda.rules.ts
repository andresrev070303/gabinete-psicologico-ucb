export const reservationKinds = [
  'consultation',
  'evaluation',
  'session',
  'interview',
  'practice',
  'other',
] as const;
export type ReservationKind = (typeof reservationKinds)[number];
export type AgendaIdentity = Readonly<{
  accountId: string;
  roles: readonly string[];
  permissions: readonly string[];
}>;
export type AgendaErrorCode =
  | 'forbidden'
  | 'not_found'
  | 'invalid_input'
  | 'invalid_reference'
  | 'room_conflict'
  | 'case_conflict'
  | 'person_conflict'
  | 'version_conflict'
  | 'immutable_case'
  | 'historical_reservation'
  | 'duplicate'
  | 'unavailable';
export class AgendaError extends Error {
  constructor(
    readonly code: AgendaErrorCode,
    readonly fieldErrors?: Readonly<Record<string, string>>,
  ) {
    super(code);
    this.name = 'AgendaError';
  }
}
export function canReadAgenda(
  identity: Omit<AgendaIdentity, 'accountId'> | null,
): boolean {
  return (
    !!identity &&
    identity.roles.some((role) =>
      ['director', 'psychologist', 'assistant'].includes(role),
    ) &&
    identity.permissions.includes('agenda.read')
  );
}
export function canReserve(
  identity: Omit<AgendaIdentity, 'accountId'> | null,
): boolean {
  return (
    canReadAgenda(identity) &&
    !!identity?.permissions.includes('agenda.reserve_own')
  );
}
export function canCoordinate(identity: AgendaIdentity): boolean {
  return (
    canReadAgenda(identity) &&
    identity.roles.includes('director') &&
    identity.permissions.includes('agenda.manage_all')
  );
}
export function canReadAllPatientNames(identity: AgendaIdentity): boolean {
  return (
    canReadAgenda(identity) &&
    identity.roles.includes('director') &&
    identity.permissions.includes('agenda.read_patient')
  );
}
/** Name visibility still requires an assigned-case scope in the data query. */
export function canSeePatientName(identity: AgendaIdentity): boolean {
  return (
    canReadAllPatientNames(identity) ||
    (canReserve(identity) &&
      identity.roles.some((role) =>
        ['psychologist', 'assistant'].includes(role),
      ))
  );
}
export const needsCase = (kind: ReservationKind): boolean =>
  ['consultation', 'evaluation', 'session'].includes(kind);
export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith('0000'))
    return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}
export function schedule(
  date: string,
  startTime: string,
  endTime: string,
  now: string,
) {
  const errors: Record<string, string> = {};
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz',
  }).format(new Date(now));
  const hasValidDate = validDate(date);
  if (!hasValidDate) errors.date = 'invalid_date';
  else if (date < today) errors.date = 'past_date';
  else if (new Date(`${date}T00:00:00Z`).getUTCDay() === 0)
    errors.date = 'sunday';
  const clock = /^([01]\d|2[0-3]):[0-5]\d$/u;
  if (!clock.test(startTime)) errors.startTime = 'invalid_time';
  if (!clock.test(endTime)) errors.endTime = 'invalid_time';
  if (Object.keys(errors).length && (!hasValidDate || errors.startTime || errors.endTime))
    throw new AgendaError('invalid_input', errors);
  const startsAt = new Date(`${date}T${startTime}:00-04:00`).toISOString();
  const endsAt = new Date(`${date}T${endTime}:00-04:00`).toISOString();
  if (!errors.date && Date.parse(startsAt) <= Date.parse(now))
    errors.startTime = 'past_start';
  const duration = Date.parse(endsAt) - Date.parse(startsAt);
  if (duration <= 0) errors.endTime = 'end_before_start';
  else if (duration > 120 * 60_000) errors.endTime = 'too_long';
  if (Object.keys(errors).length)
    throw new AgendaError('invalid_input', errors);
  return { startsAt, endsAt };
}
export function assertEditable(
  identity: AgendaIdentity,
  reservation: {
    bookedByAccountId: string;
    startsAt: string;
    status: string;
    managed: boolean;
  },
  now: string,
): void {
  if (
    !canReserve(identity) ||
    (!canCoordinate(identity) &&
      identity.accountId !== reservation.bookedByAccountId)
  )
    throw new AgendaError('forbidden');
  if (
    !reservation.managed ||
    Date.parse(reservation.startsAt) <= Date.parse(now) ||
    !['scheduled', 'confirmed'].includes(reservation.status)
  )
    throw new AgendaError('historical_reservation');
}

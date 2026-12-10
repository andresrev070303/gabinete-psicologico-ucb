import type { AuditContext } from '../../../infrastructure/database/audited-transaction.js';
import type {
  AgendaIdentity,
  ReservationKind,
} from '../domain/agenda.rules.js';
export type ReservationDraft = Readonly<{
  roomId: string;
  kind: ReservationKind;
  date: string;
  startTime: string;
  endTime: string;
  caseId: string | null;
  note: string | null;
}>;
export type NewReservation = ReservationDraft & Readonly<{ id: string }>;
export type ReservationChange = ReservationDraft &
  Readonly<{ version: number }>;
export type Room = Readonly<{ id: string; name: string; kind: string }>;
export type Occupancy = Readonly<{
  id: string;
  roomId: string | null;
  roomName: string | null;
  bookedByAccountId: string;
  bookedByName: string;
  startsAt: string;
  endsAt: string;
  status: string;
  version: number;
  managed: boolean;
}>;
export type PrivateReservation = Readonly<{
  kind: string;
  note: string | null;
  caseId: string | null;
  caseCode: string | null;
  patientName?: string | null;
}>;
export type ReservationHistory = Readonly<{
  id: string;
  changedAt: string;
  changedByName: string;
  previousStartsAt: string;
  previousEndsAt: string;
  startsAt: string;
  endsAt: string;
  previousRoomName: string | null;
  roomName: string | null;
  status: string;
}>;
export type ReservationDetails = Readonly<{
  reservation: Occupancy;
  canEdit: boolean;
  privateDetails?: PrivateReservation;
  history?: readonly ReservationHistory[];
}>;
export type CaseOption = Readonly<{
  id: string;
  code: string;
  patientName?: string;
}>;
export type ListQuery = Readonly<{
  from: string;
  to: string;
  roomId: string | null;
  cursor: string | null;
}>;
export type ReservationPage = Readonly<{
  items: readonly Occupancy[];
  nextCursor: string | null;
}>;
export interface AgendaUnitOfWork {
  readonly identity: AgendaIdentity;
  readonly now: string;
  rooms(): Promise<readonly Room[]>;
  cases(search: string): Promise<readonly CaseOption[]>;
  list(query: ListQuery): Promise<ReservationPage>;
  details(id: string, lock?: boolean): Promise<ReservationDetails>;
  caseId(id: string): Promise<string | null>;
  replay(input: NewReservation): Promise<ReservationDetails | null>;
  validateReferences(input: ReservationDraft): Promise<void>;
  insert(
    input: NewReservation,
    period: { startsAt: string; endsAt: string },
  ): Promise<ReservationDetails>;
  update(
    id: string,
    input: ReservationChange,
    period: { startsAt: string; endsAt: string },
  ): Promise<ReservationDetails>;
  cancel(id: string): Promise<ReservationDetails>;
}
export interface AgendaStore {
  run<T>(
    actor: AuditContext,
    mutation: boolean,
    work: (unit: AgendaUnitOfWork) => Promise<T>,
  ): Promise<T>;
}

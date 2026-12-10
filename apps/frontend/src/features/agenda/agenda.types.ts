export const reservationKinds = [
  'consultation',
  'evaluation',
  'session',
  'interview',
  'practice',
  'other',
] as const;
export type ReservationKind = (typeof reservationKinds)[number];
export type Room = Readonly<{ id: string; name: string; kind: string }>;
export type Holiday = Readonly<{
  id: string;
  date: string;
  name: string;
  scope: 'national' | 'departmental';
  department: string | null;
}>;
export type HolidayCalendar = Readonly<{
  items: readonly Holiday[];
  nationalStatus: 'available' | 'stale' | 'unavailable';
  nationalUpdatedAt: string | null;
  departmentalStatus: 'available' | 'stale' | 'fallback' | 'not_configured';
  departmentalUpdatedAt: string | null;
}>;
export type CaseOption = Readonly<{
  id: string;
  code: string;
  patientName?: string;
}>;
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
export type ReservationDraft = Readonly<{
  roomId: string;
  kind: ReservationKind;
  date: string;
  startTime: string;
  endTime: string;
  caseId: string | null;
  note: string | null;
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
  privateDetails?: Readonly<{
    kind: string;
    note: string | null;
    caseId: string | null;
    caseCode: string | null;
    patientName?: string | null;
  }>;
  history?: readonly ReservationHistory[];
}>;
export type ReservationPage = Readonly<{
  items: readonly Occupancy[];
  nextCursor: string | null;
}>;

import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { AppTransaction } from '../../../infrastructure/database/database.types.js';
import type { AgendaIdentity } from '../domain/agenda.rules.js';
import {
  AgendaError,
  canCoordinate,
  canSeePatientName,
  canReadAllPatientNames,
  canReserve,
} from '../domain/agenda.rules.js';
import type {
  AgendaUnitOfWork,
  Room,
  CaseOption,
  ListQuery,
  Occupancy,
  ReservationDetails,
  PrivateReservation,
  ReservationHistory,
  ReservationDraft,
  NewReservation,
  ReservationChange,
} from '../application/agenda.contracts.js';
import {
  occupancyColumns,
  occupancyFrom,
  eligibleCase,
  caseFrom,
  readCursor,
} from './agenda.queries.js';
export class PostgresAgendaUnitOfWork implements AgendaUnitOfWork {
  constructor(
    private readonly tx: AppTransaction,
    readonly identity: AgendaIdentity,
    readonly now: string,
  ) {}
  async rooms(): Promise<readonly Room[]> {
    return (
      await this.tx.execute<Room>(
        sql`SELECT id,name,kind FROM agenda.room WHERE active AND bookable ORDER BY name COLLATE pg_catalog."es-x-icu",id`,
      )
    ).rows;
  }
  async cases(search: string): Promise<readonly CaseOption[]> {
    if (!canReserve(this.identity)) throw new AgendaError('forbidden');
    const names = canSeePatientName(this.identity);
    if (names)
      await this.tx.execute(sql`SELECT agenda.record_patient_lookup(NULL)`);
    return (
      await this.tx
        .execute<CaseOption>(sql`SELECT c.id,c.case_number AS code ${names ? sql`,concat_ws(' ',patient.given_names,patient.family_names) AS "patientName"` : sql``} FROM ${caseFrom} WHERE ${eligibleCase(this.identity)}
      AND (strpos(lower(c.case_number),lower(${search}::text))>0 ${names ? sql`OR strpos(lower(concat_ws(' ',patient.given_names,patient.family_names)),lower(${search}::text))>0` : sql``})
      ORDER BY ${names ? sql`lower(concat_ws(' ',patient.given_names,patient.family_names)) COLLATE pg_catalog."es-x-icu",` : sql``} c.case_number,c.id LIMIT 50`)
    ).rows;
  }
  async list(query: ListQuery) {
    const cursor = readCursor(query.cursor);
    const rows = (
      await this.tx
        .execute<Occupancy>(sql`SELECT ${occupancyColumns} FROM ${occupancyFrom}
      WHERE a.room_id IS NOT NULL AND a.starts_at < (${query.to}::date+1)::timestamp AT TIME ZONE 'America/La_Paz' AND a.ends_at > ${query.from}::date::timestamp AT TIME ZONE 'America/La_Paz'
      ${query.roomId ? sql`AND a.room_id=${query.roomId}::uuid` : sql``}
      ${cursor ? sql`AND (a.starts_at,a.id)>(${cursor.startsAt}::timestamptz,${cursor.id}::uuid)` : sql``}
      ORDER BY a.starts_at,a.id LIMIT 201`)
    ).rows;
    const items = rows.slice(0, 200),
      last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > 200 && last
          ? Buffer.from(
              JSON.stringify({ startsAt: last.startsAt, id: last.id }),
            ).toString('base64url')
          : null,
    };
  }
  async details(id: string, lock = false): Promise<ReservationDetails> {
    if (lock)
      await this.tx.execute(
        sql`SELECT id FROM agenda.appointment WHERE id=${id}::uuid FOR UPDATE`,
      );
    const reservation = (
      await this.tx.execute<Occupancy>(
        sql`SELECT ${occupancyColumns} FROM ${occupancyFrom} WHERE a.id=${id}::uuid AND a.room_id IS NOT NULL`,
      )
    ).rows[0];
    if (!reservation) throw new AgendaError('not_found');
    const privateAccess =
      this.identity.accountId === reservation.bookedByAccountId ||
      canCoordinate(this.identity);
    const canEdit =
      privateAccess &&
      canReserve(this.identity) &&
      reservation.managed &&
      ['scheduled', 'confirmed'].includes(reservation.status) &&
      Date.parse(reservation.startsAt) > Date.parse(this.now);
    if (!privateAccess) return { reservation, canEdit: false };
    const showName = canSeePatientName(this.identity);
    const scope = canReadAllPatientNames(this.identity)
      ? sql`true`
      : sql`EXISTS(SELECT 1 FROM care.case_assignment assignment WHERE assignment.case_id=a.case_id AND assignment.account_id=${this.identity.accountId}::uuid AND assignment.released_at IS NULL)`;
    const privateDetails = (
      await this.tx
        .execute<PrivateReservation>(sql`SELECT a.appointment_kind AS kind,a.operational_note AS note,
      CASE WHEN ${scope} THEN a.case_id ELSE NULL END AS "caseId",CASE WHEN ${scope} THEN c.case_number ELSE NULL END AS "caseCode"
      ${showName ? sql`,CASE WHEN ${scope} AND c.id IS NOT NULL THEN concat_ws(' ',patient.given_names,patient.family_names) ELSE NULL END AS "patientName"` : sql``}
      FROM agenda.appointment a LEFT JOIN care.case_file c ON c.id=a.case_id ${showName ? sql`LEFT JOIN core.person patient ON patient.id=c.person_id` : sql``} WHERE a.id=${id}::uuid`)
    ).rows[0];
    if (privateDetails?.patientName)
      await this.tx.execute(
        sql`SELECT agenda.record_patient_lookup(${id}::uuid)`,
      );
    const history = (
      await this.tx.execute<ReservationHistory>(
        sql`SELECT h.id,h.changed_at::text AS "changedAt",concat_ws(' ',p.given_names,p.family_names) AS "changedByName",h.previous_starts_at::text AS "previousStartsAt",h.previous_ends_at::text AS "previousEndsAt",h.new_starts_at::text AS "startsAt",h.new_ends_at::text AS "endsAt",previous.name AS "previousRoomName",next.name AS "roomName",h.new_status AS status FROM agenda.appointment_history h JOIN iam.account actor ON actor.id=h.changed_by_account_id JOIN core.person p ON p.id=actor.person_id LEFT JOIN agenda.room previous ON previous.id=h.previous_room_id LEFT JOIN agenda.room next ON next.id=h.new_room_id WHERE h.appointment_id=${id}::uuid ORDER BY h.changed_at DESC,h.event_no DESC LIMIT 100`,
      )
    ).rows;
    return { reservation, canEdit, privateDetails, history };
  }
  async caseId(id: string): Promise<string | null> {
    return (
      (
        await this.tx.execute<{ caseId: string | null }>(
          sql`SELECT case_id AS "caseId" FROM agenda.appointment WHERE id=${id}::uuid`,
        )
      ).rows[0]?.caseId ?? null
    );
  }
  private fingerprint(input: NewReservation): string {
    return createHash('sha256')
      .update(JSON.stringify({ ...input, actor: this.identity.accountId }))
      .digest('hex');
  }
  async replay(input: NewReservation): Promise<ReservationDetails | null> {
    await this.tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`agenda:${input.id}`},0))`,
    );
    const existing = (
      await this.tx.execute<{ fingerprint: string | null; owner: string }>(
        sql`SELECT request_fingerprint AS fingerprint,booked_by_account_id AS owner FROM agenda.appointment WHERE id=${input.id}::uuid`,
      )
    ).rows[0];
    if (!existing) return null;
    if (
      existing.owner !== this.identity.accountId ||
      existing.fingerprint !== this.fingerprint(input)
    )
      throw new AgendaError('duplicate');
    return this.details(input.id);
  }
  async validateReferences(input: ReservationDraft): Promise<void> {
    const field = (
      await this.tx.execute<{ field: string | null }>(
        sql`SELECT agenda.lock_booking_references(${input.roomId}::uuid,${input.caseId}::uuid) AS field`,
      )
    ).rows[0]?.field;
    if (field)
      throw new AgendaError('invalid_reference', {
        [field]: 'invalid_reference',
      });
  }
  async insert(
    input: NewReservation,
    period: { startsAt: string; endsAt: string },
  ): Promise<ReservationDetails> {
    const assigned = input.caseId
      ? (
          await this.tx.execute<{ accountId: string }>(
            sql`SELECT account_id AS "accountId" FROM care.case_assignment WHERE case_id=${input.caseId}::uuid AND assignment_kind='responsible' AND released_at IS NULL LIMIT 1`,
          )
        ).rows[0]?.accountId ?? null
      : null;
    const professional =
      assigned ??
      (this.identity.roles.includes('psychologist')
        ? this.identity.accountId
        : null);
    await this.tx
      .execute(sql`INSERT INTO agenda.appointment(id,room_id,case_id,appointment_kind,starts_at,ends_at,booked_by_account_id,professional_account_id,is_room_reservation,operational_note,request_fingerprint)
      VALUES(${input.id}::uuid,${input.roomId}::uuid,${input.caseId}::uuid,${input.kind},${period.startsAt}::timestamptz,${period.endsAt}::timestamptz,${this.identity.accountId}::uuid,${professional}::uuid,true,${input.note},${this.fingerprint(input)})`);
    return this.details(input.id);
  }
  async update(
    id: string,
    input: ReservationChange,
    period: { startsAt: string; endsAt: string },
  ): Promise<ReservationDetails> {
    const changed = await this.tx.execute(
      sql`UPDATE agenda.appointment SET room_id=${input.roomId}::uuid,appointment_kind=${input.kind},operational_note=${input.note},starts_at=${period.startsAt}::timestamptz,ends_at=${period.endsAt}::timestamptz,change_reason='Room reservation rescheduled or updated' WHERE id=${id}::uuid AND version_no=${input.version} RETURNING id`,
    );
    if (!changed.rows.length) throw new AgendaError('version_conflict');
    return this.details(id);
  }
  async cancel(id: string): Promise<ReservationDetails> {
    await this.tx.execute(
      sql`UPDATE agenda.appointment SET appointment_status='cancelled',cancellation_reason='Cancelled through shared room calendar',change_reason='Room reservation cancelled' WHERE id=${id}::uuid`,
    );
    return this.details(id);
  }
}

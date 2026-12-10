import { sql } from 'drizzle-orm';
import type { AgendaIdentity } from '../domain/agenda.rules.js';
import { AgendaError, canCoordinate } from '../domain/agenda.rules.js';
export const occupancyColumns = sql`a.id,a.room_id AS "roomId",r.name AS "roomName",a.booked_by_account_id AS "bookedByAccountId",concat_ws(' ',p.given_names,p.family_names) AS "bookedByName",a.starts_at::text AS "startsAt",a.ends_at::text AS "endsAt",a.appointment_status AS status,a.version_no AS version,a.is_room_reservation AS managed`;
export const occupancyFrom = sql`agenda.appointment a LEFT JOIN agenda.room r ON r.id=a.room_id JOIN iam.account booker ON booker.id=a.booked_by_account_id JOIN core.person p ON p.id=booker.person_id`;
export const eligibleCase = (identity: AgendaIdentity) =>
  sql`c.closed_at IS NULL AND patient.active AND state.active AND NOT state.is_terminal AND ${canCoordinate(identity) ? sql`true` : sql`EXISTS(SELECT 1 FROM care.case_assignment assignment WHERE assignment.case_id=c.id AND assignment.account_id=${identity.accountId}::uuid AND assignment.released_at IS NULL)`}`;
export const caseFrom = sql`care.case_file c JOIN core.person patient ON patient.id=c.person_id JOIN care.case_state state ON state.id=c.current_state_id`;
export function readCursor(
  value: string | null,
): { startsAt: string; id: string } | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(value, 'base64url').toString(),
    );
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !('startsAt' in parsed) ||
      !('id' in parsed) ||
      typeof parsed.startsAt !== 'string' ||
      !Number.isFinite(Date.parse(parsed.startsAt)) ||
      typeof parsed.id !== 'string' ||
      !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(parsed.id)
    )
      throw Error();
    return { startsAt: parsed.startsAt, id: parsed.id };
  } catch {
    throw new AgendaError('invalid_input');
  }
}

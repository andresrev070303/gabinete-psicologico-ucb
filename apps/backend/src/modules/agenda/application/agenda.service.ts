import type { AuditContext } from '../../../infrastructure/database/audited-transaction.js';
import type {
  AgendaStore,
  NewReservation,
  ReservationChange,
  ListQuery,
} from './agenda.contracts.js';
import {
  AgendaError,
  assertEditable,
  schedule,
} from '../domain/agenda.rules.js';
export class AgendaService {
  constructor(private readonly store: AgendaStore) {}
  rooms(actor: AuditContext) {
    return this.store.run(actor, false, (unit) => unit.rooms());
  }
  cases(actor: AuditContext, search: string) {
    return this.store.run(actor, false, (unit) => unit.cases(search));
  }
  list(actor: AuditContext, query: ListQuery) {
    return this.store.run(actor, false, (unit) => unit.list(query));
  }
  details(actor: AuditContext, id: string) {
    return this.store.run(actor, false, (unit) => unit.details(id));
  }
  create(actor: AuditContext, input: NewReservation) {
    return this.store.run(actor, true, async (unit) => {
      // A lost response may be retried after the original start time has passed.
      const previous = await unit.replay(input);
      if (previous) return previous;
      const period = schedule(
        input.date,
        input.startTime,
        input.endTime,
        unit.now,
      );
      await unit.validateReferences(input);
      return unit.insert(input, period);
    });
  }
  update(actor: AuditContext, id: string, input: ReservationChange) {
    return this.store.run(actor, true, async (unit) => {
      const { reservation } = await unit.details(id, true);
      assertEditable(unit.identity, reservation, unit.now);
      if (reservation.version !== input.version)
        throw new AgendaError('version_conflict');
      if ((await unit.caseId(id)) !== input.caseId)
        throw new AgendaError('immutable_case', { caseId: 'immutable_case' });
      const period = schedule(
        input.date,
        input.startTime,
        input.endTime,
        unit.now,
      );
      await unit.validateReferences(input);
      return unit.update(id, input, period);
    });
  }
  cancel(actor: AuditContext, id: string, version: number) {
    return this.store.run(actor, true, async (unit) => {
      const { reservation } = await unit.details(id, true);
      // Repeated cancellation is harmless, but never grants access to another owner.
      if (reservation.status === 'cancelled') {
        assertEditable(
          unit.identity,
          { ...reservation, status: 'scheduled' },
          unit.now,
        );
        return unit.details(id);
      }
      assertEditable(unit.identity, reservation, unit.now);
      if (reservation.version !== version)
        throw new AgendaError('version_conflict');
      return unit.cancel(id);
    });
  }
}

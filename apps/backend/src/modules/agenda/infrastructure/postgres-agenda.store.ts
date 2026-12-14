import { IdentityTransactions } from '../../identity/infrastructure/identity-transactions.js';
import { IdentityOperationError } from '../../identity/application/account-management.contracts.js';
import type { AuditContext } from '../../../infrastructure/database/audited-transaction.js';
import type {
  AgendaStore,
  AgendaUnitOfWork,
} from '../application/agenda.contracts.js';
import {
  AgendaError,
  canReadAgenda,
  canReserve,
} from '../domain/agenda.rules.js';
import { PostgresAgendaUnitOfWork } from './postgres-agenda.unit-of-work.js';
export class PostgresAgendaStore implements AgendaStore {
  constructor(private readonly access: IdentityTransactions) {}
  async run<T>(
    actor: AuditContext,
    mutation: boolean,
    work: (unit: AgendaUnitOfWork) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.access.runVerified(
        actor,
        { mutation, governance: false, recent: false },
        (tx, state) => {
          const identity = {
            accountId: actor.accountId,
            roles: state.roles,
            permissions: state.permissions,
          };
          if (!(mutation ? canReserve(identity) : canReadAgenda(identity)))
            throw new AgendaError('forbidden');
          return work(
            new PostgresAgendaUnitOfWork(tx, identity, state.checkedAt),
          );
        },
      );
    } catch (error) {
      if (error instanceof AgendaError) throw error;
      if (error instanceof IdentityOperationError)
        throw new AgendaError(
          error.kind === 'forbidden' ? 'forbidden' : 'unavailable',
        );
      let cause: unknown = error;
      for (
        let depth = 0;
        depth < 6 && cause && typeof cause === 'object';
        depth++
      ) {
        if ('code' in cause) {
          if (cause.code === '23P01')
            throw new AgendaError(
              'constraint' in cause && cause.constraint === 'room_no_overlap'
                ? 'room_conflict'
                : 'constraint' in cause &&
                    cause.constraint === 'reservation_case_no_overlap'
                  ? 'case_conflict'
                  : 'person_conflict',
            );
          if (cause.code === '23505') throw new AgendaError('duplicate');
          if (cause.code === '23503')
            throw new AgendaError('invalid_reference');
          if (cause.code === '23514') throw new AgendaError('invalid_input');
          if (cause.code === '40001' || cause.code === '40P01')
            throw new AgendaError('version_conflict');
        }
        cause = 'cause' in cause ? cause.cause : null;
      }
      throw new AgendaError('unavailable');
    }
  }
}

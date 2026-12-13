import { IdentityTransactions } from '../../identity/infrastructure/identity-transactions.js';
import { IdentityOperationError } from '../../identity/application/account-management.contracts.js';
import type { AuditContext } from '../../../infrastructure/database/audited-transaction.js';
import type { AppTransaction } from '../../../infrastructure/database/database.types.js';
import type { CaseIntakeStore, CaseIntakeUnitOfWork } from '../application/case-intake.contracts.js';
import { CaseIntakeError } from '../domain/case-intake.rules.js';
import { PostgresCaseIntakeUnitOfWork } from './postgres-case-intake.unit-of-work.js';

export class PostgresCaseIntakeStore implements CaseIntakeStore {
  constructor(private readonly access: IdentityTransactions) {}

  async run<T>(
    actor: AuditContext,
    mutation: boolean,
    work: (unit: CaseIntakeUnitOfWork) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.access.runVerified(
        actor,
        {
          permission: 'cases.intake.manage',
          mutation,
          governance: false,
          recent: false,
        },
        async (tx: AppTransaction) => work(new PostgresCaseIntakeUnitOfWork(tx, actor.accountId)),
      );
    } catch (error) {
      if (error instanceof CaseIntakeError) throw error;
      if (error instanceof IdentityOperationError)
        throw new CaseIntakeError(error.kind === 'forbidden' ? 'forbidden' : 'unavailable');
      let cause: unknown = error;
      for (let depth = 0; depth < 6 && cause && typeof cause === 'object'; depth++) {
        if ('code' in cause) {
          if (cause.code === '23505' && 'constraint' in cause && cause.constraint === 'person_identity_document_uq')
            throw new CaseIntakeError('identity_document_conflict', { identityDocNumber: 'duplicate' });
          if (cause.code === '23505') throw new CaseIntakeError('invalid_input');
          if (cause.code === '23503' || cause.code === '23514')
            throw new CaseIntakeError('invalid_input');
          if (cause.code === '40001' || cause.code === '40P01')
            throw new CaseIntakeError('unavailable');
        }
        cause = 'cause' in cause ? cause.cause : null;
      }
      throw new CaseIntakeError('unavailable');
    }
  }
}

import type { AuditContext } from '../../../infrastructure/database/audited-transaction.js';
import type {
  CaseIntakeOptions,
  CaseIntakeStore,
  CaseSummary,
  CaseWorkflowView,
  CreateCaseInput,
  PersonSearchResult,
  UpdateCaseInput,
} from './case-intake.contracts.js';

export class CaseIntakeService {
  constructor(private readonly store: CaseIntakeStore) {}

  options(actor: AuditContext): Promise<CaseIntakeOptions> {
    return this.store.run(actor, { operation: 'intake', mutation: false }, (unit) => unit.options());
  }

  list(actor: AuditContext): Promise<readonly CaseSummary[]> {
    return this.store.run(actor, { operation: 'read', mutation: false }, (unit) => unit.list());
  }

  searchPeople(actor: AuditContext, search: string): Promise<readonly PersonSearchResult[]> {
    return this.store.run(actor, { operation: 'intake', mutation: false }, (unit) => unit.searchPeople(search));
  }

  create(actor: AuditContext, input: CreateCaseInput): Promise<CaseWorkflowView> {
    return this.store.run(actor, { operation: 'intake', mutation: true }, (unit) => unit.create(input));
  }

  update(actor: AuditContext, caseId: string, input: UpdateCaseInput): Promise<CaseWorkflowView> {
    return this.store.run(actor, { operation: 'edit', mutation: true }, (unit) => unit.update(caseId, input));
  }

  detail(actor: AuditContext, caseId: string): Promise<CaseWorkflowView> {
    return this.store.run(actor, { operation: 'read', mutation: false }, (unit) => unit.detail(caseId));
  }
}

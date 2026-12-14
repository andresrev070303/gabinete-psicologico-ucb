import { describe, expect, it, vi } from 'vitest';
import type { AuditContext } from '../../../infrastructure/database/audited-transaction.js';
import type {
  CaseIntakeStore,
  CaseIntakeUnitOfWork,
  CreateCaseInput,
} from './case-intake.contracts.js';
import { CaseIntakeService } from './case-intake.service.js';

const actor: AuditContext = {
  accountId: '10000000-0000-4000-8000-000000000001',
  sessionId: '10000000-0000-4000-8000-000000000002',
  requestId: '10000000-0000-4000-8000-000000000003',
};

describe('CaseIntakeService', () => {
  it('routes read and write operations with the expected transaction mutation flag', async () => {
    const searchPeople = vi.fn().mockResolvedValue([]);
    const detail = vi.fn().mockResolvedValue({ id: 'case-1' });
    const unit: CaseIntakeUnitOfWork = {
      options: vi.fn().mockResolvedValue({
        affiliationKinds: [],
        sexValues: [],
        sourceChannels: [],
        origins: [],
        occupations: [],
        programs: [],
        professionals: [],
      }),
      list: vi.fn().mockResolvedValue([]),
      searchPeople,
      create: vi.fn().mockResolvedValue({ id: 'case-1' }),
      detail,
    };

    const run = vi.fn(
      async <T>(
        _actor: AuditContext,
        _mutation: boolean,
        work: (uow: CaseIntakeUnitOfWork) => Promise<T>,
      ) => work(unit),
    );
    const store: CaseIntakeStore = { run };
    const service = new CaseIntakeService(store);

    await service.options(actor);
    await service.list(actor);
    await service.searchPeople(actor, '7654');
    await service.detail(actor, 'case-1');
    await service.create(actor, {} as CreateCaseInput);

    expect(run).toHaveBeenNthCalledWith(1, actor, false, expect.any(Function));
    expect(run).toHaveBeenNthCalledWith(2, actor, false, expect.any(Function));
    expect(run).toHaveBeenNthCalledWith(3, actor, false, expect.any(Function));
    expect(run).toHaveBeenNthCalledWith(4, actor, false, expect.any(Function));
    expect(run).toHaveBeenNthCalledWith(5, actor, true, expect.any(Function));
    expect(searchPeople).toHaveBeenCalledWith('7654');
    expect(detail).toHaveBeenCalledWith('case-1');
  });
});

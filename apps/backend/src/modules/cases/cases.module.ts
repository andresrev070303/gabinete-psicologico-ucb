import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { IdentityTransactions } from '../identity/infrastructure/identity-transactions.js';
import { CaseIntakeService } from './application/case-intake.service.js';
import { PostgresCaseIntakeStore } from './infrastructure/postgres-case-intake.store.js';
import { CaseIntakeController } from './presentation/case-intake.controller.js';
import { CaseIntakeAccessPolicy } from './presentation/case-intake-access.policy.js';

@Module({
  imports: [IdentityModule],
  controllers: [CaseIntakeController],
  providers: [
    CaseIntakeAccessPolicy,
    {
      provide: PostgresCaseIntakeStore,
      inject: [IdentityTransactions],
      useFactory: (access: IdentityTransactions) => new PostgresCaseIntakeStore(access),
    },
    {
      provide: CaseIntakeService,
      inject: [PostgresCaseIntakeStore],
      useFactory: (store: PostgresCaseIntakeStore) => new CaseIntakeService(store),
    },
  ],
})
export class CasesModule {}

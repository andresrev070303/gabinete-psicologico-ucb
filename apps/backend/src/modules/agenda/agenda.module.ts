import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IdentityModule } from '../identity/identity.module.js';
import { IdentityTransactions } from '../identity/infrastructure/identity-transactions.js';
import { AgendaService } from './application/agenda.service.js';
import { PostgresAgendaStore } from './infrastructure/postgres-agenda.store.js';
import { AgendaAccessPolicy } from './presentation/agenda-access.policy.js';
import { AgendaController } from './presentation/agenda.controller.js';
import { HolidayService } from './application/holiday.service.js';
import { GoogleHolidaySource } from './infrastructure/google-holiday-source.js';
import { CalendarificHolidaySource } from './infrastructure/calendarific-holiday-source.js';
@Module({
  imports: [IdentityModule],
  controllers: [AgendaController],
  providers: [
    AgendaAccessPolicy,
    {
      provide: GoogleHolidaySource,
      useFactory: () => new GoogleHolidaySource(),
    },
    {
      provide: CalendarificHolidaySource,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new CalendarificHolidaySource(
          config.get<string>('CALENDARIFIC_API_KEY'),
        ),
    },
    {
      provide: PostgresAgendaStore,
      inject: [IdentityTransactions],
      useFactory: (access: IdentityTransactions) =>
        new PostgresAgendaStore(access),
    },
    {
      provide: HolidayService,
      inject: [
        PostgresAgendaStore,
        GoogleHolidaySource,
        CalendarificHolidaySource,
      ],
      useFactory: (
        store: PostgresAgendaStore,
        source: GoogleHolidaySource,
        departments: CalendarificHolidaySource,
      ) => new HolidayService(store, source, departments),
    },
    {
      provide: AgendaService,
      inject: [PostgresAgendaStore],
      useFactory: (store: PostgresAgendaStore) => new AgendaService(store),
    },
  ],
})
export class AgendaModule {}

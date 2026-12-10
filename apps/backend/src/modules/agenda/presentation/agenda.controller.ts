import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  HttpCode,
  UseFilters,
} from '@nestjs/common';
import { CurrentUser, CurrentSession } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Request } from 'express';
import type {
  PublicIdentity,
  PublicSession,
} from '../../identity/application/authentication.contracts.js';
import { identityActor } from '../../identity/presentation/identity-actor.js';
import { AgendaService } from '../application/agenda.service.js';
import { HolidayService } from '../application/holiday.service.js';
import type { HolidayQuery } from '../application/holiday.service.js';
import type {
  NewReservation,
  ReservationChange,
  ListQuery,
} from '../application/agenda.contracts.js';
import { AgendaAccessPolicy } from './agenda-access.policy.js';
import { AgendaExceptionFilter } from './agenda-exception.filter.js';
import {
  AgendaInputPipe,
  parseList,
  parseNewReservation,
  parseReservationChange,
  parseCancellation,
  parseCaseSearch,
  parseHolidayList,
} from './agenda.inputs.js';
@Controller('agenda')
@UseFilters(AgendaExceptionFilter)
export class AgendaController {
  constructor(
    private readonly service: AgendaService,
    private readonly holidays: HolidayService,
  ) {}
  @Get('holidays')
  @Can(AgendaAccessPolicy, 'read')
  holidayList(
    @CurrentUser() user: PublicIdentity,
    @CurrentSession() session: PublicSession,
    @Req() req: Request,
    @Query(new AgendaInputPipe(parseHolidayList)) query: HolidayQuery,
  ) {
    return this.holidays.list(identityActor(user, session, req), query);
  }
  @Get('rooms')
  @Can(AgendaAccessPolicy, 'read')
  rooms(
    @CurrentUser() user: PublicIdentity,
    @CurrentSession() session: PublicSession,
    @Req() req: Request,
  ) {
    return this.service.rooms(identityActor(user, session, req));
  }
  @Post('cases/search')
  @HttpCode(200)
  @Can(AgendaAccessPolicy, 'reserve')
  cases(
    @CurrentUser() user: PublicIdentity,
    @CurrentSession() session: PublicSession,
    @Req() req: Request,
    @Body(new AgendaInputPipe(parseCaseSearch)) search: string,
  ) {
    return this.service.cases(identityActor(user, session, req), search);
  }
  @Get('reservations')
  @Can(AgendaAccessPolicy, 'read')
  list(
    @CurrentUser() user: PublicIdentity,
    @CurrentSession() session: PublicSession,
    @Req() req: Request,
    @Query(new AgendaInputPipe(parseList)) query: ListQuery,
  ) {
    return this.service.list(identityActor(user, session, req), query);
  }
  @Post('reservations')
  @Can(AgendaAccessPolicy, 'reserve')
  create(
    @CurrentUser() user: PublicIdentity,
    @CurrentSession() session: PublicSession,
    @Req() req: Request,
    @Body(new AgendaInputPipe(parseNewReservation)) input: NewReservation,
  ) {
    return this.service.create(identityActor(user, session, req), input);
  }
  @Get('reservations/:id')
  @Can(AgendaAccessPolicy, 'read')
  details(
    @CurrentUser() user: PublicIdentity,
    @CurrentSession() session: PublicSession,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.details(identityActor(user, session, req), id);
  }
  @Patch('reservations/:id')
  @Can(AgendaAccessPolicy, 'reserve')
  update(
    @CurrentUser() user: PublicIdentity,
    @CurrentSession() session: PublicSession,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new AgendaInputPipe(parseReservationChange)) input: ReservationChange,
  ) {
    return this.service.update(identityActor(user, session, req), id, input);
  }
  @Post('reservations/:id/cancel')
  @HttpCode(200)
  @Can(AgendaAccessPolicy, 'reserve')
  cancel(
    @CurrentUser() user: PublicIdentity,
    @CurrentSession() session: PublicSession,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new AgendaInputPipe(parseCancellation)) input: { version: number },
  ) {
    return this.service.cancel(
      identityActor(user, session, req),
      id,
      input.version,
    );
  }
}

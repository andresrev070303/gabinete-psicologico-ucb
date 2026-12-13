import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, UseFilters } from '@nestjs/common';
import { CurrentSession, CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Request } from 'express';
import type { PublicIdentity, PublicSession } from '../../identity/application/authentication.contracts.js';
import { identityActor } from '../../identity/presentation/identity-actor.js';
import { CaseIntakeService } from '../application/case-intake.service.js';
import { CaseIntakeAccessPolicy } from './case-intake-access.policy.js';
import { CaseIntakeExceptionFilter } from './case-intake-exception.filter.js';
import { CaseIntakeInputPipe, parseCreateCase, parsePersonSearch } from './case-intake.inputs.js';

@Controller('cases')
@UseFilters(CaseIntakeExceptionFilter)
export class CaseIntakeController {
  constructor(private readonly service: CaseIntakeService) {}

  @Get('intake/options')
  @Can(CaseIntakeAccessPolicy, 'manage')
  options(
    @CurrentUser() user: PublicIdentity,
    @CurrentSession() session: PublicSession,
    @Req() req: Request,
  ) {
    return this.service.options(identityActor(user, session, req));
  }

  @Get()
  @Can(CaseIntakeAccessPolicy, 'manage')
  list(
    @CurrentUser() user: PublicIdentity,
    @CurrentSession() session: PublicSession,
    @Req() req: Request,
  ) {
    return this.service.list(identityActor(user, session, req));
  }

  @Post('intake/people/search')
  @HttpCode(200)
  @Can(CaseIntakeAccessPolicy, 'manage')
  searchPeople(
    @CurrentUser() user: PublicIdentity,
    @CurrentSession() session: PublicSession,
    @Req() req: Request,
    @Body(new CaseIntakeInputPipe(parsePersonSearch)) search: string,
  ) {
    return this.service.searchPeople(identityActor(user, session, req), search);
  }

  @Post()
  @Can(CaseIntakeAccessPolicy, 'manage')
  create(
    @CurrentUser() user: PublicIdentity,
    @CurrentSession() session: PublicSession,
    @Req() req: Request,
    @Body(new CaseIntakeInputPipe(parseCreateCase)) input: ReturnType<typeof parseCreateCase>,
  ) {
    return this.service.create(identityActor(user, session, req), input);
  }

  @Get(':id/workflow')
  @Can(CaseIntakeAccessPolicy, 'manage')
  detail(
    @CurrentUser() user: PublicIdentity,
    @CurrentSession() session: PublicSession,
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.detail(identityActor(user, session, req), id);
  }
}

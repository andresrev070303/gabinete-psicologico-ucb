import { Catch, Logger } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import type { Request, Response } from 'express';
import { CaseIntakeError } from '../domain/case-intake.rules.js';
import { requestId } from '../../identity/presentation/session-cookie.js';

@Catch(CaseIntakeError)
export class CaseIntakeExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(CaseIntakeExceptionFilter.name);

  catch(error: CaseIntakeError, host: ArgumentsHost) {
    const statuses = {
      forbidden: 403,
      not_found: 404,
      invalid_input: 400,
      identity_document_conflict: 409,
      open_case_exists: 409,
      case_not_linkable: 409,
      case_outside_scope: 409,
      invalid_responsible: 409,
      version_conflict: 409,
      unavailable: 503,
    };
    const response = host.switchToHttp().getResponse<Response>();
    const request = host.switchToHttp().getRequest<Request>();
    const reference = requestId(request);
    this.logger.warn({ event: 'case_intake_rejected', operation: request.method, requestId: reference, outcome: error.code });
    if (error.code === 'unavailable') response.setHeader('Retry-After', '1');
    response.status(statuses[error.code]).json({
      statusCode: statuses[error.code],
      code: error.code,
      message: error.code,
      requestId: reference,
      ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
      ...(error.openCases ? { openCases: error.openCases } : {}),
    });
  }
}

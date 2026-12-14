import { Catch, Logger } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import type { Response, Request } from 'express';
import { requestId } from '../../identity/presentation/session-cookie.js';
import { AgendaError } from '../domain/agenda.rules.js';
@Catch(AgendaError)
export class AgendaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(AgendaExceptionFilter.name);
  catch(error: AgendaError, host: ArgumentsHost) {
    const statuses = {
      forbidden: 403,
      not_found: 404,
      invalid_input: 400,
      invalid_reference: 409,
      room_conflict: 409,
      case_conflict: 409,
      person_conflict: 409,
      version_conflict: 409,
      immutable_case: 409,
      historical_reservation: 409,
      duplicate: 409,
      unavailable: 503,
    };
    const status = statuses[error.code];
    const response = host.switchToHttp().getResponse<Response>();
    const request = host.switchToHttp().getRequest<Request>();
    const reference = requestId(request);
    this.logger.warn({
      event: 'agenda_operation_rejected',
      operation: request.method,
      requestId: reference,
      outcome: error.code,
    });
    if (status === 503) response.setHeader('Retry-After', '1');
    response.status(status).json({
      statusCode: status,
      code: error.code,
      message: error.code,
      requestId: reference,
      ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
    });
  }
}

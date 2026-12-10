import { Policy } from '@nestjs/authorization';
import type { PublicIdentity } from '../../identity/application/authentication.contracts.js';
import { canReadAgenda, canReserve } from '../domain/agenda.rules.js';
@Policy()
export class AgendaAccessPolicy {
  read(user: PublicIdentity | null) {
    return canReadAgenda(user);
  }
  reserve(user: PublicIdentity | null) {
    return canReserve(user);
  }
}

import { Policy } from '@nestjs/authorization';
import type { PublicIdentity } from '../../identity/application/authentication.contracts.js';
import {
  canEditCases,
  canIntakeCases,
  canReadCases,
} from '../domain/case-intake.rules.js';

@Policy()
export class CaseIntakeAccessPolicy {
  read(user: PublicIdentity | null) {
    return canReadCases(user);
  }

  manage(user: PublicIdentity | null) {
    return canIntakeCases(user);
  }

  edit(user: PublicIdentity | null) {
    return canEditCases(user);
  }
}

import { Policy } from '@nestjs/authorization';
import type { PublicIdentity } from '../../identity/application/authentication.contracts.js';

@Policy()
export class CaseIntakeAccessPolicy {
  manage(user: PublicIdentity | null) {
    return Boolean(
      user?.permissions.includes('cases.intake.manage') &&
      user.roles.some((role) => ['director', 'assistant', 'psychologist'].includes(role)),
    );
  }
}

import type { AuthenticatedIdentity } from '../auth/auth.types';

type Identity = AuthenticatedIdentity['identity'];

export function canReadCases(identity: Identity): boolean {
  return (
    identity.roles.some((role) =>
      ['director', 'psychologist', 'assistant'].includes(role),
    ) &&
    (identity.permissions.includes('cases.read') ||
      identity.permissions.includes('cases.intake.manage'))
  );
}

export function canIntakeCases(identity: Identity): boolean {
  return (
    identity.roles.some((role) =>
      ['director', 'psychologist'].includes(role),
    ) && identity.permissions.includes('cases.intake.manage')
  );
}

export function canEditCases(identity: Identity): boolean {
  return (
    identity.roles.includes('director') &&
    identity.permissions.includes('cases.manage')
  );
}

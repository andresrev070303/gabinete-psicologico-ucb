type Identity = Readonly<{
  roles: readonly string[];
  permissions: readonly string[];
}>;
export const canReadAgenda = (identity: Identity): boolean =>
  identity.roles.some((role) =>
    ['director', 'psychologist', 'assistant'].includes(role),
  ) && identity.permissions.includes('agenda.read');
export const canReserve = (identity: Identity): boolean =>
  canReadAgenda(identity) &&
  identity.permissions.includes('agenda.reserve_own');

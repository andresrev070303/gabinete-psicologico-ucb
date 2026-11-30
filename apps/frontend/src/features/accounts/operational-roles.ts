import type { OperationalRole } from './accounts.types';
export const operationalRoles: readonly OperationalRole[] = [
  'psychologist',
  'assistant',
  'degree_student',
];
export function selectedRoles(data: FormData): OperationalRole[] {
  const role = operationalRoles.find((role) => data.get('roleCodes') === role);
  return role ? [role] : [];
}

export const affiliationKinds = [
  'student',
  'teacher',
  'staff',
  'alumni',
  'older_adult',
  'external',
  'intern',
  'other',
] as const;

export const sexValues = [
  'female',
  'male',
  'not_disclosed',
] as const;

export const sourceChannels = [
  'institutional_email',
  'online_form',
  'qr_form',
  'in_person',
  'phone',
  'other',
] as const;

export type CaseActorIdentity = Readonly<{
  accountId: string;
  roles: readonly string[];
  permissions: readonly string[];
}>;

export function canReadCases(
  identity: Omit<CaseActorIdentity, 'accountId'> | null | undefined,
): boolean {
  return Boolean(
    identity &&
      identity.roles.some((role) =>
        ['director', 'psychologist', 'assistant'].includes(role),
      ) &&
      (identity.permissions.includes('cases.read') ||
        identity.permissions.includes('cases.intake.manage')),
  );
}

export function canIntakeCases(
  identity: Omit<CaseActorIdentity, 'accountId'> | null | undefined,
): boolean {
  return Boolean(
    identity &&
      identity.roles.some((role) => ['director', 'psychologist'].includes(role)) &&
      identity.permissions.includes('cases.intake.manage'),
  );
}

export function canEditCases(
  identity: Omit<CaseActorIdentity, 'accountId'> | null | undefined,
): boolean {
  return Boolean(
    identity &&
      identity.roles.includes('director') &&
      identity.permissions.includes('cases.manage'),
  );
}

export type CaseIntakeErrorCode =
  | 'forbidden'
  | 'not_found'
  | 'invalid_input'
  | 'identity_document_conflict'
  | 'open_case_exists'
  | 'case_not_linkable'
  | 'case_outside_scope'
  | 'invalid_responsible'
  | 'version_conflict'
  | 'unavailable';

export class CaseIntakeError extends Error {
  constructor(
    readonly code: CaseIntakeErrorCode,
    readonly fieldErrors?: Readonly<Record<string, string>>,
    readonly openCases?: readonly Readonly<{ id: string; code: string; state: string }>[],
  ) {
    super(code);
    this.name = 'CaseIntakeError';
  }
}

export function normalizeConsultationReason(value: string): string {
  return value.normalize('NFC').trim().replace(/[\p{Zs}\t\r\n]+/gu, ' ');
}

export function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value == null) return null;
  const normalized = value.normalize('NFC').trim().replace(/[\p{Zs}\t\r\n]+/gu, ' ');
  return normalized || null;
}

export function validBirthDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith('0000'))
    return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

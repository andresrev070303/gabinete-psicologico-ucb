import { OPERATIONAL_ROLE_CODES } from './identity-catalog.js';
import { hasControlCharacters } from './identity-input.js';
import { IdentityInputError } from './identity-input-error.js';

export type OperationalRole = (typeof OPERATIONAL_ROLE_CODES)[number];
export function isOperationalRole(value: unknown): value is OperationalRole {
  return OPERATIONAL_ROLE_CODES.some((role) => role === value);
}
export function canManageOperationalAccount(
  actorId: string,
  target: { accountId: string; roleHistory: readonly string[] },
): boolean {
  return (
    actorId !== target.accountId &&
    target.roleHistory.some(isOperationalRole) &&
    !target.roleHistory.some(
      (role) => role === 'administrator' || role === 'director',
    )
  );
}
export function validateOperationalRoles(
  value: unknown,
  allowEmpty = false,
): OperationalRole[] {
  if (
    !Array.isArray(value) ||
    value.length > 1 ||
    (!allowEmpty && value.length === 0) ||
    !value.every(isOperationalRole)
  ) {
    throw new IdentityInputError(
      'invalid_role',
      'Select a single predefined operational role.',
    );
  }
  return [...value];
}
export function normalizeContactPhone(value: unknown): string | null {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || hasControlCharacters(value))
    throw new IdentityInputError(
      'invalid_contact_phone',
      'Provide a valid contact phone number.',
    );
  const phone = value.trim().replace(/ +/gu, ' ');
  if (!phone) return null;
  if (phone.length > 50)
    throw new IdentityInputError(
      'contact_phone_too_long',
      'The phone number is too long.',
    );
  if (!/^\+?[0-9 ().-]+$/u.test(phone) || !/[0-9]/u.test(phone))
    throw new IdentityInputError(
      'invalid_contact_phone',
      'Provide a valid contact phone number.',
    );
  return phone;
}
export function normalizeDisableReason(value: unknown): string {
  if (typeof value !== 'string')
    throw new IdentityInputError('required', 'Provide a reason.');
  if (hasControlCharacters(value))
    throw new IdentityInputError(
      'invalid_reason',
      'Provide a printable reason.',
    );
  const reason = value.normalize('NFC').trim().replace(/ +/gu, ' ');
  if (!reason) throw new IdentityInputError('required', 'Provide a reason.');
  if (reason.length < 5)
    throw new IdentityInputError(
      'reason_too_short',
      'The reason is too short.',
    );
  if (reason.length > 240)
    throw new IdentityInputError('reason_too_long', 'The reason is too long.');
  return reason;
}

export function validateAccountConfirmation(
  value: unknown,
  operation: 'disable' | 'reset',
): true {
  if (value !== true)
    throw new IdentityInputError(
      `${operation}_confirmation_required`,
      'Confirm this account action.',
    );
  return true;
}

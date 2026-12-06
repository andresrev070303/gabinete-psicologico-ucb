import { IdentityInputError } from './identity-input-error.js';

export function hasControlCharacters(value: string): boolean {
  return Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
}
export function normalizeIdentityName(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim())
    throw new IdentityInputError('required', `${field} is required.`);
  const name = value
    .normalize('NFC')
    .trim()
    .replace(/\p{Zs}+/gu, ' ');
  if (Array.from(name).length > 160)
    throw new IdentityInputError(
      'name_too_long',
      `${field} must not exceed 160 characters.`,
    );
  if (
    hasControlCharacters(value) ||
    !/^\p{L}[\p{L}\p{M}]*(?:[ '\u2019\u2010\u2011-]\p{L}[\p{L}\p{M}]*)*$/u.test(
      name,
    )
  ) {
    throw new IdentityInputError(
      'invalid_name',
      `${field} must contain letters, spaces, hyphens or apostrophes.`,
    );
  }
  return name;
}
export function normalizeIdentityEmail(value: unknown): string {
  if (typeof value !== 'string' || !value.trim())
    throw new IdentityInputError('required', 'email is required.');
  const email = value.trim().toLowerCase();
  const [local, domain, extra] = email.split('@');
  if (
    email.length > 254 ||
    !local ||
    local.length > 64 ||
    !/^[\p{L}\p{N}!#$%&'*+/=?^_\x60{|}~.-]+$/u.test(local) ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..') ||
    !domain ||
    extra !== undefined ||
    /\s/u.test(email) ||
    hasControlCharacters(email) ||
    !domain.includes('.') ||
    domain
      .split('.')
      .some(
        (label) =>
          label.length > 63 || !/^[a-z\d](?:[a-z\d-]*[a-z\d])?$/u.test(label),
      )
  ) {
    throw new IdentityInputError(
      'invalid_email',
      'email must be a valid address with at most 254 characters.',
    );
  }
  return email;
}
export function validateNewPassword(value: unknown): string {
  const password = validateCurrentPassword(value);
  const length = Array.from(password).length;
  if (length < 10)
    throw new IdentityInputError(
      'password_too_short',
      'password must contain at least 10 characters.',
    );
  if (length > 128)
    throw new IdentityInputError(
      'password_too_long',
      'password exceeds the supported length.',
    );
  if (
    !/\p{Lu}/u.test(password) ||
    !/\p{Ll}/u.test(password) ||
    !/\p{Nd}/u.test(password) ||
    !/[\p{P}\p{S}]/u.test(password)
  )
    throw new IdentityInputError(
      'password_composition',
      'password must include uppercase and lowercase letters, a number and a symbol.',
    );
  return password;
}

export function validateCurrentPassword(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0)
    throw new IdentityInputError('required', 'password is required.');
  // Bound both the original input and the Unicode encoding used by PasswordHasher.
  if (
    value.length > 4096 ||
    Buffer.byteLength(value.normalize('NFKC'), 'utf8') > 4096
  )
    throw new IdentityInputError(
      'password_too_long',
      'password exceeds the supported length.',
    );
  return value;
}

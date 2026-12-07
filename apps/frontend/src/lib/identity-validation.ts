import { isRecord } from './api-response';

export const PASSWORD_REQUIREMENTS =
  'La contraseña debe tener mínimo 10 caracteres e incluir al menos una mayúscula, una minúscula, un número y un símbolo.';
export const PASSWORD_MINIMUM_ERROR =
  'La contraseña debe tener mínimo 10 caracteres.';
export const PASSWORD_COMPOSITION_ERROR =
  'La contraseña debe incluir al menos una mayúscula, una minúscula, un número y un símbolo.';

const identityFields = [
  'email',
  'password',
  'newPassword',
  'currentPassword',
  'confirmation',
  'givenNames',
  'familyNames',
  'roleCodes',
  'identityDocNumber',
  'identityDocComplement',
] as const;
export type IdentityField = (typeof identityFields)[number];
export type FieldErrors = Partial<Record<IdentityField, string>>;

const requiredMessages: Readonly<Record<IdentityField, string>> = {
  givenNames: 'Los nombres son obligatorios.',
  familyNames: 'Los apellidos son obligatorios.',
  email: 'El correo electrónico es obligatorio.',
  password: 'La contraseña es obligatoria.',
  currentPassword: 'La contraseña actual es obligatoria.',
  newPassword: 'La nueva contraseña es obligatoria.',
  confirmation: 'La confirmación de contraseña es obligatoria.',
  roleCodes: 'Selecciona un rol operativo.',
  identityDocNumber: 'El CI es obligatorio.',
  identityDocComplement: 'Completa el complemento.',
};

const messages: Readonly<Record<string, string>> = {
  required: 'Completa este campo.',
  invalid_email: 'Ingresa un correo electrónico válido.',
  invalid_name: 'Usa solo letras, espacios, guiones o apóstrofos.',
  name_too_long: 'El nombre no debe superar 160 caracteres.',
  invalid_role: 'Selecciona un rol operativo.',
  invalid_identity_document:
    'Ingresa el número de CI y, si corresponde, su complemento separado por un guion.',
  identity_document_too_long: 'El CI no debe superar 60 caracteres.',
  invalid_identity_document_number: 'Ingresa solo números en el CI.',
  invalid_identity_document_complement:
    'El complemento debe contener solo letras y números.',
  password_too_short: PASSWORD_MINIMUM_ERROR,
  password_composition: PASSWORD_COMPOSITION_ERROR,
  password_too_long: 'La contraseña es demasiado larga.',
};

export class IdentityValidationError extends Error {
  readonly fields: FieldErrors;
  constructor(fields: FieldErrors) {
    super(
      Object.values(fields).filter(Boolean).join(' ') ||
        'Revisa los campos indicados.',
    );
    this.name = 'IdentityValidationError';
    this.fields = fields;
  }
}

// Translate only known codes; never render arbitrary server messages as field errors.
export function readIdentityValidation(
  body: unknown,
): IdentityValidationError | null {
  if (
    !isRecord(body) ||
    body.code !== 'validation_failed' ||
    !isRecord(body.fieldErrors)
  )
    return null;
  const fields: FieldErrors = {};
  for (const field of identityFields) {
    const code = body.fieldErrors[field];
    if (typeof code === 'string' && Object.hasOwn(messages, code))
      fields[field] =
        code === 'required' ? requiredMessages[field] : messages[code];
  }
  return hasFieldErrors(fields) ? new IdentityValidationError(fields) : null;
}

export function hasFieldErrors(fields: FieldErrors): boolean {
  return Object.values(fields).some(Boolean);
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizeIdentityDocument(value: string): string {
  return value.trim().toUpperCase();
}

export function combineIdentityDocument(
  number: string,
  complement: string,
): string {
  const suffix = complement.trim();
  return normalizeIdentityDocument(
    `${number.trim()}${suffix ? `-${suffix}` : ''}`,
  );
}

export function getIdentityDocumentNumberError(
  value: string,
): string | undefined {
  if (!value.trim()) return requiredMessages.identityDocNumber;
  if (hasControls(value) || !/^[0-9]+$/u.test(value.trim()))
    return messages.invalid_identity_document_number;
  return getIdentityDocumentError(value);
}

export function getIdentityDocumentComplementError(
  value: string,
): string | undefined {
  if (!value.trim()) return undefined;
  if (value.trim().length > 60) return messages.identity_document_too_long;
  if (hasControls(value) || !/^[A-Za-z0-9]+$/u.test(value.trim()))
    return messages.invalid_identity_document_complement;
  return undefined;
}

export function getIdentityDocumentError(value: string): string | undefined {
  const document = value.trim();
  if (!document) return requiredMessages.identityDocNumber;
  if (document.length > 60) return messages.identity_document_too_long;
  if (hasControls(value) || !/^[0-9]+(?:-[A-Za-z0-9]+)?$/u.test(document))
    return messages.invalid_identity_document;
  return undefined;
}

const hasControls = (value: string) =>
  Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });

export function getEmailError(value: string): string | undefined {
  const email = normalizeEmail(value);
  if (!email) return requiredMessages.email;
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
    hasControls(email) ||
    !domain.includes('.') ||
    domain
      .split('.')
      .some(
        (label) =>
          label.length > 63 || !/^[a-z\d](?:[a-z\d-]*[a-z\d])?$/u.test(label),
      )
  )
    return messages.invalid_email;
  return undefined;
}

export function normalizeName(value: string): string {
  return value
    .normalize('NFC')
    .trim()
    .replace(/\p{Zs}+/gu, ' ');
}

export function getNameError(
  value: string,
  field: 'givenNames' | 'familyNames' = 'givenNames',
): string | undefined {
  const name = normalizeName(value);
  if (!name) return requiredMessages[field];
  if (Array.from(name).length > 160) return messages.name_too_long;
  return hasControls(value) ||
    !/^\p{L}[\p{L}\p{M}]*(?:[ '\u2019\u2010\u2011-]\p{L}[\p{L}\p{M}]*)*$/u.test(
      name,
    )
    ? messages.invalid_name
    : undefined;
}

export function getCurrentPasswordError(
  value: string,
  field: 'password' | 'currentPassword' = 'password',
): string | undefined {
  if (!value) return requiredMessages[field];
  return value.length > 4096 ||
    new TextEncoder().encode(value.normalize('NFKC')).length > 4096
    ? messages.password_too_long
    : undefined;
}

export function getNewPasswordError(value: string): string | undefined {
  if (!value) return requiredMessages.newPassword;
  const length = Array.from(value).length;
  if (length < 10) return messages.password_too_short;
  if (length > 128 || getCurrentPasswordError(value))
    return messages.password_too_long;
  if (
    !/\p{Lu}/u.test(value) ||
    !/\p{Ll}/u.test(value) ||
    !/\p{Nd}/u.test(value) ||
    !/[\p{P}\p{S}]/u.test(value)
  )
    return messages.password_composition;
  return undefined;
}

export function getConfirmationError(
  password: string,
  confirmation: string,
): string | undefined {
  return !confirmation
    ? requiredMessages.confirmation
    : password !== confirmation
      ? 'Las contraseñas deben coincidir.'
      : undefined;
}

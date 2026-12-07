import { describe, expect, it } from 'vitest';
import {
  getEmailError,
  getContactPhoneError,
  normalizeContactPhone,
  getIdentityDocumentError,
  getIdentityDocumentNumberError,
  getIdentityDocumentComplementError,
  combineIdentityDocument,
  normalizeIdentityDocument,
  getNameError,
  normalizeName,
  getNewPasswordError,
  getCurrentPasswordError,
  getConfirmationError,
  normalizeEmail,
  readIdentityValidation,
  PASSWORD_REQUIREMENTS,
  PASSWORD_MINIMUM_ERROR,
  PASSWORD_COMPOSITION_ERROR,
} from './identity-validation';

describe('Identity form validation', () => {
  it.each([
    ['', null],
    ['   ', null],
    [' +591  70000000 ', '+591 70000000'],
    ['(591) 7000-0000', '(591) 7000-0000'],
    ['7000.0000', '7000.0000'],
  ])(
    'accepts an optional contact phone and normalizes spacing',
    (input, expected) => {
      expect(getContactPhoneError(input!)).toBeUndefined();
      expect(normalizeContactPhone(input!)).toBe(expected);
    },
  );
  it.each([
    '700ABC',
    '+591+70000000',
    '70000000 ext 1',
    '---',
    '\n70000000',
    '７０００００００',
  ])('rejects malformed contact phone values', (phone) => {
    expect(getContactPhoneError(phone)).toContain('teléfono con números');
  });
  it('maps server phone errors and distinguishes the length limit', () => {
    expect(getContactPhoneError('7'.repeat(51))).toBe(
      'El teléfono no debe superar 50 caracteres.',
    );
    expect(
      readIdentityValidation({
        code: 'validation_failed',
        fieldErrors: { contactPhone: 'invalid_contact_phone' },
      })?.fields.contactPhone,
    ).toBe(getContactPhoneError('ABC'));
    expect(
      readIdentityValidation({
        code: 'validation_failed',
        fieldErrors: { contactPhone: 'contact_phone_too_long' },
      })?.fields.contactPhone,
    ).toBe(getContactPhoneError('7'.repeat(51)));
  });
  it('validates the two document inputs independently and composes the canonical number', () => {
    expect(combineIdentityDocument(' 00123 ', ' 1a ')).toBe('00123-1A');
    expect(combineIdentityDocument(' 00123 ', ' ')).toBe('00123');
    for (const value of ['12A', '12-1A', '1.2', '１２３', '123 456'])
      expect(getIdentityDocumentNumberError(value)).toBeDefined();
    expect(getIdentityDocumentNumberError(' 00123 ')).toBeUndefined();
    for (const value of ['', ' ', '1a', 'ABC', '123'])
      expect(getIdentityDocumentComplementError(value)).toBeUndefined();
    for (const value of ['1 A', '-1A', '1@', 'ñ', '١A'])
      expect(getIdentityDocumentComplementError(value)).toBeDefined();
  });
  it.each([
    [' 00123456-1a ', '00123456-1A'],
    ['1234567', '1234567'],
    ['1'.repeat(60), '1'.repeat(60)],
  ])(
    'normalizes CI as text and preserves its leading zeros',
    (input, expected) => {
      expect(getIdentityDocumentError(input)).toBeUndefined();
      expect(normalizeIdentityDocument(input)).toBe(expected);
    },
  );
  it.each([
    '',
    ' ',
    'abc',
    '123 456',
    '123-',
    '123-A-B',
    '\t123',
    '123-ñ',
    '1'.repeat(61),
  ])('rejects a missing or malformed CI', (input) => {
    expect(getIdentityDocumentError(input)).toBeDefined();
  });
  it.each([
    ['  Mari\u0301a   José ', 'María José'],
    [' de  la Cruz ', 'de la Cruz'],
    ["O'Neill", "O'Neill"],
    ['D’Ávila', 'D’Ávila'],
    ['Jean-Luc', 'Jean-Luc'],
    ['Jean‑Luc', 'Jean‑Luc'],
    ['李 小龍', '李 小龍'],
  ])(
    'normalizes names while preserving their spelling and letter case',
    (input, expected) => {
      expect(normalizeName(input)).toBe(expected);
      expect(getNameError(input)).toBeUndefined();
    },
  );
  it.each([
    'Ana2',
    'Ana@',
    '<script>',
    'Ana--María',
    'Ana-',
    '\u0301Ana',
    '\tAna',
    'Ana\nMaría',
  ])('rejects digits and unsupported punctuation in names', (name) => {
    expect(getNameError(name)).toBe(
      'Usa solo letras, espacios, guiones o apóstrofos.',
    );
  });
  it('distinguishes missing fields from invalid formats and oversized names', () => {
    expect(getNameError(' ')).toBe('Los nombres son obligatorios.');
    expect(getNameError('', 'familyNames')).toBe(
      'Los apellidos son obligatorios.',
    );
    expect(getEmailError(' ')).toBe('El correo electrónico es obligatorio.');
    expect(getNameError('Á'.repeat(160))).toBeUndefined();
    expect(getNameError('Á'.repeat(161))).toBe(
      'El nombre no debe superar 160 caracteres.',
    );
    expect(getNewPasswordError('')).toBe('La nueva contraseña es obligatoria.');
    expect(getCurrentPasswordError('')).toBe('La contraseña es obligatoria.');
    expect(getCurrentPasswordError('', 'currentPassword')).toBe(
      'La contraseña actual es obligatoria.',
    );
    expect(
      readIdentityValidation({
        code: 'validation_failed',
        fieldErrors: {
          givenNames: 'required',
          familyNames: 'required',
          email: 'required',
        },
      })?.fields,
    ).toEqual({
      givenNames: 'Los nombres son obligatorios.',
      familyNames: 'Los apellidos son obligatorios.',
      email: 'El correo electrónico es obligatorio.',
    });
  });
  it.each([
    'Abcdefg1!x',
    `Aa1!${'x'.repeat(124)}`,
    `Áb1🔐${'é'.repeat(6)}`,
    '  Abcdefg1!x  ',
    'Password1!',
  ])('accepts valid passwords and Unicode boundaries', (password) => {
    expect(getNewPasswordError(password)).toBeUndefined();
  });
  it.each([
    'abcdefgh1!',
    'ABCDEFGH1!',
    'Abcdefghi!',
    'Abcdefgh12',
    'Abcdefgh1 ',
    'Abcdefgh1\n',
  ])(
    'explains missing password requirements without a maximum range',
    (password) => {
      expect(getNewPasswordError(password)).toBe(PASSWORD_COMPOSITION_ERROR);
      expect(PASSWORD_REQUIREMENTS).not.toContain('128');
    },
  );
  it.each(['short', 'Aa1!xxxxx'])(
    'reports minimum length before character composition',
    (password) => {
      expect(getNewPasswordError(password)).toBe(PASSWORD_MINIMUM_ERROR);
    },
  );
  it('handles oversized passwords separately and leaves current passwords compatible', () => {
    expect(getNewPasswordError(`Aa1!${'x'.repeat(125)}`)).toContain(
      'demasiado larga',
    );
    expect(getCurrentPasswordError(' old ')).toBeUndefined();
    expect(getCurrentPasswordError('x'.repeat(129))).toBeUndefined();
    expect(getCurrentPasswordError('\uFDFA'.repeat(200))).toContain(
      'demasiado larga',
    );
  });
  it('normalizes email without changing dots or plus aliases', () => {
    expect(normalizeEmail(' User.Name+Team@Example.TEST ')).toBe(
      'user.name+team@example.test',
    );
    expect(getEmailError(' User.Name+Team@Example.TEST ')).toBeUndefined();
  });
  it.each([
    'bad',
    'a@@example.test',
    'a b@example.test',
    '.a@example.test',
    'a.@example.test',
    'a..b@example.test',
    'a(b)@example.test',
    'a@-example.test',
    'a@example..test',
    `a@${'b'.repeat(64)}.test`,
    `${'a'.repeat(65)}@example.test`,
    'a\0@example.test',
  ])('rejects malformed email', (email) => {
    expect(getEmailError(email)).toBe('Ingresa un correo electrónico válido.');
  });
  it('checks confirmation exactly, including spaces and letter case', () => {
    expect(getConfirmationError(' Abcdefg1!x ', 'Abcdefg1!x')).toContain(
      'coincidir',
    );
    expect(getConfirmationError('Abcdefg1!x', 'abcdefg1!x')).toContain(
      'coincidir',
    );
    expect(getConfirmationError('Abcdefg1!x', 'Abcdefg1!x')).toBeUndefined();
  });
  it('translates known server field codes and ignores untrusted details', () => {
    const error = readIdentityValidation({
      code: 'validation_failed',
      message: 'private detail',
      fieldErrors: {
        email: 'invalid_email',
        newPassword: 'password_composition',
        unexpected: 'private detail',
        password: 'unknown',
      },
    });
    expect(error?.fields).toEqual({
      email: 'Ingresa un correo electrónico válido.',
      newPassword: PASSWORD_COMPOSITION_ERROR,
    });
    expect(error?.message).not.toContain('private detail');
    expect(
      readIdentityValidation({
        code: 'validation_failed',
        fieldErrors: { password: 'password_too_short' },
      })?.fields.password,
    ).toBe(PASSWORD_MINIMUM_ERROR);
    expect(
      readIdentityValidation({
        code: 'validation_failed',
        fieldErrors: { email: '<script>' },
      }),
    ).toBeNull();
  });
});

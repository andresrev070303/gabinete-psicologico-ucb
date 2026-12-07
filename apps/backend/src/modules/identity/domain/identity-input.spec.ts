import {
  normalizeIdentityEmail,
  normalizeIdentityDocument,
  normalizeIdentityName,
  validateCurrentPassword,
  validateNewPassword,
} from './identity-input.js';
import { IdentityInputError } from './identity-input-error.js';

describe('Identity input rules', () => {
  it.each([
    [' 00123456-1a ', '00123456-1A'],
    ['1234567', '1234567'],
    ['1'.repeat(60), '1'.repeat(60)],
  ])(
    'normalizes document numbers without losing leading zeros',
    (input, expected) => {
      expect(normalizeIdentityDocument(input)).toBe(expected);
    },
  );
  it.each([
    [undefined, 'required'],
    ['', 'required'],
    [' ', 'required'],
    [1234567, 'required'],
    ['123 456', 'invalid_identity_document'],
    ['123-', 'invalid_identity_document'],
    ['123-A-B', 'invalid_identity_document'],
    ['abc', 'invalid_identity_document'],
    ['\t1234567', 'invalid_identity_document'],
    ['123-ñ', 'invalid_identity_document'],
    ['1'.repeat(61), 'identity_document_too_long'],
  ])('rejects missing or malformed document numbers', (input, code) => {
    try {
      normalizeIdentityDocument(input);
      expect.unreachable();
    } catch (error) {
      expect(error).toMatchObject({ code });
    }
  });
  it.each([
    ['  Mari\u0301a   José  ', 'María José'],
    [' de  la Cruz ', 'de la Cruz'],
    ["O'Neill", "O'Neill"],
    ['D’Ávila', 'D’Ávila'],
    ['Jean-Luc', 'Jean-Luc'],
    ['Jean‑Luc', 'Jean‑Luc'],
    ['李 小龍', '李 小龍'],
    ['Á'.repeat(160), 'Á'.repeat(160)],
  ])(
    'normalizes names without changing spelling or letter case',
    (input, expected) => {
      expect(normalizeIdentityName(input, 'givenNames')).toBe(expected);
    },
  );
  it.each([
    ['', 'required'],
    ['   ', 'required'],
    [null, 'required'],
    ['Ana2', 'invalid_name'],
    ['Ana@', 'invalid_name'],
    ['<script>', 'invalid_name'],
    ['Ana--María', 'invalid_name'],
    ['Ana-', 'invalid_name'],
    ['\u0301Ana', 'invalid_name'],
    ['\tAna', 'invalid_name'],
    ['Ana\nMaría', 'invalid_name'],
    ['Á'.repeat(161), 'name_too_long'],
  ])('reports why a name is rejected', (name, code) => {
    try {
      normalizeIdentityName(name, 'givenNames');
      expect.unreachable('Expected name rejection');
    } catch (error) {
      expect(error).toMatchObject({ code });
    }
  });
  it.each(['', ' ', null])('reports a missing email as required', (email) => {
    try {
      normalizeIdentityEmail(email);
      expect.unreachable('Expected email rejection');
    } catch (error) {
      expect(error).toMatchObject({ code: 'required' });
    }
  });
  it.each([
    'Abcdefg1!x',
    `Aa1!${'x'.repeat(124)}`,
    `Áb1🔐${'é'.repeat(6)}`,
    '  Abcdefg1!x  ',
    'Password1!',
  ])(
    'preserves valid passwords, including boundaries, Unicode and spaces',
    (password) => {
      expect(validateNewPassword(password)).toBe(password);
    },
  );
  it.each([
    ['Aa1!xxxxx', 'password_too_short'],
    [`Aa1!${'x'.repeat(125)}`, 'password_too_long'],
    ['abcdefgh1!', 'password_composition'],
    ['ABCDEFGH1!', 'password_composition'],
    ['Abcdefghi!', 'password_composition'],
    ['Abcdefgh12', 'password_composition'],
    ['Abcdefgh1 ', 'password_composition'],
    ['Abcdefgh1\n', 'password_composition'],
    ['', 'required'],
    [null, 'required'],
  ])('rejects invalid passwords with a stable code', (password, code) => {
    try {
      validateNewPassword(password);
      expect.unreachable('Expected validation to reject');
    } catch (error) {
      expect(error).toBeInstanceOf(IdentityInputError);
      expect(error).toMatchObject({ code });
    }
  });
  it('normalizes email and preserves aliases', () => {
    expect(normalizeIdentityEmail(' User.Name+Team@Example.TEST ')).toBe(
      'user.name+team@example.test',
    );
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
    expect(() => normalizeIdentityEmail(email)).toThrow(IdentityInputError);
  });
  it('keeps existing credentials usable without applying the new policy', () => {
    expect(validateCurrentPassword(' old ')).toBe(' old ');
    expect(validateCurrentPassword('x'.repeat(129))).toHaveLength(129);
    expect(() => validateCurrentPassword('x'.repeat(4097))).toThrow();
    expect(() => validateCurrentPassword('\uFDFA'.repeat(200))).toThrow();
  });
});

import {
  AccountPagePipe,
  ActivateAccountPipe,
  InviteDirectorPipe,
} from './account-management.pipes.js';
import {
  ContactPhonePipe,
  InviteOperationalPipe,
  UpdateAccountPipe,
} from './account-lifecycle.pipes.js';
import { BadRequestException } from '@nestjs/common';

describe('Account input validation', () => {
  const invite = new InviteDirectorPipe();
  const candidate = {
    identityDocNumber: ' 00123456 ',
    identityDocComplement: ' 1a ',
    givenNames: ' Test ',
    familyNames: ' Candidate ',
    email: ' ADMIN@EXAMPLE.TEST ',
  };
  it('normalizes names and email without accepting protected fields', () => {
    expect(invite.transform(candidate)).toEqual({
      identityDocNumber: '00123456-1A',
      givenNames: 'Test',
      familyNames: 'Candidate',
      email: 'admin@example.test',
    });
  });
  it('accepts invitations with an optional phone and normalizes it for either account type', () => {
    for (const contactPhone of [null, '', '   ']) {
      expect(
        invite.transform({ ...candidate, contactPhone }).contactPhone,
      ).toBeNull();
    }
    expect(
      invite.transform({ ...candidate, contactPhone: ' +591  70000000 ' })
        .contactPhone,
    ).toBe('+591 70000000');
    const operational = new InviteOperationalPipe();
    expect(
      operational.transform({
        ...candidate,
        roleCodes: ['assistant'],
        contactPhone: ' +591  70000000 ',
      }).contactPhone,
    ).toBe('+591 70000000');
    expect(
      operational.transform({ ...candidate, roleCodes: ['assistant'] }),
    ).not.toHaveProperty('contactPhone');
  });
  it.each([
    ['700ABC', 'invalid_contact_phone'],
    ['7'.repeat(51), 'contact_phone_too_long'],
    [12345678, 'invalid_contact_phone'],
  ])(
    'reports a structured phone error across invitations and profile updates',
    (contactPhone, code) => {
      for (const pipe of [
        invite,
        new InviteOperationalPipe(),
        new UpdateAccountPipe(),
        new ContactPhonePipe(),
      ]) {
        const input =
          pipe instanceof ContactPhonePipe
            ? { contactPhone }
            : pipe instanceof UpdateAccountPipe
              ? { givenNames: 'Ana', familyNames: 'Pérez', contactPhone }
              : {
                  ...candidate,
                  ...(pipe instanceof InviteOperationalPipe
                    ? { roleCodes: ['assistant'] }
                    : {}),
                  contactPhone,
                };
        try {
          pipe.transform(input);
          expect.fail('Expected an invalid phone to be rejected.');
        } catch (failure) {
          expect(failure).toBeInstanceOf(BadRequestException);
          expect((failure as BadRequestException).getResponse()).toMatchObject({
            code: 'validation_failed',
            fieldErrors: { contactPhone: code },
          });
        }
      }
    },
  );
  it.each([
    null,
    [],
    {},
    { ...candidate, role: 'administrator' },
    { ...candidate, accountId: 'forged' },
    { ...candidate, email: 'invalid' },
    { ...candidate, email: 'bad\0@example.test' },
    { ...candidate, givenNames: '\nName' },
    { ...candidate, familyNames: ' ' },
  ])('rejects malformed or privileged invitation data', (value) => {
    expect(() => invite.transform(value)).toThrow();
  });
  it('preserves a valid passphrase and rejects short or oversized passwords', () => {
    const activation = new ActivateAccountPipe();
    expect(
      activation.transform({
        token: 'token',
        password: ' A long passphrase.1 ',
      }),
    ).toEqual({ token: 'token', password: ' A long passphrase.1 ' });
    for (const password of ['short', 'x'.repeat(129)])
      expect(() =>
        activation.transform({ token: 'token', password }),
      ).toThrow();
  });
  it('bounds pagination and rejects arrays, numbers and SQL-like values', () => {
    const page = new AccountPagePipe();
    expect(page.transform({})).toEqual({ page: 1, pageSize: 20 });
    for (const value of [
      { page: 1 },
      { page: '1;DROP TABLE' },
      { page: ['1'] },
      { pageSize: '101' },
      { page: '0' },
    ])
      expect(() => page.transform(value)).toThrow();
  });
  it('normalizes a bounded account search and rejects malformed query values', () => {
    const page = new AccountPagePipe();
    expect(page.transform({ search: ' Ana   Pérez ', page: '2' })).toEqual({
      page: 2,
      pageSize: 20,
      search: 'Ana Pérez',
    });
    for (const search of [['Ana'], null, 3, 'a'.repeat(121), 'Ana\nPérez'])
      expect(() => page.transform({ search })).toThrow();
  });
  it('validates CI digits and the optional complement independently', () => {
    for (const identityDocComplement of [undefined, '', ' '])
      expect(
        invite.transform({ ...candidate, identityDocComplement })
          .identityDocNumber,
      ).toBe('00123456');
    for (const identityDocNumber of ['123-A', '123.45', '123 abc'])
      expect(() =>
        invite.transform({ ...candidate, identityDocNumber }),
      ).toThrow();
    for (const identityDocComplement of ['1 A', '1@', '-1A', 123, null])
      expect(() =>
        invite.transform({ ...candidate, identityDocComplement }),
      ).toThrow();
    expect(() =>
      invite.transform({
        ...candidate,
        identityDocNumber: '1'.repeat(60),
        identityDocComplement: 'A',
      }),
    ).toThrow();
  });
});

import {
  canManageOperationalAccount,
  normalizeContactPhone,
  normalizeDisableReason,
  validateOperationalRoles,
} from './account-lifecycle.rules.js';

describe('Operational account boundaries', () => {
  it.each([
    [null, null],
    ['', null],
    ['  ', null],
    [' +591  70000000 ', '+591 70000000'],
    ['(591) 7000-0000', '(591) 7000-0000'],
    ['7000.0000', '7000.0000'],
  ])(
    'normalizes an optional phone while preserving its formatting',
    (input, expected) => {
      expect(normalizeContactPhone(input)).toBe(expected);
    },
  );
  it.each([
    '700ABC',
    '+591+70000000',
    '70000000 ext 1',
    '---',
    '\n70000000',
    '７０００００００',
    '7'.repeat(51),
    12345678,
    undefined,
  ])('rejects malformed phones', (value) => {
    expect(() => normalizeContactPhone(value)).toThrow();
  });
  it.each(['psychologist', 'assistant', 'degree_student'])(
    'allows an operational %s history',
    (role) => {
      expect(
        canManageOperationalAccount('actor', {
          accountId: 'target',
          roleHistory: [role],
        }),
      ).toBe(true);
    },
  );
  it.each([
    [],
    ['director'],
    ['administrator'],
    ['psychologist', 'director'],
    ['assistant', 'administrator'],
  ])('protects incompatible history %j', (...history) => {
    expect(
      canManageOperationalAccount('actor', {
        accountId: 'target',
        roleHistory: history as string[],
      }),
    ).toBe(false);
  });
  it('never allows self administration', () => {
    expect(
      canManageOperationalAccount('actor', {
        accountId: 'actor',
        roleHistory: ['psychologist'],
      }),
    ).toBe(false);
  });
  it.each(
    [
      [],
      ['administrator'],
      ['director'],
      ['psychologist', 'psychologist'],
      ['psychologist', 'assistant'],
      ['assistant', 'degree_student'],
      ['psychologist', 'assistant', 'degree_student'],
      null,
      'assistant',
    ].map((roles) => ({ roles })),
  )('rejects an invalid role selection $roles', ({ roles }) => {
    expect(() => validateOperationalRoles(roles)).toThrow();
    if (Array.isArray(roles) && roles.length > 1)
      expect(() => validateOperationalRoles(roles, true)).toThrow();
  });
  it('permits explicit revocation of the last role', () => {
    expect(validateOperationalRoles([], true)).toEqual([]);
  });
  it.each(['psychologist', 'assistant', 'degree_student'])(
    'accepts %s as the only operational role',
    (role) => {
      expect(validateOperationalRoles([role])).toEqual([role]);
    },
  );
  it('validates phone and incident reason without interpreting them as credentials', () => {
    expect(normalizeContactPhone(' +591 70000000 ')).toBe('+591 70000000');
    expect(normalizeContactPhone(null)).toBeNull();
    expect(() => normalizeContactPhone('a\r\nb')).toThrow();
    expect(normalizeDisableReason(' Access suspended ')).toBe(
      'Access suspended',
    );
    expect(() => normalizeDisableReason(' ')).toThrow();
  });
});

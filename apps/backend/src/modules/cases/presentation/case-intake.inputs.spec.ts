import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { PublicIdentity } from '../../identity/application/authentication.contracts.js';
import { CaseIntakeAccessPolicy } from './case-intake-access.policy.js';
import {
  CaseIntakeInputPipe,
  parseCreateCase,
  parsePersonSearch,
  parseUpdateCase,
} from './case-intake.inputs.js';

const uuid = '10000000-0000-4000-8000-000000000001';

const validPayload = {
  person: {
    id: null,
    givenNames: '  Mari\u0301a   Elena ',
    familyNames: ' Quispe   Mamani ',
    identityDocNumber: ' 7654321 ',
    identityDocComplement: ' 1a ',
    birthDate: '2002-04-12',
    sexRecorded: 'female',
    affiliationKind: 'student',
    academicProgramId: uuid,
    occupationId: uuid,
    occupationOther: null,
    contactEmail: ' MARIA@UCB.EDU.BO ',
    contactPhone: ' +591  70012345 ',
  },
  intake: {
    originId: uuid,
    originDetail: null,
    sourceChannel: 'in_person',
    consultationReason: '  Dificultades de concentracio\u0301n  ',
  },
  responsibleAccountId: uuid,
  existingCaseId: null,
  confirmNewCase: false,
};

describe('Case intake HTTP validation and access policy', () => {
  const createPipe = new CaseIntakeInputPipe(parseCreateCase);
  const updatePipe = new CaseIntakeInputPipe(parseUpdateCase);
  const searchPipe = new CaseIntakeInputPipe(parsePersonSearch);
  const policy = new CaseIntakeAccessPolicy();

  it('normalizes valid intake and update payloads and search queries', () => {
    const parsed = createPipe.transform(validPayload);
    expect(parsed.person.givenNames).toBe('María Elena');
    expect(parsed.person.familyNames).toBe('Quispe Mamani');
    expect(parsed.person.identityDocNumber).toBe('7654321');
    expect(parsed.person.identityDocComplement).toBe('1A');
    expect(parsed.person.contactEmail).toBe('maria@ucb.edu.bo');
    expect(parsed.intake.consultationReason).toBe('Dificultades de concentración');
    expect(searchPipe.transform({ search: '  7654321  ' })).toBe('7654321');

    const updated = updatePipe.transform({
      version: 2,
      person: validPayload.person,
      intake: validPayload.intake,
      responsibleAccountId: uuid,
    });
    expect(updated.version).toBe(2);
    expect(updated.person.givenNames).toBe('María Elena');
  });

  it('rejects unexpected fields, future birth dates, invalid version, and conflicting linking flags', () => {
    expect(() =>
      createPipe.transform({ ...validPayload, extra: true }),
    ).toThrow(BadRequestException);
    expect(() =>
      createPipe.transform({
        ...validPayload,
        person: { ...validPayload.person, birthDate: '2099-01-01' },
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      createPipe.transform({
        ...validPayload,
        existingCaseId: uuid,
        confirmNewCase: true,
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      updatePipe.transform({
        version: 0,
        person: validPayload.person,
        intake: validPayload.intake,
        responsibleAccountId: null,
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      searchPipe.transform({ search: 'x'.repeat(81) }),
    ).toThrow(BadRequestException);
  });

  it('enforces read, intake manage, and director edit policies by role and permission', () => {
    const actor = (roles: string[], permissions: string[]): PublicIdentity => ({
      accountId: uuid,
      givenNames: 'Test',
      familyNames: 'Actor',
      email: 'actor@example.test',
      roles,
      permissions,
    });

    expect(policy.read(actor(['assistant'], ['cases.read']))).toBe(true);
    expect(policy.read(actor(['psychologist'], ['cases.read']))).toBe(true);
    expect(policy.read(actor(['director'], ['cases.read']))).toBe(true);
    expect(policy.read(actor(['degree_student'], ['cases.read']))).toBe(false);

    expect(policy.manage(actor(['director'], ['cases.intake.manage']))).toBe(true);
    expect(policy.manage(actor(['psychologist'], ['cases.intake.manage']))).toBe(true);
    expect(policy.manage(actor(['assistant'], ['cases.intake.manage']))).toBe(false);
    expect(policy.manage(actor(['administrator'], ['cases.intake.manage']))).toBe(false);
    expect(policy.manage(actor(['degree_student'], ['cases.intake.manage']))).toBe(false);
    expect(policy.manage(actor(['psychologist'], []))).toBe(false);
    expect(policy.manage(null)).toBe(false);

    expect(policy.edit(actor(['director'], ['cases.manage']))).toBe(true);
    expect(policy.edit(actor(['psychologist'], ['cases.manage']))).toBe(false);
    expect(policy.edit(actor(['assistant'], ['cases.manage']))).toBe(false);
    expect(policy.edit(actor(['director'], ['cases.intake.manage']))).toBe(false);
  });
});

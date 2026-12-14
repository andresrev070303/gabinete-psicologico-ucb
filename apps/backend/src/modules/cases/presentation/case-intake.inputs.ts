import { BadRequestException } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';
import {
  InputIssue,
  inputChoice,
  inputId,
  inputText,
  optionalInputText,
  validateFields,
} from '../../../infrastructure/http/input-validation.js';
import {
  normalizeIdentityDocumentComplement,
  normalizeIdentityEmail,
  normalizeIdentityDocumentNumber,
  normalizeIdentityName,
} from '../../identity/domain/identity-input.js';
import { IdentityInputError } from '../../identity/domain/identity-input-error.js';
import type {
  CreateCaseInput,
  IntakeDraft,
  PersonDraft,
  UpdateCaseInput,
} from '../application/case-intake.contracts.js';
import { affiliationKinds, sexValues, sourceChannels, validBirthDate } from '../domain/case-intake.rules.js';

function object(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some((key) => !allowed.includes(key)))
    throw new Error('Unexpected fields');
  return value as Record<string, unknown>;
}

function nullableId(value: unknown): string | null {
  return inputId(value, true);
}

function nullableText(value: unknown, max: number, multiline = false): string | null {
  return optionalInputText(value, max, multiline);
}

function identityField<T>(field: string, operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof IdentityInputError)
      throw new InputIssue(error.code, field);
    throw error;
  }
}

function personInput(value: unknown): PersonDraft {
  const input = object(value, [
    'id','givenNames','familyNames','identityDocNumber','identityDocComplement','birthDate',
    'sexRecorded','affiliationKind','academicProgramId','occupationId','occupationOther',
    'contactEmail','contactPhone',
  ]);
  return validateFields({
    id: () => nullableId(input.id),
    givenNames: () => identityField('givenNames', () => normalizeIdentityName(input.givenNames, 'givenNames')),
    familyNames: () => identityField('familyNames', () => normalizeIdentityName(input.familyNames, 'familyNames')),
    identityDocNumber: () => identityField('identityDocNumber', () => normalizeIdentityDocumentNumber(input.identityDocNumber)),
    identityDocComplement: () => identityField('identityDocComplement', () => normalizeIdentityDocumentComplement(input.identityDocComplement)),
    birthDate: () => {
      if (input.birthDate == null || input.birthDate === '') return null;
      if (typeof input.birthDate !== 'string' || !validBirthDate(input.birthDate))
        throw new InputIssue('invalid_date');
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(new Date());
      if (input.birthDate > today) throw new InputIssue('future_date');
      return input.birthDate;
    },
    sexRecorded: () => input.sexRecorded == null || input.sexRecorded === ''
      ? null : inputChoice(input.sexRecorded, sexValues),
    affiliationKind: () => inputChoice(input.affiliationKind, affiliationKinds),
    academicProgramId: () => nullableId(input.academicProgramId),
    occupationId: () => nullableId(input.occupationId),
    occupationOther: () => nullableText(input.occupationOther, 140),
    contactEmail: () => {
      const value = nullableText(input.contactEmail, 254);
      if (!value) return null;
      return identityField('contactEmail', () => normalizeIdentityEmail(value));
    },
    contactPhone: () => nullableText(input.contactPhone, 50),
  });
}

function intakeInput(value: unknown): IntakeDraft {
  const input = object(value, ['originId','originDetail','sourceChannel','consultationReason']);
  return validateFields({
    originId: () => inputId(input.originId),
    originDetail: () => nullableText(input.originDetail, 200),
    sourceChannel: () => inputChoice(input.sourceChannel, sourceChannels),
    consultationReason: () => inputText(input.consultationReason, 2, 800, true),
  });
}

export const parsePersonSearch = (value: unknown): string => {
  const input = object(value, ['search']);
  return optionalInputText(input.search, 80) ?? '';
};

export const parseCreateCase = (value: unknown): CreateCaseInput => {
  const input = object(value, ['person','intake','responsibleAccountId','existingCaseId','confirmNewCase']);
  return validateFields({
    person: () => personInput(input.person),
    intake: () => intakeInput(input.intake),
    responsibleAccountId: () => nullableId(input.responsibleAccountId),
    existingCaseId: () => nullableId(input.existingCaseId),
    confirmNewCase: () => {
      if (typeof input.confirmNewCase !== 'boolean') throw new InputIssue('invalid_choice');
      if (input.existingCaseId && input.confirmNewCase)
        throw new InputIssue('invalid_choice', 'confirmNewCase');
      return input.confirmNewCase;
    },
  });
};

export const parseUpdateCase = (value: unknown): UpdateCaseInput => {
  const input = object(value, ['version', 'person', 'intake', 'responsibleAccountId']);
  return validateFields({
    version: () => {
      if (typeof input.version !== 'number' || !Number.isInteger(input.version) || input.version < 1)
        throw new InputIssue('invalid_input');
      return input.version;
    },
    person: () => personInput(input.person),
    intake: () => intakeInput(input.intake),
    responsibleAccountId: () => nullableId(input.responsibleAccountId),
  });
};

export class CaseIntakeInputPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly parse: (value: unknown) => T) {}
  transform(value: unknown): T {
    try {
      return this.parse(value);
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException({
        statusCode: 400,
        code: 'invalid_input',
        message: 'invalid_input',
      });
    }
  }
}

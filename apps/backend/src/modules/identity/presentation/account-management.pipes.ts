import { BadRequestException, Injectable } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';
import type {
  InviteDirectorInput,
  ActivateAccountInput,
} from '../application/account-management.contracts.js';
import {
  normalizeIdentityEmail,
  normalizeIdentityDocument,
  normalizeIdentityDocumentNumber,
  normalizeIdentityDocumentComplement,
  normalizeIdentityName,
  hasControlCharacters,
  validateNewPassword,
} from '../domain/identity-input.js';
import { validateIdentityInput } from './identity-input-validation.js';
import { normalizeContactPhone } from '../domain/account-lifecycle.rules.js';

function fields(
  value: unknown,
  allowed: readonly string[],
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    throw new BadRequestException('Invalid account data.');
  return value as Record<string, unknown>;
}
@Injectable()
export class InviteDirectorPipe implements PipeTransform<
  unknown,
  InviteDirectorInput
> {
  transform(value: unknown): InviteDirectorInput {
    const input = fields(value, [
      'givenNames',
      'familyNames',
      'email',
      'identityDocNumber',
      'identityDocComplement',
      'contactPhone',
    ]);
    const { identityDocNumber, identityDocComplement, ...identity } =
      validateIdentityInput({
        identityDocNumber: () =>
          normalizeIdentityDocumentNumber(input.identityDocNumber),
        identityDocComplement: () =>
          normalizeIdentityDocumentComplement(input.identityDocComplement),
        givenNames: () => normalizeIdentityName(input.givenNames, 'givenNames'),
        familyNames: () =>
          normalizeIdentityName(input.familyNames, 'familyNames'),
        email: () => normalizeIdentityEmail(input.email),
        ...(input.contactPhone === undefined
          ? {}
          : { contactPhone: () => normalizeContactPhone(input.contactPhone) }),
      });
    return {
      ...identity,
      ...validateIdentityInput({
        identityDocNumber: () =>
          normalizeIdentityDocument(
            `${identityDocNumber}${identityDocComplement ? `-${identityDocComplement}` : ''}`,
          ),
      }),
    };
  }
}
@Injectable()
export class ActivateAccountPipe implements PipeTransform<
  unknown,
  ActivateAccountInput
> {
  transform(value: unknown): ActivateAccountInput {
    const input = fields(value, ['token', 'password']);
    if (
      typeof input.token !== 'string' ||
      !input.token ||
      input.token.length > 128
    )
      throw new BadRequestException('Provide a valid activation token.');
    return {
      token: input.token,
      ...validateIdentityInput({
        password: () => validateNewPassword(input.password),
      }),
    };
  }
}
@Injectable()
export class AccountPagePipe implements PipeTransform<
  unknown,
  { page: number; pageSize: number; search?: string }
> {
  transform(value: unknown) {
    const input = fields(value, ['page', 'pageSize', 'search']);
    const page = input.page ?? '1';
    const pageSize = input.pageSize ?? '20';
    const search = input.search === undefined ? '' : input.search;
    if (
      typeof page !== 'string' ||
      typeof pageSize !== 'string' ||
      !/^[1-9]\d{0,5}$/u.test(page) ||
      !/^[1-9]\d{0,2}$/u.test(pageSize) ||
      Number(pageSize) > 100
    )
      throw new BadRequestException('Invalid pagination.');
    if (
      typeof search !== 'string' ||
      search.length > 120 ||
      hasControlCharacters(search)
    )
      throw new BadRequestException('Invalid account search.');
    const normalizedSearch = search
      .normalize('NFC')
      .trim()
      .replace(/\s+/gu, ' ');
    return {
      page: Number(page),
      pageSize: Number(pageSize),
      ...(normalizedSearch ? { search: normalizedSearch } : {}),
    };
  }
}

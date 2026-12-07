import { BadRequestException, Injectable } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';
import {
  normalizeIdentityName,
  validateNewPassword,
  validateCurrentPassword,
} from '../domain/identity-input.js';
import {
  normalizeContactPhone,
  normalizeDisableReason,
  validateOperationalRoles,
  validateAccountConfirmation,
} from '../domain/account-lifecycle.rules.js';
import { InviteDirectorPipe } from './account-management.pipes.js';
import { validateIdentityInput } from './identity-input-validation.js';

export function accountFields(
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
function validated<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException(
      error instanceof Error ? error.message : 'Invalid account data.',
    );
  }
}
@Injectable()
export class InviteOperationalPipe implements PipeTransform {
  transform(value: unknown) {
    const input = accountFields(value, [
      'givenNames',
      'familyNames',
      'email',
      'roleCodes',
      'identityDocNumber',
      'identityDocComplement',
      'contactPhone',
    ]);
    return validated(() => ({
      ...new InviteDirectorPipe().transform({
        identityDocNumber: input.identityDocNumber,
        identityDocComplement: input.identityDocComplement,
        givenNames: input.givenNames,
        familyNames: input.familyNames,
        email: input.email,
        ...(input.contactPhone === undefined
          ? {}
          : { contactPhone: input.contactPhone }),
      }),
      ...validateIdentityInput({
        roleCodes: () => validateOperationalRoles(input.roleCodes),
      }),
    }));
  }
}
@Injectable()
export class UpdateAccountPipe implements PipeTransform {
  transform(value: unknown) {
    const input = accountFields(value, [
      'givenNames',
      'familyNames',
      'contactPhone',
      'roleCodes',
    ]);
    return validated(() => ({
      ...validateIdentityInput({
        givenNames: () => normalizeIdentityName(input.givenNames, 'givenNames'),
        familyNames: () =>
          normalizeIdentityName(input.familyNames, 'familyNames'),
        contactPhone: () => normalizeContactPhone(input.contactPhone),
        ...(input.roleCodes === undefined
          ? {}
          : {
              roleCodes: () => validateOperationalRoles(input.roleCodes, true),
            }),
      }),
    }));
  }
}
@Injectable()
export class OperationalRolesPipe implements PipeTransform {
  transform(value: unknown) {
    const input = accountFields(value, ['roleCodes']);
    return validateIdentityInput({
      roleCodes: () => validateOperationalRoles(input.roleCodes, true),
    });
  }
}
@Injectable()
export class DisableAccountPipe implements PipeTransform {
  transform(value: unknown) {
    const input = accountFields(value, ['reason', 'confirmed']);
    return validateIdentityInput({
      reason: () => normalizeDisableReason(input.reason),
      confirmed: () => validateAccountConfirmation(input.confirmed, 'disable'),
    });
  }
}
@Injectable()
export class ResetAccountPipe implements PipeTransform {
  transform(value: unknown) {
    const input = accountFields(value, ['confirmed']);
    return validateIdentityInput({
      confirmed: () => validateAccountConfirmation(input.confirmed, 'reset'),
    });
  }
}
@Injectable()
export class ChangePasswordPipe implements PipeTransform {
  transform(value: unknown) {
    const input = accountFields(value, ['currentPassword', 'newPassword']);
    return validateIdentityInput({
      currentPassword: () => validateCurrentPassword(input.currentPassword),
      newPassword: () => validateNewPassword(input.newPassword),
    });
  }
}
@Injectable()
export class ContactPhonePipe implements PipeTransform {
  transform(value: unknown) {
    const input = accountFields(value, ['contactPhone']);
    return validateIdentityInput({
      contactPhone: () => normalizeContactPhone(input.contactPhone),
    });
  }
}

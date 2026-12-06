import { Injectable } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';
import type { SignInInput } from '../application/authentication.contracts.js';
import {
  normalizeIdentityEmail,
  validateCurrentPassword,
} from '../domain/identity-input.js';
import {
  identityFields,
  validateIdentityInput,
} from './identity-input-validation.js';

@Injectable()
export class SignInPipe implements PipeTransform<unknown, SignInInput> {
  transform(value: unknown): SignInInput {
    const fields = identityFields(value, ['email', 'password']);
    return validateIdentityInput({
      email: () => normalizeIdentityEmail(fields.email),
      password: () => validateCurrentPassword(fields.password),
    });
  }
}

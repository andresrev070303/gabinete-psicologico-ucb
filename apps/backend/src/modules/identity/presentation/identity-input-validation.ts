import { BadRequestException } from '@nestjs/common';
import { IdentityInputError } from '../domain/identity-input-error.js';
import type { IdentityInputCode } from '../domain/identity-input-error.js';

export function identityFields(
  value: unknown,
  allowed: readonly string[],
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    throw new BadRequestException('Invalid identity data.');
  return value as Record<string, unknown>;
}

export function validateIdentityInput<T extends Record<string, () => unknown>>(
  checks: T,
): { [K in keyof T]: ReturnType<T[K]> } {
  const result: Record<string, unknown> = {};
  const fieldErrors: Record<string, IdentityInputCode> = {};
  for (const [field, check] of Object.entries(checks)) {
    try {
      result[field] = check();
    } catch (error) {
      if (!(error instanceof IdentityInputError)) throw error;
      fieldErrors[field] = error.code;
    }
  }
  if (Object.keys(fieldErrors).length)
    throw new BadRequestException({
      statusCode: 400,
      code: 'validation_failed',
      message: 'Check the indicated fields.',
      fieldErrors,
    });
  return result as { [K in keyof T]: ReturnType<T[K]> };
}

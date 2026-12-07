import { BadRequestException } from '@nestjs/common';

export class InputIssue extends Error {
  constructor(
    readonly code: string,
    readonly field?: string,
  ) {
    super(code);
  }
}
export function validateFields<T extends Record<string, () => unknown>>(
  checks: T,
): { [K in keyof T]: ReturnType<T[K]> } {
  const result: Record<string, unknown> = {};
  const fieldErrors: Record<string, string> = {};
  for (const [field, check] of Object.entries(checks)) {
    try {
      result[field] = check();
    } catch (error) {
      if (!(error instanceof InputIssue)) throw error;
      fieldErrors[error.field ?? field] = error.code;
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
export function inputText(
  value: unknown,
  min: number,
  max: number,
  multiline = false,
  code = false,
): string {
  if (typeof value !== 'string')
    throw new InputIssue(value == null ? 'required' : 'invalid_text');
  if (
    Array.from(value).some((character) => {
      const point = character.charCodeAt(0);
      return (
        point === 127 ||
        (point < 32 && point !== 9 && !(multiline && [10, 13].includes(point)))
      );
    })
  )
    throw new InputIssue('invalid_text');
  let text = value.normalize('NFC').replace(/\r\n?/gu, '\n').trim();
  if (!multiline) text = text.replace(/[ \t]+/gu, ' ');
  if (!text) throw new InputIssue('required');
  const length = Array.from(text).length;
  if (length < min) throw new InputIssue('too_short');
  if (length > max) throw new InputIssue('too_long');
  if (!multiline && !/[\p{L}\p{N}]/u.test(text))
    throw new InputIssue('missing_content');
  if (code && !/^[\p{L}\p{M}\p{N} ._/-]+$/u.test(text))
    throw new InputIssue('invalid_code');
  return text;
}
export function optionalInputText(
  value: unknown,
  max: number,
  multiline = false,
  code = false,
): string | null {
  if (value == null || (typeof value === 'string' && !value.trim()))
    return null;
  return inputText(value, 1, max, multiline, code);
}
export function inputId(value: unknown): string;
export function inputId(value: unknown, optional: true): string | null;
export function inputId(value: unknown, optional = false): string | null {
  if (optional && (value == null || value === '')) return null;
  if (value == null || value === '') throw new InputIssue('required');
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(value.trim())
  )
    throw new InputIssue('invalid_choice');
  return value.trim().toLowerCase();
}
export function inputChoice<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T {
  if (value == null || value === '') throw new InputIssue('required');
  if (typeof value !== 'string' || !allowed.includes(value as T))
    throw new InputIssue('invalid_choice');
  return value as T;
}

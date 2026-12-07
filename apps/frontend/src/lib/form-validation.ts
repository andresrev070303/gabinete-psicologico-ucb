export type FormErrors = Record<string, string | undefined>;
export type TextRule = Readonly<{
  label: string;
  min?: number;
  max: number;
  optional?: boolean;
  multiline?: boolean;
  code?: boolean;
}>;
export type ValidationMessages = Readonly<
  Record<string, Readonly<Record<string, string>>>
>;

export function normalizeText(value: string, multiline = false): string {
  const text = value.normalize('NFC').replace(/\r\n?/gu, '\n').trim();
  return multiline ? text : text.replace(/[ \t]+/gu, ' ');
}
export function textMessages(rule: TextRule): Readonly<Record<string, string>> {
  return {
    required: `${rule.label} es ${rule.label.startsWith('La ') ? 'obligatoria' : 'obligatorio'}.`,
    too_short: `${rule.label} debe tener mínimo ${rule.min ?? 1} caracteres.`,
    too_long: `${rule.label} no debe superar ${rule.max} caracteres.`,
    invalid_text: `${rule.label} contiene caracteres no permitidos.`,
    missing_content: 'Incluye al menos una letra o un número.',
    invalid_code:
      'Usa letras, números, espacios, puntos, guiones, guiones bajos o barras.',
  };
}
export function getTextError(
  value: string,
  rule: TextRule,
): string | undefined {
  const messages = textMessages(rule);
  if (
    Array.from(value).some((character) => {
      const code = character.charCodeAt(0);
      return (
        code === 127 ||
        (code < 32 &&
          !(rule.multiline && [9, 10, 13].includes(code)) &&
          code !== 9)
      );
    })
  )
    return messages.invalid_text;
  const text = normalizeText(value, rule.multiline);
  if (!text) return rule.optional ? undefined : messages.required;
  const length = Array.from(text).length;
  if (length < (rule.min ?? 1)) return messages.too_short;
  if (length > rule.max) return messages.too_long;
  if (!rule.multiline && !/[\p{L}\p{N}]/u.test(text))
    return messages.missing_content;
  if (rule.code && !/^[\p{L}\p{M}\p{N} ._/-]+$/u.test(text))
    return messages.invalid_code;
  return undefined;
}
export const hasErrors = (errors: FormErrors): boolean =>
  Object.values(errors).some(Boolean);

export class FormValidationError extends Error {
  readonly fields: FormErrors;
  constructor(fields: FormErrors) {
    super(
      Object.values(fields).filter(Boolean).join(' ') ||
        'Revisa los campos indicados.',
    );
    this.name = 'FormValidationError';
    this.fields = fields;
  }
}
export function readFormValidation(
  body: unknown,
  messages: ValidationMessages,
): FormValidationError | null {
  if (
    !body ||
    typeof body !== 'object' ||
    !('fieldErrors' in body) ||
    !body.fieldErrors ||
    typeof body.fieldErrors !== 'object' ||
    Array.isArray(body.fieldErrors)
  )
    return null;
  const errors: FormErrors = {};
  for (const [field, code] of Object.entries(body.fieldErrors))
    if (
      Object.hasOwn(messages, field) &&
      typeof code === 'string' &&
      Object.hasOwn(messages[field]!, code)
    )
      errors[field] = messages[field]![code];
  return hasErrors(errors) ? new FormValidationError(errors) : null;
}

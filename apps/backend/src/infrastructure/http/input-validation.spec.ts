import { expect, it } from 'vitest';
import {
  inputText,
  optionalInputText,
  validateFields,
} from './input-validation.js';
it('normalizes Unicode and spaces without destroying meaningful punctuation or paragraphs', () => {
  expect(inputText('  Colegio  24 de Septiembre – Jose\u0301 ', 3, 200)).toBe(
    'Colegio 24 de Septiembre – José',
  );
  expect(
    optionalInputText('  Primer párrafo\r\n\r\nSegundo párrafo  ', 200, true),
  ).toBe('Primer párrafo\n\nSegundo párrafo');
  expect(optionalInputText('   ', 200)).toBeNull();
});
it('collects field issues and rejects control characters, missing content and malformed codes', () => {
  try {
    validateFields({
      title: () => inputText('  ', 3, 180),
      projectLabel: () => inputText('!', 1, 180),
      description: () => optionalInputText('a\u0000b', 2000, true),
      code: () => optionalInputText('C@2026', 60, false, true),
    });
    expect.fail('Expected validation errors');
  } catch (error) {
    expect(error).toMatchObject({
      response: {
        code: 'validation_failed',
        fieldErrors: {
          title: 'required',
          projectLabel: 'missing_content',
          description: 'invalid_text',
          code: 'invalid_code',
        },
      },
    });
  }
  expect(inputText('CONV/2026-01', 1, 60, false, true)).toBe('CONV/2026-01');
  expect(() => inputText('First\nsecond', 1, 180)).toThrow();
});

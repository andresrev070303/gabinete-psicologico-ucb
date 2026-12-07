import { expect, it } from 'vitest';
import {
  getTextError,
  normalizeText,
  readFormValidation,
  textMessages,
} from './form-validation';
const title = { label: 'El nombre', min: 3, max: 30 };
it('preserves case, accents, numbers and punctuation while normalizing external/repeated spaces and NFC', () => {
  expect(normalizeText('  Colegio  24 de Septiembre – Jose\u0301  ')).toBe(
    'Colegio 24 de Septiembre – José',
  );
  expect(getTextError('  Taller 2026: edición N.º 2 ', title)).toBeUndefined();
  expect(normalizeText('  Objetivo\r\n\r\nSegundo párrafo.  ', true)).toBe(
    'Objetivo\n\nSegundo párrafo.',
  );
});
it('distinguishes empty, short, long and meaningless text and validates optional codes', () => {
  expect(getTextError('   ', title)).toContain('obligatorio');
  expect(getTextError('ab', title)).toContain('mínimo 3');
  expect(getTextError('a'.repeat(31), title)).toContain('30');
  expect(getTextError('!!!', title)).toContain('letra o un número');
  expect(getTextError('Colegio\nNuevo', title)).toContain('no permitidos');
  expect(getTextError('a\u0000bc', title)).toContain('no permitidos');
  expect(getTextError('   ', { ...title, optional: true })).toBeUndefined();
  expect(
    getTextError('CONV/2026-01', { ...title, code: true }),
  ).toBeUndefined();
  expect(getTextError('CONV@2026', { ...title, code: true })).toContain(
    'guiones',
  );
});
it('translates only known backend validation fields and codes', () => {
  const error = readFormValidation(
    {
      fieldErrors: {
        title: 'too_short',
        secret: 'required',
        name: 'private message',
      },
    },
    { title: textMessages(title), name: textMessages(title) },
  );
  expect(error?.fields).toEqual({
    title: 'El nombre debe tener mínimo 3 caracteres.',
  });
  expect(
    readFormValidation(
      { fieldErrors: { secret: 'required' } },
      { title: textMessages(title) },
    ),
  ).toBeNull();
});

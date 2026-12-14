import { describe, expect, it } from 'vitest';
import {
  CaseIntakeError,
  normalizeConsultationReason,
  normalizeOptionalText,
  validBirthDate,
} from './case-intake.rules.js';

describe('Case intake domain rules', () => {
  it('normalizes consultation reason and collapses internal whitespace', () => {
    expect(
      normalizeConsultationReason('  Ansiedad\tpor   exa\u0301menes\r\nrecientes  '),
    ).toBe('Ansiedad por exámenes recientes');
  });

  it('normalizes optional text to null when blank', () => {
    expect(normalizeOptionalText(undefined)).toBe(null);
    expect(normalizeOptionalText(null)).toBe(null);
    expect(normalizeOptionalText('   \t ')).toBe(null);
    expect(normalizeOptionalText('  Derivacio\u0301n   externa  ')).toBe(
      'Derivación externa',
    );
  });

  it('validates ISO birth dates and rejects impossible or year-zero dates', () => {
    expect(validBirthDate('2001-05-14')).toBe(true);
    expect(validBirthDate('2000-02-29')).toBe(true);
    expect(validBirthDate('0000-01-01')).toBe(false);
    expect(validBirthDate('2001-02-29')).toBe(false);
    expect(validBirthDate('2001-13-01')).toBe(false);
    expect(validBirthDate('14/05/2001')).toBe(false);
  });

  it('preserves structured field errors and open cases on CaseIntakeError', () => {
    const error = new CaseIntakeError(
      'open_case_exists',
      { existingCaseId: 'required' },
      [{ id: 'c1', code: 'CAS-2026-000001', state: 'waiting' }],
    );
    expect(error.name).toBe('CaseIntakeError');
    expect(error.code).toBe('open_case_exists');
    expect(error.fieldErrors).toEqual({ existingCaseId: 'required' });
    expect(error.openCases).toHaveLength(1);
  });
});

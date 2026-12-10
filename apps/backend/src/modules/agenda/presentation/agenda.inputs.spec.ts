import { BadRequestException } from '@nestjs/common';
import { describe, it, expect } from 'vitest';
import {
  AgendaInputPipe,
  parseNewReservation,
  parseList,
  parseCaseSearch,
  parseHolidayList,
} from './agenda.inputs.js';
const id = '10000000-0000-4000-8000-000000000001';
const draft = {
  id,
  roomId: id,
  kind: 'practice',
  date: '2099-01-05',
  startTime: '09:00',
  endTime: '10:00',
  caseId: null,
  note: null,
};
describe('Agenda HTTP validation', () => {
  const pipe = new AgendaInputPipe(parseNewReservation);
  it('normalizes accented text and accepts meaningful numbers and punctuation', () => {
    expect(
      pipe.transform({ ...draft, note: '  Preparacio\u0301n: material 2.  ' })
        .note,
    ).toBe('Preparación: material 2.');
    expect(pipe.transform({ ...draft, note: '   ' }).note).toBe(null);
  });
  it.each([
    { bookedByAccountId: id },
    { kind: 'unknown' },
    { kind: 'session' },
    { note: 'x'.repeat(501) },
    { note: 'a\u0000b' },
    { date: '2099-02-30' },
    { startTime: '15' },
  ])('rejects invalid and privileged fields %o', (changes) => {
    expect(() => pipe.transform({ ...draft, ...changes })).toThrow(
      BadRequestException,
    );
  });
  it('bounds the calendar range and rejects unapproved search criteria', () => {
    expect(parseList({ from: '2099-01-01', to: '2099-02-12' }).cursor).toBe(
      null,
    );
    expect(() => parseList({ from: '2099-01-01', to: '2099-03-01' })).toThrow();
    expect(() => parseCaseSearch({ accountId: id })).toThrow();
    expect(parseHolidayList({ from: '2026-08-31', to: '2026-10-11' })).toEqual({
      from: '2026-08-31',
      to: '2026-10-11',
    });
    expect(() =>
      parseHolidayList({ from: '2026-01-01', to: '2026-12-31' }),
    ).toThrow();
    expect(() =>
      parseHolidayList({ from: '2026-02-30', to: '2026-03-01' }),
    ).toThrow();
    expect(() =>
      parseHolidayList({
        from: '2026-09-01',
        to: '2026-09-30',
        url: 'https://example.test',
      }),
    ).toThrow();
  });
});

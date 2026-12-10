import { expect, it } from 'vitest';
import { departmentalHolidays } from './bolivia-holidays.js';

it('includes all nine departmental anniversaries with separate same-date entries', () => {
  const items = departmentalHolidays(2027);
  expect(items).toHaveLength(9);
  expect(items.find((item) => item.department === 'Cochabamba')).toMatchObject({
    date: '2027-09-14',
    name: 'Aniversario de Cochabamba',
    scope: 'departmental',
  });
  expect(
    items
      .filter((item) => item.date === '2027-09-24')
      .map((item) => item.department),
  ).toEqual(['Santa Cruz', 'Pando']);
  expect(new Set(items.map((item) => item.id)).size).toBe(9);
});
it('does not project exceptional 2026 holidays into following years', () => {
  expect(
    departmentalHolidays(2026)
      .filter((item) => item.date === '2026-09-25')
      .map((item) => item.department),
  ).toEqual(['Santa Cruz', 'Pando']);
  expect(
    departmentalHolidays(2027).some((item) => item.date === '2027-09-25'),
  ).toBe(false);
});

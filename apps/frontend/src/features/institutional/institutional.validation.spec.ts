import { expect, it } from 'vitest';
import { validateSchedule } from './institutional.validation';
const empty = { date: '', time: '' };
const start = { date: '2026-12-01', time: '09:00' };
it('requires a complete activity start and pairs optional end dates and times', () => {
  expect(validateSchedule(empty, empty, 'activity')).toMatchObject({
    startDate: expect.any(String),
    startTime: expect.any(String),
  });
  expect(
    validateSchedule(start, { date: start.date, time: '' }, 'activity'),
  ).toHaveProperty('endTime');
  expect(
    validateSchedule(start, { date: '', time: '10:00' }, 'activity'),
  ).toHaveProperty('endDate');
  expect(validateSchedule(start, empty, 'activity')).toEqual({});
});
it('rejects impossible dates, incomplete times and reversed or equal event intervals', () => {
  for (const date of ['0000-01-01', '2026-02-29', '2026-02-30'])
    expect(
      validateSchedule({ date, time: '09:00' }, empty, 'activity'),
    ).toHaveProperty('startDate');
  expect(
    validateSchedule({ ...start, time: '09:3' }, empty, 'activity'),
  ).toHaveProperty('startTime');
  expect(
    validateSchedule(start, { ...start, time: '09:00' }, 'activity'),
  ).toHaveProperty('endTime');
  expect(
    validateSchedule(start, { date: '2026-11-30', time: '10:00' }, 'activity'),
  ).toHaveProperty('endDate');
  expect(
    validateSchedule(
      { date: '2028-02-29', time: '23:00' },
      { date: '2028-03-01', time: '01:00' },
      'activity',
    ),
  ).toEqual({});
});
it('allows planning in the future, keeps validity dates optional and inclusive, and protects completed events', () => {
  const future = { date: '2099-01-01', time: '09:00' };
  expect(validateSchedule(future, empty, 'activity')).toEqual({});
  expect(validateSchedule(future, empty, 'activity', true)).toHaveProperty(
    'startDate',
  );
  for (const kind of ['agreement', 'project'] as const) {
    expect(validateSchedule(empty, empty, kind)).toEqual({});
    expect(validateSchedule(empty, start, kind)).toHaveProperty('startDate');
    expect(validateSchedule(start, start, kind)).toEqual({});
    expect(
      validateSchedule(start, { date: '2026-11-30', time: '' }, kind),
    ).toHaveProperty('endDate');
  }
});

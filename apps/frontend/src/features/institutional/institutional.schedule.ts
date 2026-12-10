import type { RecordKind } from './institutional.types';
import { dateInput, scheduleValue } from './institutional.presentation';

export type ScheduleInput = Readonly<{
  date: string;
  time: string;
}>;

import { clockPattern } from '../../lib/clock-input';
export { clockPattern, formatClockInput } from '../../lib/clock-input';
const clockExpression = new RegExp(`^${clockPattern}$`, 'u');

export function readSchedule(
  value: string | null,
  kind: RecordKind,
): ScheduleInput {
  if (!value) return { date: '', time: '' };
  const local = dateInput(value, kind);
  if (kind !== 'activity') return { date: local, time: '' };
  return {
    date: local.slice(0, 10),
    time: local.slice(11, 16),
  };
}

export function validCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith('0000'))
    return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

/** UI conversion only: the API still receives the same UTC timestamps or calendar dates. */
export function serializeSchedule(
  value: ScheduleInput,
  kind: RecordKind,
): string | null {
  if (!validCalendarDate(value.date)) return null;
  if (kind !== 'activity') return value.date;
  if (!clockExpression.test(value.time)) return null;
  const local = `${value.date}T${value.time}`;
  return scheduleValue(local, kind);
}

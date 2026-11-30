import { describe, expect, it } from 'vitest';
import { greetingFor } from './greeting';

describe('Greeting in Bolivia', () => {
  it.each([
    ['2026-11-29T09:59:00Z', 'Buenas noches'],
    ['2026-11-29T10:00:00Z', 'Buenos días'],
    ['2026-11-29T15:59:00Z', 'Buenos días'],
    ['2026-11-29T16:00:00Z', 'Buenas tardes'],
    ['2026-11-29T22:59:00Z', 'Buenas tardes'],
    ['2026-11-29T23:00:00Z', 'Buenas noches'],
    ['2026-11-30T02:00:00Z', 'Buenas noches'],
  ])(
    'chooses the greeting at %s independently of browser timezone',
    (time, expected) => {
      expect(greetingFor(new Date(time))).toBe(expected);
    },
  );
});

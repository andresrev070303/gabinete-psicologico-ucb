import { describe, it, expect } from 'vitest';
import {
  schedule,
  assertEditable,
  canReadAgenda,
  canSeePatientName,
  canReadAllPatientNames,
  AgendaError,
} from './agenda.rules.js';
const identity = {
  accountId: 'owner',
  roles: ['assistant'],
  permissions: ['agenda.read', 'agenda.reserve_own'],
};
describe('Room booking rules', () => {
  it('uses Bolivia time and permits up to two hours, including adjacent boundary times', () => {
    expect(
      schedule('2099-01-05', '09:00', '11:00', '2026-12-09T10:00:00Z'),
    ).toEqual({
      startsAt: '2099-01-05T13:00:00.000Z',
      endsAt: '2099-01-05T15:00:00.000Z',
    });
  });
  it.each([
    ['2099-02-30', '09:00', '10:00'],
    ['2099-01-04', '09:00', '10:00'],
    ['2099-01-05', '25:00', '10:00'],
    ['2099-01-05', '09:00', '09:60'],
    ['2099-01-05', '23:30', '00:30'],
    ['2099-01-05', '09:00', '09:00'],
    ['2099-01-05', '09:00', '11:01'],
    ['2000-01-03', '09:00', '10:00'],
  ])(
    'rejects impossible, Sunday, past, overnight and oversized schedules %s %s %s',
    (date, start, end) => {
      expect(() => schedule(date, start, end, '2026-12-09T10:00:00Z')).toThrow(
        AgendaError,
      );
    },
  );
  it('distinguishes past date from past start time on the current day', () => {
    try {
      schedule('2026-12-10', '15:05', '16:05', '2026-12-14T18:16:00Z');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(AgendaError);
      expect((error as AgendaError).fieldErrors).toEqual({ date: 'past_date' });
    }
    try {
      schedule('2026-12-14', '13:00', '14:00', '2026-12-14T18:16:00Z');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(AgendaError);
      expect((error as AgendaError).fieldErrors).toEqual({
        startTime: 'past_start',
      });
    }
  });
  it('requires explicit permissions and limits global patient access to Director', () => {
    expect(canReadAgenda(identity)).toBe(true);
    expect(
      canReadAgenda({
        roles: ['administrator'],
        permissions: identity.permissions,
      }),
    ).toBe(false);
    expect(canReadAgenda({ roles: ['psychologist'], permissions: [] })).toBe(
      false,
    );
    expect(
      canReadAllPatientNames({
        ...identity,
        permissions: [...identity.permissions, 'agenda.read_patient'],
      }),
    ).toBe(false);
    expect(canSeePatientName(identity)).toBe(true);
    expect(canSeePatientName({ ...identity, roles: ['psychologist'] })).toBe(
      true,
    );
    expect(
      canSeePatientName({ ...identity, permissions: ['agenda.read'] }),
    ).toBe(false);
    expect(canSeePatientName({ ...identity, roles: ['administrator'] })).toBe(
      false,
    );
    expect(canSeePatientName({ ...identity, roles: ['director'] })).toBe(false);
    expect(
      canReadAllPatientNames({
        ...identity,
        roles: ['director'],
        permissions: ['agenda.read', 'agenda.read_patient'],
      }),
    ).toBe(true);
  });
  it('allows Director coordination while protecting historical and other-owned reservations', () => {
    const reservation = {
      bookedByAccountId: 'another',
      startsAt: '2099-01-05T13:00:00Z',
      status: 'scheduled',
      managed: true,
    };
    expect(() =>
      assertEditable(identity, reservation, '2026-12-09T10:00:00Z'),
    ).toThrow(AgendaError);
    const director = {
      ...identity,
      roles: ['director'],
      permissions: [...identity.permissions, 'agenda.manage_all'],
    };
    expect(() =>
      assertEditable(director, reservation, '2026-12-09T10:00:00Z'),
    ).not.toThrow();
    expect(() =>
      assertEditable(
        director,
        { ...reservation, startsAt: '2020-01-01T13:00:00Z' },
        '2026-12-09T10:00:00Z',
      ),
    ).toThrow(AgendaError);
  });
});

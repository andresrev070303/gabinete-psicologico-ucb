// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgendaCalendar } from './AgendaCalendar';
import { boliviaToday, monthDays } from './agenda.calendar';
import * as api from './agenda.api';
vi.mock('./agenda.api', () => ({
  getRooms: vi.fn(async () => []),
  getReservations: vi.fn(async () => []),
  getHolidays: vi.fn(async () => ({
    items: [],
    nationalStatus: 'available',
    nationalUpdatedAt: null,
    departmentalStatus: 'not_configured',
    departmentalUpdatedAt: null,
  })),
}));
const identity = {
  accountId: 'test',
  givenNames: 'Test',
  familyNames: 'User',
  email: 'test@example.test',
  roles: ['psychologist'],
  permissions: ['agenda.read', 'agenda.reserve_own'],
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
describe('Agenda calendar', () => {
  it('uses the current date in Bolivia, including the UTC date boundary', () => {
    expect(boliviaToday(new Date('2026-12-01T02:00:00Z'))).toBe('2026-11-30');
  });
  it('displays national and departmental labels without blocking a departmental reservation date', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-08-01T16:00:00Z'));
    vi.mocked(api.getRooms).mockResolvedValueOnce([
      { id: 'room', name: 'Sala 1', kind: 'consultation' },
    ]);
    const data = {
      items: [
        {
          id: 'national',
          date: '2026-08-06',
          name: 'Día de la Independencia',
          scope: 'national' as const,
          department: null,
        },
        {
          id: 'departmental',
          date: '2026-09-14',
          name: 'Aniversario de Cochabamba',
          scope: 'departmental' as const,
          department: 'Cochabamba',
        },
      ],
      nationalStatus: 'available' as const,
      nationalUpdatedAt: '2026-08-01T12:00:00Z',
      departmentalStatus: 'available' as const,
      departmentalUpdatedAt: '2026-08-01T12:00:00Z',
    };
    vi.mocked(api.getHolidays)
      .mockResolvedValueOnce(data)
      .mockResolvedValueOnce(data);
    render(<AgendaCalendar identity={identity} />);
    expect(await screen.findByText('Día de la Independencia')).toBeDefined();
    expect(screen.getByText('Feriado nacional')).toBeDefined();
    expect(screen.queryByText('Aniversario de Cochabamba')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mes siguiente' }));
    expect(await screen.findByText('Aniversario de Cochabamba')).toBeDefined();
    expect(
      screen.getByText('Feriado departamental · Cochabamba'),
    ).toBeDefined();
    expect(
      (
        screen.getByRole('button', {
          name: 'Reservar el 2026-09-14',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });
  it('keeps room reservations usable when holiday lookup fails', async () => {
    vi.mocked(api.getRooms).mockResolvedValueOnce([
      { id: 'room', name: 'Sala 1', kind: 'consultation' },
    ]);
    vi.mocked(api.getHolidays).mockRejectedValueOnce(
      new Error('Public provider unavailable'),
    );
    render(<AgendaCalendar identity={identity} />);
    await screen.findByText('No se pudieron consultar los feriados.');
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: '+ Reservar',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    expect(screen.getByRole('table')).toBeDefined();
    expect(
      screen.getByRole('button', { name: 'Reintentar feriados' }),
    ).toBeDefined();
  });
  it.each([
    [
      'not_configured',
      'Feriados departamentales: fechas habituales, sin sincronización externa.',
    ],
    [
      'fallback',
      'No se pudieron verificar todos los feriados departamentales. Se muestran fechas habituales donde faltan datos.',
    ],
    ['stale', 'Se muestran los últimos feriados departamentales disponibles.'],
  ] as const)(
    'keeps reservations available when departmental holiday source status is %s',
    async (departmentalStatus, message) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-09-01T16:00:00Z'));
      vi.mocked(api.getRooms).mockResolvedValueOnce([
        { id: 'room', name: 'Sala 1', kind: 'consultation' },
      ]);
      vi.mocked(api.getHolidays).mockResolvedValueOnce({
        items: [],
        nationalStatus: 'available',
        nationalUpdatedAt: null,
        departmentalStatus,
        departmentalUpdatedAt:
          departmentalStatus === 'not_configured'
            ? null
            : '2026-09-01T12:00:00Z',
      });
      render(<AgendaCalendar identity={identity} />);
      const table = await screen.findByRole('table', {
        name: 'septiembre de 2026',
      });
      expect(table).toBeDefined();
      expect(
        (
          screen.getByRole('button', {
            name: 'Reservar el 2026-09-14',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false);
      expect(screen.queryByText(message, { exact: false })).toBeNull();
    },
  );
  it('refreshes holidays automatically while the calendar remains open', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const calls = vi.mocked(api.getHolidays).mock.calls.length;
    render(<AgendaCalendar identity={identity} />);
    await waitFor(() =>
      expect(api.getHolidays).toHaveBeenCalledTimes(calls + 1),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_600_000);
    });
    expect(api.getHolidays).toHaveBeenCalledTimes(calls + 2);
  });
  it('builds Monday-first weeks with leap days and adjacent dates', () => {
    const november = monthDays(new Date('2026-11-01T00:00:00Z'));
    expect(november).toHaveLength(42);
    expect(november[0]).toEqual({
      date: '2026-10-26',
      day: 26,
      inMonth: false,
    });
    expect(november.filter((day) => day.inMonth)).toHaveLength(30);
    const february = monthDays(new Date('2028-02-01T00:00:00Z'));
    expect(february.filter((day) => day.inMonth)).toHaveLength(29);
    expect(
      february.some((day) => day.date === '2028-02-29' && day.inMonth),
    ).toBe(true);
  });
  it('opens in month view and retains navigation across years and the complete visible range', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-28T16:00:00Z'));
    const { container } = render(<AgendaCalendar identity={identity} />);
    expect(screen.queryByRole('button', { name: /^Semana$/u })).toBeNull();
    expect(
      screen.queryByRole('group', { name: 'Vista del calendario' }),
    ).toBeNull();
    expect(api.getReservations).toHaveBeenLastCalledWith(
      '2026-10-26',
      '2026-12-06',
      '',
      expect.any(AbortSignal),
    );
    expect(await screen.findByRole('table', { name: 'noviembre de 2026' })).toBeDefined();
    expect(
      container
        .querySelector('time[aria-current="date"]')
        ?.getAttribute('datetime'),
    ).toBe('2026-11-28');
    fireEvent.click(screen.getByRole('button', { name: 'Mes siguiente' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mes siguiente' }));
    expect(screen.getByRole('table', { name: 'enero de 2027' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Mes anterior' }));
    expect(
      screen.getByRole('table', { name: 'diciembre de 2026' }),
    ).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }));
    expect(
      screen.getByRole('table', { name: 'noviembre de 2026' }),
    ).toBeDefined();
    expect(screen.getByRole('button', { name: '+ Reservar' })).toBeDefined();
    vi.setSystemTime(new Date('2026-12-01T04:00:00Z'));
    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }));
    expect(
      screen.getByRole('table', { name: 'diciembre de 2026' }),
    ).toBeDefined();
    expect(
      container
        .querySelector('time[aria-current="date"]')
        ?.getAttribute('datetime'),
    ).toBe('2026-12-01');
  });
});

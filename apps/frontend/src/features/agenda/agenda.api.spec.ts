// @vitest-environment happy-dom
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import {
  getRooms,
  getReservations,
  getCases,
  saveReservation,
  cancelReservation,
  getHolidays,
} from './agenda.api';
import { FormValidationError } from '../../lib/form-validation';
const fetcher = vi.fn<typeof fetch>();
const signal = () => new AbortController().signal;
it('reads informational holidays through the same backend API prefix and validates their scope', async () => {
  fetcher.mockResolvedValueOnce(
    Response.json({
      items: [
        {
          id: 'holiday',
          date: '2026-09-14',
          name: 'Aniversario de Cochabamba',
          scope: 'departmental',
          department: 'Cochabamba',
        },
      ],
      nationalStatus: 'available',
      nationalUpdatedAt: null,
      departmentalStatus: 'available',
      departmentalUpdatedAt: '2026-09-01T12:00:00Z',
    }),
  );
  expect(
    (await getHolidays('2026-08-31', '2026-10-11', signal())).items[0]?.name,
  ).toBe('Aniversario de Cochabamba');
  const url = new URL(String(fetcher.mock.calls[0]![0]));
  expect(url.pathname).toBe('/api/agenda/holidays');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    from: '2026-08-31',
    to: '2026-10-11',
  });
  fetcher.mockResolvedValueOnce(
    Response.json({
      items: [
        {
          id: 'x',
          date: '2026-09-14',
          name: 'Unexpected',
          scope: 'institutional',
          department: null,
        },
      ],
      nationalStatus: 'available',
      nationalUpdatedAt: null,
      departmentalStatus: 'available',
      departmentalUpdatedAt: null,
    }),
  );
  await expect(
    getHolidays('2026-08-31', '2026-10-11', signal()),
  ).rejects.toThrow('datos inesperados');
});
const reservation = {
  id: 'booking',
  roomId: 'room',
  roomName: 'Sala 1',
  bookedByAccountId: 'owner',
  bookedByName: 'Colega',
  startsAt: '2099-01-05T13:00:00Z',
  endsAt: '2099-01-05T14:00:00Z',
  status: 'scheduled',
  version: 1,
  managed: true,
};
beforeEach(() => {
  vi.stubGlobal('fetch', fetcher);
  vi.stubEnv('VITE_API_URL', '/api');
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it('keeps room requests beneath the configured same-origin API prefix', async () => {
  fetcher.mockResolvedValue(
    Response.json([{ id: 'room', name: 'Sala 1', kind: 'consultation' }]),
  );
  expect(await getRooms(signal())).toHaveLength(1);
  expect(new URL(String(fetcher.mock.calls[0]![0])).pathname).toBe(
    '/api/agenda/rooms',
  );
  expect(fetcher.mock.calls[0]![1]?.credentials).toBe('same-origin');
});
it('loads all keyset pages for the visible window and room', async () => {
  fetcher
    .mockResolvedValueOnce(
      Response.json({ items: [reservation], nextCursor: 'next-page' }),
    )
    .mockResolvedValueOnce(
      Response.json({
        items: [{ ...reservation, id: 'another' }],
        nextCursor: null,
      }),
    );
  const result = await getReservations(
    '2099-01-05',
    '2099-01-11',
    'room',
    signal(),
  );
  expect(result.map((item) => item.id)).toEqual(['booking', 'another']);
  const url = new URL(String(fetcher.mock.calls[1]![0]));
  expect(url.pathname).toBe('/api/agenda/reservations');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    from: '2099-01-05',
    to: '2099-01-11',
    roomId: 'room',
    cursor: 'next-page',
  });
});
it('sends patient lookup text in the request body instead of the URL', async () => {
  fetcher.mockResolvedValue(
    Response.json([{ id: 'case', code: 'DEMO-AGENDA-001' }]),
  );
  await getCases('DEMO-AGENDA-001', signal());
  const [url, options] = fetcher.mock.calls[0]!;
  expect(new URL(String(url)).pathname).toBe('/api/agenda/cases/search');
  expect(String(url)).not.toContain('DEMO-AGENDA-001');
  expect(options?.method).toBe('POST');
  expect(JSON.parse(String(options?.body))).toEqual({
    search: 'DEMO-AGENDA-001',
  });
});
it('sends creation identity and edit/cancel versions through the correct routes', async () => {
  fetcher.mockImplementation(async () =>
    Response.json({ reservation, canEdit: true }),
  );
  const draft = {
    roomId: 'room',
    kind: 'practice' as const,
    date: '2099-01-05',
    startTime: '09:00',
    endTime: '10:00',
    caseId: null,
    note: null,
  };
  await saveReservation(draft, signal(), 'booking');
  await saveReservation(draft, signal(), 'booking', 1);
  await cancelReservation('booking', 1, signal());
  expect(
    fetcher.mock.calls.map(([url]) => new URL(String(url)).pathname),
  ).toEqual([
    '/api/agenda/reservations',
    '/api/agenda/reservations/booking',
    '/api/agenda/reservations/booking/cancel',
  ]);
  expect(fetcher.mock.calls.map(([, options]) => options?.method)).toEqual([
    'POST',
    'PATCH',
    'POST',
  ]);
  expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body)).id).toBe(
    'booking',
  );
  expect(JSON.parse(String(fetcher.mock.calls[1]![1]?.body)).version).toBe(1);
});
it('preserves actionable backend field errors for the modal', async () => {
  fetcher.mockResolvedValue(
    Response.json(
      { code: 'validation_failed', fieldErrors: { roomId: 'required' } },
      { status: 400 },
    ),
  );
  await expect(
    saveReservation(
      {
        roomId: '',
        kind: 'practice',
        date: '2099-01-05',
        startTime: '09:00',
        endTime: '10:00',
        caseId: null,
        note: null,
      },
      signal(),
      'booking',
    ),
  ).rejects.toBeInstanceOf(FormValidationError);
});

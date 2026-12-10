import { beforeEach, expect, it, vi } from 'vitest';
import {
  CalendarificHolidaySource,
  parseCalendarificHolidays,
} from './calendarific-holiday-source.js';

const day = 86_400_000;
const initialTime = Date.parse('2026-09-01T12:00:00Z');
const holiday = (changes: Record<string, unknown> = {}) => ({
  name: 'Cochabamba Day',
  country: { id: 'bo', name: 'Bolivia' },
  date: { iso: '2026-09-14' },
  type: ['Local holiday'],
  locations: 'Cochabamba',
  states: [{ iso: 'bo-c', name: 'Cochabamba' }],
  ...changes,
});
const payload = (...items: unknown[]) => ({
  meta: { code: 200 },
  response: { holidays: items },
});
const response = (...items: unknown[]) => Response.json(payload(...items));
const request = vi.fn<typeof fetch>();
beforeEach(() => {
  request.mockReset();
});

it('reads regional public holidays and excludes national events, observances and Urkupiña', () => {
  const items = parseCalendarificHolidays(
    payload(
      holiday(),
      holiday(),
      holiday({
        name: 'National',
        type: ['National holiday'],
        states: 'All',
        locations: 'All',
      }),
      holiday({ name: 'Local celebration', type: ['Local observance'] }),
      holiday({ name: 'Virgen de Urkupiña' }),
    ),
    2026,
  );
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({
    date: '2026-09-14',
    name: 'Aniversario de Cochabamba',
    scope: 'departmental',
    department: 'Cochabamba',
  });
});
it('keeps separate regions on a shared date and names new holidays in Spanish', () => {
  const items = parseCalendarificHolidays(
    payload(
      holiday({
        name: 'Special public holiday',
        date: { iso: '2026-09-25' },
        states: [{ iso: 'bo-s' }, { iso: 'bo-n' }],
      }),
    ),
    2026,
  );
  expect(items.map((item) => [item.department, item.name])).toEqual([
    ['Santa Cruz', 'Feriado departamental de Santa Cruz'],
    ['Pando', 'Feriado departamental de Pando'],
  ]);
  expect(new Set(items.map((item) => item.id)).size).toBe(2);
  expect(
    parseCalendarificHolidays(
      payload(
        holiday({
          name: 'Feriado extraordinario',
          states: undefined,
          locations: 'Potosi, El Beni',
        }),
      ),
      2026,
    ).map((item) => item.department),
  ).toEqual(['Potosí', 'Beni']);
});
it.each([
  {},
  { meta: { code: 429 }, response: [] },
  payload(holiday({ date: { iso: '2026-02-30' } })),
  payload(holiday({ date: { iso: '2027-09-14' } })),
  payload(holiday({ country: { id: 'us' } })),
  payload(holiday({ states: [{ iso: 'us-ca' }] })),
  payload(holiday({ states: [{ iso: 'us-ca', name: 'Cochabamba' }] })),
  payload(holiday({ states: undefined, locations: 'constructor' })),
  payload(holiday({ name: '' })),
  payload(holiday({ type: [false] })),
])(
  'rejects malformed data or dates outside the requested country/year',
  (value) => {
    expect(() => parseCalendarificHolidays(value, 2026)).toThrow();
  },
);
it('accepts the verified 2027 payload shape and preserves its Spanish names', () => {
  const data = parseCalendarificHolidays(
    payload(
      holiday({
        name: 'Efeméride departamental de Oruro',
        date: { iso: '2027-02-10' },
        locations: 'O',
        states: [
          {
            id: 5222823,
            abbrev: 'O',
            name: 'Oruro',
            exception: null,
            iso: 'bo-o',
          },
        ],
      }),
    ),
    2027,
  );
  expect(data[0]).toMatchObject({
    name: 'Efeméride departamental de Oruro',
    department: 'Oruro',
    date: '2027-02-10',
  });
  expect(
    parseCalendarificHolidays(
      payload(holiday({ states: [], locations: 'C' })),
      2026,
    )[0]?.department,
  ).toBe('Cochabamba');
});
it('uses only the server-side fixed endpoint and coalesces concurrent requests per year', async () => {
  request.mockResolvedValue(response(holiday()));
  const source = new CalendarificHolidaySource(
    'test-only-key',
    request,
    () => initialTime,
  );
  const [first, second] = await Promise.all([
    source.load(2026),
    source.load(2026),
  ]);
  expect(first).toEqual(second);
  expect(first.status).toBe('available');
  await source.load(2026);
  expect(request).toHaveBeenCalledOnce();
  const [input, options] = request.mock.calls[0]!;
  if (!(input instanceof URL)) throw new Error('Expected a URL request');
  const url = input;
  expect(url.origin + url.pathname).toBe(
    'https://calendarific.com/api/v2/holidays',
  );
  expect(Object.fromEntries(url.searchParams)).toEqual({
    api_key: 'test-only-key',
    country: 'BO',
    year: '2026',
    type: 'local',
    language: 'es',
  });
  expect(options).toMatchObject({
    redirect: 'error',
    signal: expect.any(AbortSignal),
  });
  expect(JSON.stringify(first)).not.toContain('test-only-key');
});
it('refreshes after a day and replaces moved dates instead of appending them', async () => {
  let now = initialTime;
  request
    .mockResolvedValueOnce(response(holiday()))
    .mockResolvedValueOnce(response(holiday({ date: { iso: '2026-09-15' } })));
  const source = new CalendarificHolidaySource(
    'test-only-key',
    request,
    () => now,
  );
  expect((await source.load(2026)).items[0]?.date).toBe('2026-09-14');
  now += day;
  expect((await source.load(2026)).items.map((item) => item.date)).toEqual([
    '2026-09-15',
  ]);
  expect(request).toHaveBeenCalledTimes(2);
});
it('uses a bounded stale copy with six-hour retries, then falls back after seven days', async () => {
  let now = initialTime;
  request
    .mockResolvedValueOnce(response(holiday()))
    .mockRejectedValue(new Error('Network unavailable'));
  const source = new CalendarificHolidaySource(
    'test-only-key',
    request,
    () => now,
  );
  await source.load(2026);
  now += day;
  expect((await source.load(2026)).status).toBe('stale');
  await source.load(2026);
  expect(request).toHaveBeenCalledTimes(2);
  now += 6 * 3_600_000;
  await source.load(2026);
  expect(request).toHaveBeenCalledTimes(3);
  now += 7 * day;
  expect(await source.load(2026)).toEqual({
    items: [],
    status: 'unavailable',
    updatedAt: null,
  });
});
it('does not fetch without a key or for years outside the bounded window', async () => {
  expect(
    (await new CalendarificHolidaySource(undefined, request).load(2026)).status,
  ).toBe('not_configured');
  const source = new CalendarificHolidaySource(
    'test-only-key',
    request,
    () => initialTime,
  );
  for (const year of [1900, 2024, 2028, 2026.5, NaN])
    expect((await source.load(year)).status).toBe('unavailable');
  expect(request).not.toHaveBeenCalled();
});
it.each([401, 403, 429])(
  'pauses all years for a day after authentication or quota errors (%s)',
  async (status) => {
    request.mockResolvedValueOnce(new Response('', { status }));
    const source = new CalendarificHolidaySource(
      'test-only-key',
      request,
      () => initialTime,
    );
    expect((await source.load(2026)).status).toBe('unavailable');
    await source.load(2025);
    await source.load(2027);
    expect(request).toHaveBeenCalledOnce();
  },
);
it('bounds downloads and rejects wrong content types, invalid JSON and API error bodies', async () => {
  for (const value of [
    new Response('html', { headers: { 'content-type': 'text/html' } }),
    new Response('x'.repeat(512 * 1024 + 1), {
      headers: { 'content-type': 'application/json' },
    }),
    new Response('invalid', {
      headers: { 'content-type': 'application/json' },
    }),
    Response.json({ meta: { code: 429 }, response: [] }),
  ]) {
    request.mockResolvedValueOnce(value);
    const source = new CalendarificHolidaySource(
      'test-only-key',
      request,
      () => initialTime,
    );
    expect((await source.load(2026)).status).toBe('unavailable');
  }
});

import { beforeEach, expect, it, vi } from 'vitest';
import {
  GoogleHolidaySource,
  googleHolidayUrl,
  parseGoogleHolidays,
} from './google-holiday-source.js';

const event = (changes = '') =>
  `BEGIN:VEVENT\r\nUID:test@google.com\r\nDTSTART;VALUE=DATE:20260806\r\nDTEND;VALUE=DATE:20260807\r\nDESCRIPTION:Día festivo\r\nSUMMARY:Día de la Indepen\r\n dencia\r\n${changes}END:VEVENT\r\n`;
const calendar = (...events: string[]) =>
  `BEGIN:VCALENDAR\r\n${events.join('')}END:VCALENDAR\r\n`;
const response = (content = calendar(event())) =>
  new Response(content, {
    headers: { 'content-type': 'text/calendar; charset=utf-8' },
  });
const request = vi.fn<typeof fetch>();
beforeEach(() => {
  request.mockReset();
});

it('unfolds iCalendar lines and excludes observances and cancelled events', () => {
  const data = parseGoogleHolidays(
    calendar(
      event(),
      event('DESCRIPTION:Celebración\\nOtra fecha\r\nUID:observance\r\n'),
      event('STATUS:CANCELLED\r\nUID:cancelled\r\n'),
    ),
  );
  expect(data).toEqual([
    {
      id: 'google:test@google.com:2026-08-06',
      date: '2026-08-06',
      name: 'Día de la Independencia',
      scope: 'national',
      department: null,
    },
  ]);
});
it('unescapes text and expands exclusive-end all-day dates without shifting timezone', () => {
  const data = parseGoogleHolidays(
    calendar(
      event(
        'SUMMARY:Nombre\\, parte\\; otra\\nLínea\r\nDTEND;VALUE=DATE:20260808\r\n',
      ),
    ),
  );
  expect(data.map((item) => item.date)).toEqual(['2026-08-06', '2026-08-07']);
  expect(data[0]?.name).toBe('Nombre, parte; otra Línea');
});
it.each([
  'not a calendar',
  calendar(event('DTSTART;VALUE=DATE:20260230\r\n')),
  calendar(event('DTEND;VALUE=DATE:20260806\r\n')),
  calendar(event('RRULE:FREQ=YEARLY\r\n')),
  calendar(event('DTEND;VALUE=DATE:20261231\r\n')),
  'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nEND:VCALENDAR',
])('rejects malformed or unsupported feed data', (content) => {
  expect(() => parseGoogleHolidays(content)).toThrow();
});
it('coalesces concurrent requests, caches for a day and calls only the fixed public URL', async () => {
  request.mockResolvedValue(response());
  const source = new GoogleHolidaySource(request, () => 1000);
  const values = await Promise.all([source.load(), source.load()]);
  expect(values[0]).toEqual(values[1]);
  expect(values[0].status).toBe('available');
  await source.load();
  expect(request).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith(
    googleHolidayUrl,
    expect.objectContaining({
      redirect: 'error',
      signal: expect.any(AbortSignal),
    }),
  );
});
it('returns a bounded stale copy after errors and backs off retrying', async () => {
  let now = 1000;
  request
    .mockResolvedValueOnce(response())
    .mockRejectedValue(new Error('Network failed'));
  const source = new GoogleHolidaySource(request, () => now);
  await source.load();
  now += 86_400_001;
  expect((await source.load()).status).toBe('stale');
  await source.load();
  expect(request).toHaveBeenCalledTimes(2);
  now += 7 * 86_400_000;
  expect(await source.load()).toEqual({
    items: [],
    status: 'unavailable',
    updatedAt: null,
  });
});
it('fails independently on missing, oversized, redirected or invalid responses', async () => {
  for (const result of [
    new Response('failure', { status: 503 }),
    new Response('html', { headers: { 'content-type': 'text/html' } }),
    response('x'.repeat(512 * 1024 + 1)),
    response('invalid'),
  ]) {
    request.mockResolvedValueOnce(result);
    expect((await new GoogleHolidaySource(request).load()).status).toBe(
      'unavailable',
    );
  }
});

import { validDate } from '../domain/agenda.rules.js';
import type { Holiday } from '../domain/bolivia-holidays.js';
import type {
  NationalHolidaySnapshot,
  NationalHolidaySource,
} from '../application/holiday.service.js';

export const googleHolidayUrl =
  'https://calendar.google.com/calendar/ical/es.bo%23holiday%40group.v.calendar.google.com/public/basic.ics';
const maximumBytes = 512 * 1024;
const day = 86_400_000;

function text(value: string): string {
  return value
    .replace(/\\([nN,;\\])/gu, (_, character: string) =>
      /[nN]/u.test(character) ? '\n' : character,
    )
    .normalize('NFC');
}
function date(value: string | undefined): string {
  if (!value || !/^\d{8}$/u.test(value))
    throw new Error('Invalid holiday date');
  const result = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}`;
  if (!validDate(result)) throw new Error('Invalid holiday date');
  return result;
}

/** Only the all-day, non-recurring VEVENT subset emitted by this fixed feed. */
export function parseGoogleHolidays(content: string): readonly Holiday[] {
  if (
    !/^BEGIN:VCALENDAR\r?\n/u.test(content) ||
    !/END:VCALENDAR\s*$/u.test(content)
  )
    throw new Error('Invalid holiday calendar');
  const items = new Map<string, Holiday>();
  let event: Map<string, string> | null = null;
  for (const line of content.replace(/\r?\n[ \t]/gu, '').split(/\r?\n/u)) {
    if (line === 'BEGIN:VEVENT') {
      if (event) throw new Error('Nested holiday event');
      event = new Map();
    } else if (line === 'END:VEVENT') {
      if (!event) throw new Error('Invalid holiday event');
      if (
        event.get('STATUS') !== 'CANCELLED' &&
        text(event.get('DESCRIPTION') ?? '').split('\n')[0] === 'Día festivo'
      ) {
        if (
          event.has('RRULE') ||
          event.has('RDATE') ||
          event.has('RECURRENCE-ID')
        )
          throw new Error('Unsupported holiday recurrence');
        const start = date(event.get('DTSTART;VALUE=DATE'));
        const end = date(event.get('DTEND;VALUE=DATE'));
        const name = text(event.get('SUMMARY') ?? '')
          .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
          .trim();
        const uid = event.get('UID');
        const days = (Date.parse(end) - Date.parse(start)) / day;
        if (
          !name ||
          name.length > 240 ||
          !uid ||
          uid.length > 400 ||
          days < 1 ||
          days > 31
        )
          throw new Error('Invalid holiday event');
        for (let offset = 0; offset < days; offset++) {
          const current = new Date(Date.parse(start) + offset * day)
            .toISOString()
            .slice(0, 10);
          const id = `google:${uid}:${current}`;
          items.set(id, {
            id,
            date: current,
            name,
            scope: 'national',
            department: null,
          });
        }
      }
      event = null;
    } else if (event) {
      const separator = line.indexOf(':');
      if (separator > 0)
        event.set(
          line.slice(0, separator).toUpperCase(),
          line.slice(separator + 1),
        );
    }
  }
  if (event || !items.size)
    throw new Error('Holiday calendar has no usable events');
  return [...items.values()];
}

export class GoogleHolidaySource implements NationalHolidaySource {
  private cached: { items: readonly Holiday[]; fetchedAt: number } | null =
    null;
  private nextAttemptAt = 0;
  private inFlight: Promise<NationalHolidaySnapshot> | null = null;
  private failed = false;
  constructor(
    private readonly request: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  load(): Promise<NationalHolidaySnapshot> {
    if (this.inFlight) return this.inFlight;
    if (this.now() < this.nextAttemptAt)
      return Promise.resolve(this.snapshot());
    this.inFlight = this.refresh().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }
  private snapshot(): NationalHolidaySnapshot {
    if (!this.cached || this.now() - this.cached.fetchedAt > 7 * day)
      return { items: [], status: 'unavailable', updatedAt: null };
    return {
      items: this.cached.items,
      status: this.failed ? 'stale' : 'available',
      updatedAt: new Date(this.cached.fetchedAt).toISOString(),
    };
  }
  private async refresh(): Promise<NationalHolidaySnapshot> {
    try {
      const response = await this.request(googleHolidayUrl, {
        signal: AbortSignal.timeout(8000),
        redirect: 'error',
      });
      if (
        !response.ok ||
        !response.headers.get('content-type')?.startsWith('text/calendar') ||
        Number(response.headers.get('content-length')) > maximumBytes ||
        !response.body
      )
        throw new Error('Holiday source unavailable');
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let content = '',
        bytes = 0;
      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          bytes += chunk.value.byteLength;
          if (bytes > maximumBytes) {
            await reader.cancel();
            throw new Error('Holiday calendar is too large');
          }
          content += decoder.decode(chunk.value, { stream: true });
        }
        content += decoder.decode();
      } finally {
        reader.releaseLock();
      }
      this.cached = {
        items: parseGoogleHolidays(content),
        fetchedAt: this.now(),
      };
      this.failed = false;
      this.nextAttemptAt = this.now() + day;
    } catch {
      this.failed = true;
      this.nextAttemptAt = this.now() + 5 * 60_000;
    }
    return this.snapshot();
  }
}

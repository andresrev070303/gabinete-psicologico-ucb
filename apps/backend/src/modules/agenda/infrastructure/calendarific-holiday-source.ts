import { createHash } from 'node:crypto';
import { validDate } from '../domain/agenda.rules.js';
import type { Holiday } from '../domain/bolivia-holidays.js';
import type {
  DepartmentalHolidaySnapshot,
  DepartmentalHolidaySource,
} from '../application/holiday.service.js';

// Contract: https://calendarific.com/api-documentation (REST v2).
const endpoint = 'https://calendarific.com/api/v2/holidays';
const day = 86_400_000;
const maximumBytes = 512 * 1024;
const departments: Readonly<Record<string, string>> = {
  'bo-b': 'Beni',
  'bo-c': 'Cochabamba',
  'bo-h': 'Chuquisaca',
  'bo-l': 'La Paz',
  'bo-n': 'Pando',
  'bo-o': 'Oruro',
  'bo-p': 'Potosí',
  'bo-s': 'Santa Cruz',
  'bo-t': 'Tarija',
};
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const normalized = (value: string): string =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

function department(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const name = normalized(value);
  const code = name.length === 1 ? `bo-${name}` : name;
  return (
    (Object.hasOwn(departments, code) ? departments[code] : undefined) ??
    Object.values(departments).find((item) => normalized(item) === name) ??
    (name === 'el beni' ? 'Beni' : undefined)
  );
}
function regions(holiday: Record<string, unknown>): readonly string[] {
  if (Array.isArray(holiday.states) && holiday.states.length) {
    if (holiday.states.length > 9) throw new Error('Invalid holiday regions');
    return [
      ...new Set(
        holiday.states.map((state: unknown) => {
          const result = record(state)
            ? department(state.iso ?? state.abbrev ?? state.name)
            : department(state);
          if (!result) throw new Error('Unknown holiday region');
          return result;
        }),
      ),
    ];
  }
  if (typeof holiday.locations !== 'string' || holiday.locations.length > 240)
    throw new Error('Invalid holiday regions');
  if (normalized(holiday.locations) === 'all') return [];
  return [
    ...new Set(
      holiday.locations.split(',').map((value) => {
        const result = department(value);
        if (!result) throw new Error('Unknown holiday region');
        return result;
      }),
    ),
  ];
}
function displayName(name: string, region: string): string {
  // Free accounts return English. Keep the UI in Spanish without inventing
  // translations for newly declared holidays whose names are not known.
  const value = normalized(name);
  if (
    value.includes(normalized(region)) &&
    /\b(day|anniversary|civic|aniversario)\b/u.test(value)
  )
    return `Aniversario de ${region}`;
  if (
    /\b(feriado|aniversario|dia|fundacion|festividad|efemeride)\b/u.test(value)
  )
    return name;
  return `Feriado departamental de ${region}`;
}

export function parseCalendarificHolidays(
  payload: unknown,
  year: number,
): readonly Holiday[] {
  if (
    !record(payload) ||
    !record(payload.meta) ||
    payload.meta.code !== 200 ||
    !record(payload.response) ||
    !Array.isArray(payload.response.holidays) ||
    payload.response.holidays.length > 1000
  )
    throw new Error('Invalid holiday response');
  const items = new Map<string, Holiday>();
  for (const value of payload.response.holidays as unknown[]) {
    if (
      !record(value) ||
      !Array.isArray(value.type) ||
      !value.type.every((type: unknown) => typeof type === 'string')
    )
      throw new Error('Invalid holiday type');
    // Local observances are not public holidays, even if they have a region.
    if (
      !value.type.some((type: string) =>
        /^(local|regional|state)( bank)? holiday$/u.test(normalized(type)),
      )
    )
      continue;
    if (
      !record(value.country) ||
      typeof value.country.id !== 'string' ||
      value.country.id.toLowerCase() !== 'bo' ||
      !record(value.date) ||
      typeof value.date.iso !== 'string' ||
      !validDate(value.date.iso) ||
      !value.date.iso.startsWith(`${year}-`) ||
      typeof value.name !== 'string'
    )
      throw new Error('Invalid departmental holiday');
    const name = value.name
      .normalize('NFC')
      .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
      .trim();
    if (!name || name.length > 240) throw new Error('Invalid holiday name');
    // Preserve the user's explicit decision to omit Urkupiña.
    if (/ur[kqc]upina/u.test(normalized(name))) continue;
    for (const region of regions(value)) {
      const id = `calendarific:${createHash('sha256')
        .update(JSON.stringify([value.date.iso, region, name]))
        .digest('hex')}`;
      items.set(id, {
        id,
        date: value.date.iso,
        name: displayName(name, region),
        scope: 'departmental',
        department: region,
      });
    }
  }
  return [...items.values()];
}

type CachedYear = {
  items: readonly Holiday[] | null;
  fetchedAt: number;
  nextAttemptAt: number;
  failed: boolean;
  inFlight: Promise<DepartmentalHolidaySnapshot> | null;
};

export class CalendarificHolidaySource implements DepartmentalHolidaySource {
  private readonly years = new Map<number, CachedYear>();
  private blockedUntil = 0;
  private readonly key: string;
  constructor(
    apiKey: string | undefined,
    private readonly request: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {
    this.key = apiKey?.trim() ?? '';
  }
  load(year: number): Promise<DepartmentalHolidaySnapshot> {
    if (!this.key)
      return Promise.resolve({
        items: [],
        status: 'not_configured',
        updatedAt: null,
      });
    const currentYear = new Date(this.now() - 4 * 3_600_000).getUTCFullYear();
    // Bound both memory and quota consumption while retaining historical
    // calendars via the catalog fallback. Free plans limit year coverage.
    for (const cachedYear of this.years.keys())
      if (Math.abs(cachedYear - currentYear) > 1) this.years.delete(cachedYear);
    if (!Number.isInteger(year) || Math.abs(year - currentYear) > 1)
      return Promise.resolve({
        items: [],
        status: 'unavailable',
        updatedAt: null,
      });
    let cached = this.years.get(year);
    if (!cached) {
      cached = {
        items: null,
        fetchedAt: 0,
        nextAttemptAt: 0,
        failed: false,
        inFlight: null,
      };
      this.years.set(year, cached);
    }
    if (cached.inFlight) return cached.inFlight;
    if (this.now() < Math.max(cached.nextAttemptAt, this.blockedUntil))
      return Promise.resolve(this.snapshot(cached));
    const entry = cached;
    cached.inFlight = this.refresh(year, entry).finally(() => {
      entry.inFlight = null;
    });
    return cached.inFlight;
  }
  private snapshot(cached: CachedYear): DepartmentalHolidaySnapshot {
    if (cached.items === null || this.now() - cached.fetchedAt > 7 * day)
      return { items: [], status: 'unavailable', updatedAt: null };
    return {
      items: cached.items,
      status:
        cached.failed || this.now() - cached.fetchedAt >= day
          ? 'stale'
          : 'available',
      updatedAt: new Date(cached.fetchedAt).toISOString(),
    };
  }
  private async refresh(
    year: number,
    cached: CachedYear,
  ): Promise<DepartmentalHolidaySnapshot> {
    try {
      const url = new URL(endpoint);
      url.search = new URLSearchParams({
        api_key: this.key,
        country: 'BO',
        year: String(year),
        type: 'local',
        language: 'es',
      }).toString();
      const response = await this.request(url, {
        signal: AbortSignal.timeout(8000),
        redirect: 'error',
      });
      if ([401, 403, 429].includes(response.status))
        this.blockedUntil = this.now() + day;
      if (
        !response.ok ||
        !response.headers.get('content-type')?.startsWith('application/json') ||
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
            throw new Error('Holiday response is too large');
          }
          content += decoder.decode(chunk.value, { stream: true });
        }
        content += decoder.decode();
      } finally {
        reader.releaseLock();
      }
      const payload: unknown = JSON.parse(content);
      if (
        record(payload) &&
        record(payload.meta) &&
        [401, 403, 429].includes(Number(payload.meta.code))
      )
        this.blockedUntil = this.now() + day;
      cached.items = parseCalendarificHolidays(payload, year);
      cached.fetchedAt = this.now();
      cached.failed = false;
      cached.nextAttemptAt = this.now() + day;
    } catch {
      // Never log errors containing a URL: the provider uses a query-string key.
      cached.failed = true;
      cached.nextAttemptAt = this.now() + 6 * 3_600_000;
    }
    return this.snapshot(cached);
  }
}

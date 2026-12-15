import type { AuditContext } from '../../../infrastructure/database/audited-transaction.js';
import type { AgendaStore } from './agenda.contracts.js';
import { departmentalHolidays } from '../domain/bolivia-holidays.js';
import type { Holiday } from '../domain/bolivia-holidays.js';

export type HolidayQuery = Readonly<{ from: string; to: string }>;
export type NationalHolidaySnapshot = Readonly<{
  items: readonly Holiday[];
  status: 'available' | 'stale' | 'unavailable';
  updatedAt: string | null;
}>;
export interface NationalHolidaySource {
  load(): Promise<NationalHolidaySnapshot>;
}
export type DepartmentalHolidaySnapshot = Readonly<{
  items: readonly Holiday[];
  status: NationalHolidaySnapshot['status'] | 'not_configured';
  updatedAt: string | null;
}>;
export interface DepartmentalHolidaySource {
  load(year: number): Promise<DepartmentalHolidaySnapshot>;
}
export type HolidayCalendar = Readonly<{
  items: readonly Holiday[];
  nationalStatus: NationalHolidaySnapshot['status'];
  nationalUpdatedAt: string | null;
  departmentalStatus: 'available' | 'stale' | 'fallback' | 'not_configured';
  departmentalUpdatedAt: string | null;
}>;

export class HolidayService {
  constructor(
    private readonly store: AgendaStore,
    private readonly source: NationalHolidaySource,
    private readonly departmentalSource: DepartmentalHolidaySource,
  ) {}
  async list(
    actor: AuditContext,
    query: HolidayQuery,
  ): Promise<HolidayCalendar> {
    // Release the verified read transaction before doing any network I/O.
    await this.store.run(actor, false, async () => undefined);
    const years = Array.from(
      {
        length:
          Number(query.to.slice(0, 4)) - Number(query.from.slice(0, 4)) + 1,
      },
      (_, index) => Number(query.from.slice(0, 4)) + index,
    );
    const [snapshot, departments] = await Promise.all([
      this.source.load(),
      Promise.all(years.map((year) => this.departmentalSource.load(year))),
    ]);
    const coversYears = years.every((year) =>
      snapshot.items.some((item) => item.date.startsWith(`${year}-`)),
    );
    let usedFallback = false;
    const departmentalItems = years.flatMap((year, index) => {
      const result = departments[index]!;
      const provided =
        result.status === 'available' || result.status === 'stale'
          ? result.items
          : [];
      // Replace the entire department/year, so a moved holiday does not
      // remain on its previous date alongside the provider's new date.
      const covered = new Set(provided.map((item) => item.department));
      const fallback = departmentalHolidays(year).filter(
        (item) => !covered.has(item.department),
      );
      if (fallback.length) usedFallback = true;
      return [...provided, ...fallback];
    });
    const updates = departments
      .map((result) => result.updatedAt)
      .filter((value): value is string => value !== null)
      .sort((left, right) => left.localeCompare(right));
    const items = [...snapshot.items, ...departmentalItems]
      .filter((item) => item.date >= query.from && item.date <= query.to)
      .sort(
        (left, right) =>
          left.date.localeCompare(right.date) ||
          left.name.localeCompare(right.name, 'es'),
      );
    return {
      items,
      nationalStatus: coversYears ? snapshot.status : 'unavailable',
      nationalUpdatedAt: snapshot.updatedAt,
      departmentalStatus: departments.every(
        (result) => result.status === 'not_configured',
      )
        ? 'not_configured'
        : usedFallback
          ? 'fallback'
          : departments.some((result) => result.status === 'stale')
            ? 'stale'
            : 'available',
      departmentalUpdatedAt: updates[0] ?? null,
    };
  }
}

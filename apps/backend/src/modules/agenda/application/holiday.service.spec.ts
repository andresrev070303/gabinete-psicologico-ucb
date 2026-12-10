import { expect, it, vi } from 'vitest';
import { HolidayService } from './holiday.service.js';
import type {
  NationalHolidaySource,
  DepartmentalHolidaySource,
} from './holiday.service.js';
import type { AgendaStore } from './agenda.contracts.js';
const actor = {
  accountId: 'actor',
  authSessionId: 'session',
  requestId: 'request',
};
const national = {
  id: 'national',
  date: '2026-08-06',
  name: 'Día de la Independencia',
  scope: 'national' as const,
  department: null,
};
const unconfigured: DepartmentalHolidaySource = {
  load: async () => ({ items: [], status: 'not_configured', updatedAt: null }),
};

it('verifies access before external I/O and adds departmental data for the visible dates only', async () => {
  const run = vi.fn<AgendaStore['run']>().mockResolvedValue(undefined);
  const source: NationalHolidaySource = {
    load: vi.fn(async () => {
      expect(run).toHaveBeenCalledOnce();
      return {
        items: [national],
        status: 'available',
        updatedAt: '2026-12-09T12:00:00Z',
      };
    }),
  };
  const result = await new HolidayService({ run }, source, unconfigured).list(
    actor,
    {
      from: '2026-09-01',
      to: '2026-09-30',
    },
  );
  expect(run).toHaveBeenCalledWith(actor, false, expect.any(Function));
  expect(result.items.map((item) => item.department)).toEqual([
    'Cochabamba',
    'Pando',
    'Santa Cruz',
    'Pando',
    'Santa Cruz',
  ]);
  expect(result.items.some((item) => item.id === 'national')).toBe(false);
  expect(result.nationalStatus).toBe('available');
});
it('does not contact the public provider when access verification fails', async () => {
  const run = vi
    .fn<AgendaStore['run']>()
    .mockRejectedValue(new Error('Forbidden'));
  const load = vi.fn<NationalHolidaySource['load']>();
  await expect(
    new HolidayService({ run }, { load }, unconfigured).list(actor, {
      from: '2026-09-01',
      to: '2026-09-30',
    }),
  ).rejects.toThrow('Forbidden');
  expect(load).not.toHaveBeenCalled();
});
it('preserves departmental anniversaries when national data is unavailable and covers adjacent years', async () => {
  const run = vi.fn<AgendaStore['run']>().mockResolvedValue(undefined);
  const load = vi
    .fn<NationalHolidaySource['load']>()
    .mockResolvedValue({ items: [], status: 'unavailable', updatedAt: null });
  const result = await new HolidayService({ run }, { load }, unconfigured).list(
    actor,
    {
      from: '2026-09-01',
      to: '2026-09-30',
    },
  );
  expect(result.items).toHaveLength(5);
  expect(result.nationalStatus).toBe('unavailable');
  load.mockResolvedValueOnce({
    items: [national],
    status: 'available',
    updatedAt: '2026-12-09T12:00:00Z',
  });
  const missingYear = await new HolidayService(
    { run },
    { load },
    unconfigured,
  ).list(actor, {
    from: '2026-12-28',
    to: '2027-01-10',
  });
  expect(missingYear.nationalStatus).toBe('unavailable');
  expect(missingYear.items).toEqual([]);
});
it('replaces a department/year with remote dates instead of retaining an outdated anniversary', async () => {
  const run = vi.fn<AgendaStore['run']>().mockResolvedValue(undefined);
  const load = vi
    .fn<DepartmentalHolidaySource['load']>()
    .mockImplementation(async (year) => {
      expect(run).toHaveBeenCalledOnce();
      expect(year).toBe(2026);
      return {
        items: [
          {
            id: 'moved',
            date: '2026-09-15',
            name: 'Aniversario de Cochabamba',
            scope: 'departmental',
            department: 'Cochabamba',
          },
        ],
        status: 'available',
        updatedAt: '2026-09-01T12:00:00Z',
      };
    });
  const source: NationalHolidaySource = {
    load: async () => ({
      items: [national],
      status: 'available',
      updatedAt: null,
    }),
  };
  const result = await new HolidayService({ run }, source, { load }).list(
    actor,
    {
      from: '2026-09-01',
      to: '2026-09-30',
    },
  );
  expect(
    result.items
      .filter((item) => item.department === 'Cochabamba')
      .map((item) => item.date),
  ).toEqual(['2026-09-15']);
  expect(
    result.items.filter((item) => item.department === 'Pando'),
  ).toHaveLength(2);
  expect(result.departmentalStatus).toBe('fallback');
  expect(result.departmentalUpdatedAt).toBe('2026-09-01T12:00:00Z');
});
it('reports a fully verified departmental year and preserves stale status', async () => {
  const run = vi.fn<AgendaStore['run']>().mockResolvedValue(undefined);
  const { departmentalHolidays } =
    await import('../domain/bolivia-holidays.js');
  const load = vi
    .fn<DepartmentalHolidaySource['load']>()
    .mockResolvedValue({
      items: departmentalHolidays(2026),
      status: 'available',
      updatedAt: '2026-09-01T12:00:00Z',
    });
  const service = new HolidayService(
    { run },
    {
      load: async () => ({ items: [], status: 'unavailable', updatedAt: null }),
    },
    { load },
  );
  const query = { from: '2026-09-01', to: '2026-09-30' };
  expect((await service.list(actor, query)).departmentalStatus).toBe(
    'available',
  );
  load.mockResolvedValueOnce({
    items: departmentalHolidays(2026),
    status: 'stale',
    updatedAt: '2026-09-01T12:00:00Z',
  });
  expect((await service.list(actor, query)).departmentalStatus).toBe('stale');
});
it('does not contact either provider before authorization and queries adjacent years separately', async () => {
  const run = vi
    .fn<AgendaStore['run']>()
    .mockRejectedValueOnce(new Error('Forbidden'));
  const nationalLoad = vi
    .fn<NationalHolidaySource['load']>()
    .mockResolvedValue({ items: [], status: 'unavailable', updatedAt: null });
  const load = vi
    .fn<DepartmentalHolidaySource['load']>()
    .mockResolvedValue({ items: [], status: 'unavailable', updatedAt: null });
  const service = new HolidayService({ run }, { load: nationalLoad }, { load });
  const query = { from: '2026-12-28', to: '2027-01-10' };
  await expect(service.list(actor, query)).rejects.toThrow('Forbidden');
  expect(load).not.toHaveBeenCalled();
  expect(nationalLoad).not.toHaveBeenCalled();
  run.mockResolvedValue(undefined);
  const result = await service.list(actor, query);
  expect(load.mock.calls).toEqual([[2026], [2027]]);
  expect(result.departmentalStatus).toBe('fallback');
  expect(result.departmentalUpdatedAt).toBeNull();
  expect(result.items).toEqual([]);
});

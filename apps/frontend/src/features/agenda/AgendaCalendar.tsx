import { useCallback, useEffect, useId, useState } from 'react';
import type { AuthenticatedIdentity } from '../auth/auth.types';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { useAsyncResource } from '../../lib/useAsyncResource';
import {
  boliviaToday,
  localParts,
  monthDays,
  moveDate,
} from './agenda.calendar';
import { canReadAgenda, canReserve } from './agenda-access';
import { getRooms, getReservations, getHolidays } from './agenda.api';
import { ReservationDialog } from './ReservationDialog';
import { ReservationDetailsDialog } from './ReservationDetailsDialog';
import type { CalendarDay } from './agenda.calendar';
import type { Holiday, Occupancy, ReservationDetails } from './agenda.types';
import '../../styles/agenda.css';
const weekdays = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
  'Domingo',
];
type Modal =
  | { kind: 'new'; date: string }
  | { kind: 'details'; id: string }
  | { kind: 'edit'; details: ReservationDetails };
export function AgendaCalendar({
  identity,
}: {
  identity: AuthenticatedIdentity['identity'];
}) {
  const heading = useId(),
    today = boliviaToday();
  const [anchor, setAnchor] = useState(today);
  const [roomId, setRoom] = useState(''),
    [modal, setModal] = useState<Modal | null>(null);
  const allowed = canReadAgenda(identity),
    reserve = canReserve(identity);
  const month = new Date(`${anchor.slice(0, 7)}-01T00:00:00Z`);
  const days = monthDays(month);
  const rooms = useAsyncResource(
    useCallback((signal: AbortSignal) => getRooms(signal), []),
    allowed,
  );
  const reservations = useAsyncResource(
    useCallback(
      (signal: AbortSignal) => {
        const visible = monthDays(
          new Date(`${anchor.slice(0, 7)}-01T00:00:00Z`),
        );
        return getReservations(
          visible[0]!.date,
          visible.at(-1)!.date,
          roomId,
          signal,
        );
      },
      [anchor, roomId],
    ),
    allowed,
  );
  const { refresh, error: calendarError } = reservations;
  const holidays = useAsyncResource(
    useCallback(
      (signal: AbortSignal) => {
        const visible = monthDays(
          new Date(`${anchor.slice(0, 7)}-01T00:00:00Z`),
        );
        return getHolidays(visible[0]!.date, visible.at(-1)!.date, signal);
      },
      [anchor],
    ),
    allowed,
  );
  const calendarLoading =
    (rooms.busy && !rooms.data) ||
    (reservations.busy && !reservations.data) ||
    (holidays.busy && !holidays.data);
  const holidaysByDay = new Map<string, Holiday[]>();
  const { refresh: refreshHolidays } = holidays;
  useEffect(() => {
    if (!allowed) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') void refreshHolidays();
    }, 3_600_000);
    return () => window.clearInterval(timer);
  }, [allowed, refreshHolidays]);
  for (const item of holidays.data?.items ?? [])
    holidaysByDay.set(item.date, [
      ...(holidaysByDay.get(item.date) ?? []),
      item,
    ]);
  useEffect(() => {
    if (!allowed) return;
    const timer = window.setInterval(
      () => {
        if (document.visibilityState !== 'hidden' && !modal) void refresh();
      },
      calendarError ? 30_000 : 8_000,
    );
    return () => window.clearInterval(timer);
  }, [allowed, refresh, calendarError, modal]);
  function move(offset: number) {
    setAnchor(
      new Date(
        Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + offset, 1),
      )
        .toISOString()
        .slice(0, 10),
    );
  }
  const title = new Intl.DateTimeFormat('es-BO', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(month);
  const slotsByDay = new Map<string, Occupancy[]>();
  for (const item of reservations.data ?? []) {
    for (const { date } of days) {
      if (
        Date.parse(item.startsAt) <
          Date.parse(`${moveDate(date, 1)}T00:00:00-04:00`) &&
        Date.parse(item.endsAt) > Date.parse(`${date}T00:00:00-04:00`)
      )
        slotsByDay.set(date, [...(slotsByDay.get(date) ?? []), item]);
    }
  }
  async function saved() {
    setModal(null);
    await reservations.refresh();
  }
  function eventCard(item: Occupancy, date: string) {
    const color =
      Math.max(
        0,
        (rooms.data ?? []).findIndex((room) => room.id === item.roomId),
      ) % 4;
    return (
      <button
        type="button"
        key={item.id}
        className={`agenda-event agenda-room-${color}${item.status === 'cancelled' ? ' agenda-event-cancelled' : ''}`}
        onClick={() => setModal({ kind: 'details', id: item.id })}
      >
        <strong>
          {localParts(item.startsAt).date < date
            ? '00:00'
            : localParts(item.startsAt).time}
          –
          {localParts(item.endsAt).date > date
            ? '24:00'
            : localParts(item.endsAt).time}
        </strong>
        <span>{item.roomName ?? 'Ambiente anterior'}</span>
        {item.status === 'cancelled' && (
          <small>Cancelada · horario disponible</small>
        )}
      </button>
    );
  }
  function dayHeader(day: CalendarDay) {
    const bookable =
      reserve &&
      day.date >= today &&
      new Date(`${day.date}T00:00:00Z`).getUTCDay() !== 0;
    return (
      <button
        type="button"
        className="agenda-day-button"
        aria-label={`Reservar el ${day.date}`}
        disabled={!bookable || rooms.busy || !rooms.data?.length}
        onClick={() => setModal({ kind: 'new', date: day.date })}
      >
        <time
          dateTime={day.date}
          aria-current={day.date === today ? 'date' : undefined}
        >
          {day.day}
        </time>
      </button>
    );
  }
  if (!allowed)
    return (
      <section className="surface-panel">
        <p>Tu cuenta no tiene acceso al calendario compartido.</p>
      </section>
    );
  return (
    <section
      className="agenda-calendar surface-panel"
      aria-label="Calendario compartido de ambientes"
    >
      <header className="agenda-calendar-header">
        <div>
          <h2 id={heading} aria-live="polite">
            {title}
          </h2>
        </div>
        <div className="agenda-calendar-controls">
          <button
            type="button"
            aria-label="Mes anterior"
            onClick={() => move(-1)}
          >
            ‹
          </button>
          <button type="button" onClick={() => setAnchor(boliviaToday())}>
            Hoy
          </button>
          <button
            type="button"
            aria-label="Mes siguiente"
            onClick={() => move(1)}
          >
            ›
          </button>
        </div>
      </header>
      <div className="agenda-toolbar">
        <label>
          Ambiente
          <select
            value={roomId}
            disabled={rooms.busy}
            onChange={(event) => setRoom(event.target.value)}
          >
            <option value="">Todos los ambientes</option>
            {rooms.data?.map((room) => (
              <option key={room.id} value={room.id}>
                {room.name}
              </option>
            ))}
          </select>
        </label>
        {reserve && (
          <button
            type="button"
            className="primary-button"
            disabled={rooms.busy || !rooms.data?.length}
            onClick={() =>
              setModal({
                kind: 'new',
                date:
                  new Date(`${today}T00:00:00Z`).getUTCDay() === 0
                    ? moveDate(today, 1)
                    : today,
              })
            }
          >
            + Reservar
          </button>
        )}
      </div>
      {rooms.error && (
        <p role="alert">
          {rooms.error}{' '}
          <button
            type="button"
            onClick={() => {
              void rooms.refresh();
            }}
          >
            Reintentar ambientes
          </button>
        </p>
      )}
      {!rooms.busy && !rooms.error && !rooms.data?.length && (
        <p role="status">
          No hay ambientes habilitados para reservar. Consulta con Dirección.
        </p>
      )}
      {reservations.error && (
        <p role="alert">
          {reservations.error}{' '}
          <button
            type="button"
            onClick={() => {
              void reservations.refresh();
            }}
          >
            Reintentar reservas
          </button>
        </p>
      )}
      {holidays.error && (
        <p className="agenda-help" role="status">
          No se pudieron consultar los feriados.{' '}
          <button type="button" onClick={() => void holidays.refresh()}>
            Reintentar feriados
          </button>
        </p>
      )}
      <div className="agenda-calendar-scroll" aria-busy={calendarLoading}>
        {calendarLoading ? (
          <div className="agenda-calendar-loading">
            <LoadingIndicator label="Cargando calendario" />
          </div>
        ) : (
        <table className="agenda-calendar-grid" aria-labelledby={heading}>
          <thead>
            <tr>
              {weekdays.map((day) => (
                <th key={day} scope="col">
                  <abbr title={day}>{day.slice(0, 3)}</abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 6 }, (_, week) => (
              <tr key={week}>
                {days.slice(week * 7, week * 7 + 7).map((day) => (
                  <td
                    key={day.date}
                    className={
                      day.inMonth ? undefined : 'agenda-calendar-outside'
                    }
                  >
                    {dayHeader(day)}
                    {(holidaysByDay.get(day.date) ?? []).map((item) => (
                      <div className="agenda-holiday" key={item.id}>
                        <span>{item.name}</span>
                        <small>
                          {item.scope === 'national'
                            ? 'Feriado nacional'
                            : `Feriado departamental · ${item.department}`}
                        </small>
                      </div>
                    ))}
                    <div className="agenda-day-events">
                      {(slotsByDay.get(day.date) ?? []).map((item) =>
                        eventCard(item, day.date),
                      )}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        )}
      </div>
      {modal?.kind === 'details' && (
        <ReservationDetailsDialog
          key={modal.id}
          id={modal.id}
          onClose={() => setModal(null)}
          onEdit={(details) => setModal({ kind: 'edit', details })}
          onChanged={saved}
        />
      )}
      {(modal?.kind === 'new' || modal?.kind === 'edit') && (
        <ReservationDialog
          key={
            modal.kind === 'edit'
              ? modal.details.reservation.id
              : `new:${modal.date}`
          }
          rooms={rooms.data ?? []}
          initialDate={modal.kind === 'new' ? modal.date : today}
          initialRoom={roomId}
          details={modal.kind === 'edit' ? modal.details : undefined}
          onClose={() => setModal(null)}
          onSaved={saved}
        />
      )}
    </section>
  );
}

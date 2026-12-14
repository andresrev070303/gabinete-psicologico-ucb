// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AgendaCalendar } from './AgendaCalendar';
import { ReservationDialog } from './ReservationDialog';
import { ReservationDetailsDialog } from './ReservationDetailsDialog';
import { draftErrors } from './agenda.validation';
import * as api from './agenda.api';
vi.mock('./agenda.api', () => ({
  getRooms: vi.fn(),
  getHolidays: vi.fn(),
  getReservations: vi.fn(),
  getCases: vi.fn(),
  saveReservation: vi.fn(),
  getReservation: vi.fn(),
  cancelReservation: vi.fn(),
}));
const identity = {
  accountId: 'owner',
  givenNames: 'Test',
  familyNames: 'User',
  email: 'test@example.test',
  roles: ['assistant'],
  permissions: ['agenda.read', 'agenda.reserve_own'],
};
const rooms = [{ id: 'room', name: 'Sala 1', kind: 'consultation' }];
const reservation = {
  id: 'booking',
  roomId: 'room',
  roomName: 'Sala 1',
  bookedByAccountId: 'owner',
  bookedByName: 'Colega de prueba',
  startsAt: '2099-01-05T13:00:00Z',
  endsAt: '2099-01-05T14:00:00Z',
  status: 'scheduled',
  version: 1,
  managed: true,
};
beforeEach(() => {
  vi.mocked(api.getRooms).mockResolvedValue(rooms);
  vi.mocked(api.getHolidays).mockResolvedValue({
    items: [],
    nationalStatus: 'available',
    nationalUpdatedAt: null,
    departmentalStatus: 'available',
    departmentalUpdatedAt: null,
  });
  vi.mocked(api.getReservations).mockResolvedValue([]);
  vi.mocked(api.getCases).mockResolvedValue([]);
  vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(
    function (this: HTMLDialogElement) {
      this.open = true;
    },
  );
  vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function (
    this: HTMLDialogElement,
  ) {
    this.open = false;
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});
it('provides the shared monthly calendar and opens the same reservation modal from Create', async () => {
  render(<AgendaCalendar identity={identity} />);
  const create = await screen.findByRole('button', { name: '+ Reservar' });
  await waitFor(() =>
    expect((create as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.click(create);
  expect(
    screen.getByRole('dialog', { name: 'Reservar ambiente' }),
  ).toBeDefined();
  expect(
    within(screen.getByRole('dialog')).getByLabelText(/Ambiente/u),
  ).toBeDefined();
  expect(screen.queryByText('Paciente')).toBe(null);
});
it('preserves the draft and creation identity after an uncertain save', async () => {
  vi.mocked(api.saveReservation)
    .mockRejectedValueOnce(new Error('No se pudo confirmar el guardado.'))
    .mockResolvedValueOnce({ reservation, canEdit: true });
  const onSaved = vi.fn();
  render(
    <ReservationDialog
      rooms={rooms}
      initialDate="2099-01-05"
      initialRoom="room"
      onClose={vi.fn()}
      onSaved={onSaved}
    />,
  );
  fireEvent.change(screen.getByLabelText(/Nota operativa/u), {
    target: { value: 'Material 2: preparación.' },
  });
  fireEvent.submit(screen.getByRole('form'));
  await screen.findByText('No se pudo confirmar el guardado.');
  expect(
    (screen.getByLabelText(/Nota operativa/u) as HTMLTextAreaElement).value,
  ).toBe('Material 2: preparación.');
  fireEvent.submit(screen.getByRole('form'));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(vi.mocked(api.saveReservation).mock.calls[0]![2]).toBe(
    vi.mocked(api.saveReservation).mock.calls[1]![2],
  );
});
it('shows an actionable empty case picker and does not reset a manually edited end time', async () => {
  render(
    <ReservationDialog
      rooms={rooms}
      initialDate="2099-01-05"
      initialRoom="room"
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText(/Tipo de uso/u), {
    target: { value: 'session' },
  });
  fireEvent.focus(screen.getByRole('combobox', { name: /Paciente/u }));
  await screen.findByText(/No hay pacientes disponibles/u);
  fireEvent.change(screen.getByLabelText(/Hora de fin/u), {
    target: { value: '11:00' },
  });
  fireEvent.change(screen.getByLabelText(/Hora de inicio/u), {
    target: { value: '10:00' },
  });
  expect(
    (screen.getByLabelText(/Hora de fin/u) as HTMLInputElement).value,
  ).toBe('11:00');
  fireEvent.submit(screen.getByRole('form'));
  expect(api.saveReservation).not.toHaveBeenCalled();
});
it('uses a single searchable patient selector and submits the selected case identity', async () => {
  const patient = {
    id: 'case-ana',
    code: 'GAB-0023',
    patientName: 'Ana Pérez',
  };
  vi.mocked(api.getCases).mockResolvedValue([patient]);
  vi.mocked(api.saveReservation).mockResolvedValue({
    reservation,
    canEdit: true,
  });
  render(
    <ReservationDialog
      rooms={rooms}
      initialDate="2099-01-05"
      initialRoom="room"
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText(/Tipo de uso/u), {
    target: { value: 'session' },
  });
  const picker = screen.getByRole('combobox', { name: /Paciente/u });
  expect(screen.queryByLabelText('Buscar caso por código')).toBeNull();
  expect(screen.queryByLabelText(/Caso \/ paciente/u)).toBeNull();
  fireEvent.change(picker, { target: { value: 'Ana' } });
  await waitFor(() =>
    expect(api.getCases).toHaveBeenLastCalledWith(
      'Ana',
      expect.any(AbortSignal),
    ),
  );
  fireEvent.click(
    await screen.findByRole('option', { name: 'Ana Pérez GAB-0023' }),
  );
  expect((picker as HTMLInputElement).value).toBe('Ana Pérez · GAB-0023');
  expect(picker.getAttribute('aria-expanded')).toBe('false');
  fireEvent.submit(screen.getByRole('form'));
  await waitFor(() => expect(api.saveReservation).toHaveBeenCalledOnce());
  expect(vi.mocked(api.saveReservation).mock.calls[0]![0].caseId).toBe(
    'case-ana',
  );
});
it('supports keyboard selection, hides stale options and requires a stored patient', async () => {
  vi.mocked(api.getCases).mockResolvedValue([
    { id: 'case-ana', code: 'GAB-0023', patientName: 'Ana Pérez' },
  ]);
  render(
    <ReservationDialog
      rooms={rooms}
      initialDate="2099-01-05"
      initialRoom="room"
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText(/Tipo de uso/u), {
    target: { value: 'evaluation' },
  });
  const picker = screen.getByRole('combobox', { name: /Paciente/u });
  fireEvent.focus(picker);
  await screen.findByRole('option', { name: 'Ana Pérez GAB-0023' });
  fireEvent.keyDown(picker, { key: 'ArrowDown' });
  fireEvent.keyDown(picker, { key: 'Enter' });
  expect((picker as HTMLInputElement).value).toContain('Ana Pérez');
  fireEvent.change(picker, {
    target: { value: 'Nombre escrito sin seleccionar' },
  });
  expect(
    within(
      screen.getByRole('listbox', { name: 'Pacientes disponibles' }),
    ).queryByRole('option'),
  ).toBeNull();
  fireEvent.submit(screen.getByRole('form'));
  expect(picker.getAttribute('aria-invalid')).toBe('true');
  expect(api.saveReservation).not.toHaveBeenCalled();
  fireEvent.keyDown(picker, { key: 'Escape' });
  expect(picker.getAttribute('aria-expanded')).toBe('false');
});
it('recovers a failed patient lookup inside the same dropdown', async () => {
  vi.mocked(api.getCases)
    .mockRejectedValueOnce(new Error('No se pudo buscar.'))
    .mockResolvedValueOnce([
      { id: 'case', code: 'GAB-1', patientName: 'Persona de prueba' },
    ]);
  render(
    <ReservationDialog
      rooms={rooms}
      initialDate="2099-01-05"
      initialRoom="room"
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText(/Tipo de uso/u), {
    target: { value: 'consultation' },
  });
  fireEvent.focus(screen.getByRole('combobox', { name: /Paciente/u }));
  await screen.findByText('No se pudo buscar.');
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(
    await screen.findByRole('option', { name: 'Persona de prueba GAB-1' }),
  ).toBeDefined();
});
it('keeps the existing patient read-only when editing and uses the shared institutional clock entry', () => {
  render(
    <ReservationDialog
      rooms={rooms}
      initialDate="2099-01-05"
      initialRoom="room"
      details={{
        reservation,
        canEdit: true,
        privateDetails: {
          kind: 'session',
          caseId: 'case',
          caseCode: 'GAB-0023',
          patientName: 'Ana Pérez',
          note: null,
        },
      }}
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
  const picker = screen.getByRole('combobox', {
    name: /Paciente/u,
  }) as HTMLInputElement;
  expect(picker.disabled).toBe(true);
  expect(picker.value).toBe('Ana Pérez · GAB-0023');
  expect(api.getCases).not.toHaveBeenCalled();
  const start = screen.getByLabelText(/Hora de inicio/u) as HTMLInputElement;
  expect(start.getAttribute('pattern')).toBe('([01][0-9]|2[0-3]):[0-5][0-9]');
  fireEvent.focus(start);
  expect(start.selectionStart).toBe(0);
  expect(start.selectionEnd).toBe(5);
  fireEvent.change(start, { target: { value: '1500' } });
  expect(start.value).toBe('15:00');
  fireEvent.change(start, { target: { value: '25:00' } });
  expect(start.value).toBe('15:00');
  fireEvent.change(start, { target: { value: '1560' } });
  expect(start.value).toBe('16:00');
  fireEvent.change(screen.getByLabelText(/Hora de fin/u), {
    target: { value: '1660' },
  });
  expect(
    (screen.getByLabelText(/Hora de fin/u) as HTMLInputElement).value,
  ).toBe('17:00');
});
it('keeps another person reservation read-only and displays only its shared projection', async () => {
  vi.mocked(api.getReservation).mockResolvedValue({
    reservation,
    canEdit: false,
  });
  render(
    <ReservationDetailsDialog
      id="booking"
      onClose={vi.fn()}
      onEdit={vi.fn()}
      onChanged={vi.fn()}
    />,
  );
  await screen.findByText('Colega de prueba');
  expect(screen.queryByRole('button', { name: 'Editar' })).toBe(null);
  expect(screen.queryByRole('button', { name: 'Cancelar reserva' })).toBe(null);
  expect(screen.queryByText('Paciente')).toBe(null);
});
it('validates required cases, duration and Sunday on the client', () => {
  const draft = {
    roomId: 'room',
    kind: 'session' as const,
    date: '2099-01-04',
    startTime: '09:00',
    endTime: '12:00',
    caseId: null,
    note: null,
  };
  expect(draftErrors(draft)).toMatchObject({
    date: expect.any(String),
    caseId: expect.any(String),
  });
  expect(
    draftErrors({ ...draft, date: '2099-01-05', caseId: 'case' }),
  ).toMatchObject({ endTime: expect.any(String) });

  const now = Date.parse('2026-12-14T18:16:00Z'); // 14:16 in Bolivia (-04:00)
  expect(
    draftErrors(
      { ...draft, date: '2026-12-10', startTime: '15:05', endTime: '16:05', kind: 'practice' },
      now,
    ),
  ).toEqual({ date: 'Selecciona una fecha igual o posterior a hoy.' });
  expect(
    draftErrors(
      { ...draft, date: '2026-12-14', startTime: '13:00', endTime: '14:00', kind: 'practice' },
      now,
    ),
  ).toEqual({ startTime: 'Selecciona una hora futura.' });
});

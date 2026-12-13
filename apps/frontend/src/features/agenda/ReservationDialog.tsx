import { useState } from 'react';
import { FormField } from '../../components/FormField';
import { useActionFeedback } from '../../components/ActionFeedback';
import { ClockInput } from '../../components/ClockInput';
import { useAsyncMutation } from '../../lib/useAsyncResource';
import { useFieldErrors } from '../../lib/useFieldErrors';
import {
  FormValidationError,
  hasErrors,
  normalizeText,
} from '../../lib/form-validation';
import { AgendaDialog } from './AgendaDialog';
import { PatientPicker } from './PatientPicker';
import { saveReservation } from './agenda.api';
import { boliviaToday, localParts } from './agenda.calendar';
import { draftErrors, kindLabels, needsCase } from './agenda.validation';
import { reservationKinds } from './agenda.types';
import type {
  CaseOption,
  ReservationDetails,
  ReservationKind,
  Room,
} from './agenda.types';
function plusHour(time: string): string {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/u.test(time)) return '';
  const hour = Number(time.slice(0, 2)) + 1;
  return hour > 23 ? '' : `${String(hour).padStart(2, '0')}:${time.slice(3)}`;
}
export function ReservationDialog({
  rooms,
  initialDate,
  initialRoom,
  details,
  onClose,
  onSaved,
}: {
  rooms: readonly Room[];
  initialDate: string;
  initialRoom: string;
  details?: ReservationDetails;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const current = details?.reservation,
    privateDetails = details?.privateDetails;
  const [id] = useState(() => current?.id ?? crypto.randomUUID());
  const [roomId, setRoom] = useState(current?.roomId ?? initialRoom);
  const [kind, setKind] = useState<ReservationKind>(
    (privateDetails?.kind as ReservationKind | undefined) ?? 'practice',
  );
  const [date, setDate] = useState(
    current ? localParts(current.startsAt).date : initialDate,
  );
  const [startTime, setStart] = useState(
    current ? localParts(current.startsAt).time : '09:00',
  );
  const [endTime, setEnd] = useState(
    current ? localParts(current.endsAt).time : '10:00',
  );
  const [endEdited, setEndEdited] = useState(!!current);
  const [patient, setPatient] = useState<CaseOption | null>(
    privateDetails?.caseId && privateDetails.caseCode
      ? {
          id: privateDetails.caseId,
          code: privateDetails.caseCode,
          ...(privateDetails.patientName
            ? { patientName: privateDetails.patientName }
            : {}),
        }
      : null,
  );
  const [note, setNote] = useState(privateDetails?.note ?? '');
  const [notice, setNotice] = useState('');
  const action = useAsyncMutation();
  const feedback = useActionFeedback();
  const { fieldErrors, setFieldErrors, clearFieldError } =
    useFieldErrors<string>();
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (action.busy) return;
    const input = {
      roomId,
      kind,
      date,
      startTime,
      endTime,
      caseId: needsCase(kind) ? (patient?.id ?? null) : null,
      note: note || null,
    };
    const errors = draftErrors(input);
    setFieldErrors(errors);
    setNotice('');
    action.clearError();
    if (hasErrors(errors)) return;
    const normalized = { ...input, note: normalizeText(note, true) || null };
    if (
      current &&
      privateDetails &&
      normalized.roomId === current.roomId &&
      normalized.kind === privateDetails.kind &&
      normalized.date === localParts(current.startsAt).date &&
      normalized.startTime === localParts(current.startsAt).time &&
      normalized.endTime === localParts(current.endsAt).time &&
      normalized.note === privateDetails.note
    ) {
      setNotice('No hay cambios para guardar.');
      return;
    }
    const confirmed = await feedback.confirm({
      title: current ? 'Guardar cambios de la reserva' : 'Confirmar reserva',
      message: `${kindLabels[kind]} · ${date} · ${startTime}–${endTime}. Revisa el horario antes de continuar.`,
      confirmLabel: current ? 'Guardar cambios' : 'Reservar ambiente',
    });
    if (!confirmed) return;
    await action.run(
      (signal) => saveReservation(normalized, signal, id, current?.version),
      async () => {
        await onSaved();
        feedback.success(current ? 'Reserva actualizada correctamente.' : 'Reserva creada correctamente.');
      },
      (failure) => {
        if (!(failure instanceof FormValidationError)) return false;
        setFieldErrors(failure.fields);
        return true;
      },
    );
  }
  return (
    <AgendaDialog
      title={current ? 'Editar reserva' : 'Reservar ambiente'}
      busy={action.busy}
      onClose={onClose}
    >
      <form
        noValidate
        aria-label="Datos de la reserva"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <p className="agenda-help">
          De lunes a sábado · Hasta 2 horas por reserva · Horario de Bolivia
        </p>
        <fieldset disabled={action.busy} className="agenda-form-fields">
          <FormField label="Ambiente" required error={fieldErrors.roomId}>
            {(props) => (
              <select
                {...props}
                value={roomId}
                onChange={(event) => {
                  setRoom(event.target.value);
                  clearFieldError('roomId');
                }}
              >
                <option value="">Selecciona un ambiente</option>
                {rooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField label="Tipo de uso" required error={fieldErrors.kind}>
            {(props) => (
              <select
                {...props}
                value={kind}
                onChange={(event) => {
                  const next = event.target.value as ReservationKind;
                  setKind(next);
                  if (!needsCase(next)) setPatient(null);
                  clearFieldError('kind');
                  clearFieldError('caseId');
                }}
              >
                {reservationKinds
                  .filter(
                    (value) =>
                      !current || needsCase(value) === !!privateDetails?.caseId,
                  )
                  .map((value) => (
                    <option key={value} value={value}>
                      {kindLabels[value]}
                    </option>
                  ))}
              </select>
            )}
          </FormField>
          <FormField label="Fecha" required error={fieldErrors.date}>
            {(props) => (
              <input
                {...props}
                type="date"
                min={boliviaToday()}
                value={date}
                onChange={(event) => {
                  setDate(event.target.value);
                  clearFieldError('date');
                }}
              />
            )}
          </FormField>
          <div className="agenda-time-fields">
            <FormField
              label="Hora de inicio"
              required
              error={fieldErrors.startTime}
            >
              {(props) => (
                <ClockInput
                  {...props}
                  value={startTime}
                  onChange={(next) => {
                    setStart(next);
                    if (!endEdited) setEnd(plusHour(next));
                    clearFieldError('startTime');
                    clearFieldError('endTime');
                  }}
                />
              )}
            </FormField>
            <FormField label="Hora de fin" required error={fieldErrors.endTime}>
              {(props) => (
                <ClockInput
                  {...props}
                  value={endTime}
                  onChange={(next) => {
                    setEndEdited(true);
                    setEnd(next);
                    clearFieldError('endTime');
                  }}
                />
              )}
            </FormField>
          </div>
          <p className="agenda-help">
            Formato HH:mm, por ejemplo 09:00 o 15:00. Inicio y fin deben estar
            en el mismo día.
          </p>
          {needsCase(kind) && (
            <div className="agenda-case-picker">
              <PatientPicker
                value={patient}
                disabled={!!current || action.busy}
                error={fieldErrors.caseId}
                onChange={(next) => {
                  setPatient(next);
                  clearFieldError('caseId');
                }}
              />
              <p className="agenda-help">
                {current
                  ? 'Para cambiar el paciente, cancela esta reserva y crea una nueva.'
                  : 'Busca por nombre y selecciona un registro. Los nombres no se muestran en el calendario compartido.'}
              </p>
            </div>
          )}
          <FormField label="Nota operativa (opcional)" error={fieldErrors.note}>
            {(props) => (
              <textarea
                {...props}
                rows={3}
                maxLength={500}
                value={note}
                onChange={(event) => {
                  setNote(event.target.value);
                  clearFieldError('note');
                }}
              />
            )}
          </FormField>
          <p className="agenda-help">
            Hasta 500 caracteres. Incluye solo indicaciones para usar el
            ambiente. Visible para ti y Dirección.
          </p>
        </fieldset>
        {notice && <p role="status">{notice}</p>}
        {action.error && <p role="alert">{action.error}</p>}
        <footer>
          <button type="button" disabled={action.busy} onClick={onClose}>
            Volver
          </button>
          <button
            className="primary-button"
            type="submit"
            disabled={action.busy}
          >
            {action.busy
              ? 'Guardando…'
              : current
                ? 'Guardar cambios'
                : 'Reservar'}
          </button>
        </footer>
      </form>
    </AgendaDialog>
  );
}

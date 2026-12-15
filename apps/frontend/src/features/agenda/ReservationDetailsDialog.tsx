import { useCallback, useState } from 'react';
import { useActionFeedback } from '../../components/ActionFeedback';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { useAsyncResource, useAsyncMutation } from '../../lib/useAsyncResource';
import { AgendaDialog } from './AgendaDialog';
import { getReservation, cancelReservation } from './agenda.api';
import { localParts } from './agenda.calendar';
import { kindLabels } from './agenda.validation';
import type { ReservationDetails } from './agenda.types';
export function ReservationDetailsDialog({
  id,
  onClose,
  onEdit,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  onEdit: (details: ReservationDetails) => void;
  onChanged: () => Promise<void>;
}) {
  const loader = useCallback(
    (signal: AbortSignal) => getReservation(id, signal),
    [id],
  );
  const resource = useAsyncResource(loader),
    action = useAsyncMutation();
  const [confirm, setConfirm] = useState(false);
  const feedback = useActionFeedback();
  const [now] = useState(() => Date.now());
  const details = resource.data,
    reservation = details?.reservation;
  const time = (value: string) => localParts(value).time;
  async function cancel() {
    if (!reservation) return;
    await action.run(
      (signal) => cancelReservation(id, reservation.version, signal),
      async () => {
        await onChanged();
        feedback.success('Reserva cancelada correctamente.');
      },
    );
  }
  return (
    <AgendaDialog
      title="Detalle de la reserva"
      busy={action.busy}
      onClose={onClose}
    >
      <div className="agenda-dialog-body">
        {resource.busy ? (
          <LoadingIndicator label="Cargando reserva" />
        ) : resource.error ? (
          <p role="alert">
            {resource.error}{' '}
            <button
              type="button"
              onClick={() => {
                void resource.refresh();
              }}
            >
              Reintentar
            </button>
          </p>
        ) : (
          reservation &&
          details && (
            <>
              <h3>{reservation.roomName ?? 'Ambiente anterior'}</h3>
              <dl className="agenda-detail-list">
                <dt>Fecha</dt>
                <dd>
                  {new Intl.DateTimeFormat('es-BO', {
                    dateStyle: 'long',
                    timeZone: 'America/La_Paz',
                  }).format(new Date(reservation.startsAt))}
                </dd>
                <dt>Horario</dt>
                <dd>
                  {time(reservation.startsAt)}–{time(reservation.endsAt)} ·
                  Bolivia
                </dd>
                <dt>Reservado por</dt>
                <dd>{reservation.bookedByName}</dd>
                <dt>Estado</dt>
                <dd>
                  {reservation.status === 'cancelled'
                    ? 'Cancelada'
                    : Date.parse(reservation.endsAt) < now
                      ? 'Histórica'
                      : 'Reservada'}
                </dd>
                {details.privateDetails && (
                  <>
                    <dt>Tipo de uso</dt>
                    <dd>
                      {kindLabels[details.privateDetails.kind] ??
                        'Reserva anterior'}
                    </dd>
                    {details.privateDetails.caseCode && (
                      <>
                        <dt>Caso</dt>
                        <dd>{details.privateDetails.caseCode}</dd>
                      </>
                    )}
                    {details.privateDetails.patientName && (
                      <>
                        <dt>Paciente</dt>
                        <dd>{details.privateDetails.patientName}</dd>
                      </>
                    )}
                    {details.privateDetails.note && (
                      <>
                        <dt>Nota operativa</dt>
                        <dd className="agenda-note">
                          {details.privateDetails.note}
                        </dd>
                      </>
                    )}
                  </>
                )}
              </dl>
              {!details.canEdit && (
                <p className="agenda-help">
                  Esta reserva es de consulta. Las reservas pasadas se conservan
                  como histórico.
                </p>
              )}
              {!!details.history?.length && (
                <details className="agenda-history">
                  <summary>Historial de cambios</summary>
                  <ol>
                    {details.history.map((item) => (
                      <li key={item.id}>
                        <strong>
                          {item.status === 'cancelled'
                            ? 'Cancelada'
                            : 'Actualizada'}
                        </strong>{' '}
                        por {item.changedByName}
                        <br />
                        {new Intl.DateTimeFormat('es-BO', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                          timeZone: 'America/La_Paz',
                        }).format(new Date(item.changedAt))}
                        <br />
                        {item.previousRoomName} {time(item.previousStartsAt)}–
                        {time(item.previousEndsAt)} → {item.roomName}{' '}
                        {time(item.startsAt)}–{time(item.endsAt)}
                      </li>
                    ))}
                  </ol>
                  {details.history.length === 100 && (
                    <p>Se muestran los últimos 100 cambios.</p>
                  )}
                </details>
              )}
              {confirm && (
                <div className="agenda-cancel-confirm">
                  <p>
                    ¿Cancelar esta reserva? El horario quedará disponible y el
                    registro permanecerá en el histórico.
                  </p>
                  <button
                    type="button"
                    disabled={action.busy}
                    onClick={() => setConfirm(false)}
                  >
                    Conservar reserva
                  </button>
                  <button
                    type="button"
                    className="danger-button"
                    disabled={action.busy}
                    onClick={() => {
                      void cancel();
                    }}
                  >
                    {action.busy ? 'Cancelando…' : 'Confirmar cancelación'}
                  </button>
                </div>
              )}
              {action.error && <p role="alert">{action.error}</p>}
              <footer>
                <button type="button" disabled={action.busy} onClick={onClose}>
                  Cerrar
                </button>
                {details.canEdit && !confirm && (
                  <>
                    <button type="button" onClick={() => onEdit(details)}>
                      Editar
                    </button>
                    <button
                      type="button"
                      className="danger-button"
                      onClick={() => setConfirm(true)}
                    >
                      Cancelar reserva
                    </button>
                  </>
                )}
              </footer>
            </>
          )
        )}
      </div>
    </AgendaDialog>
  );
}

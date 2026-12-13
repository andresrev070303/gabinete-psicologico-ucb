import { useCallback } from 'react';
import type { AuthenticatedIdentity } from '../auth/auth.types';
import { canTrackPractice } from './practicum-access';
import { initializeOwnPlacement, listOwnPlacements } from './practicum.api';
import { usePracticumResource } from './usePracticumResource';
import { PracticeWorkspace, PracticeWorkspaceLoading } from './PracticeWorkspace';
import type { PracticeView } from './PracticeWorkspace';
import { useActionFeedback } from '../../components/ActionFeedback';

export function PracticumPersonalPanel({
  identity,
  view,
}: {
  identity: AuthenticatedIdentity['identity'];
  view: PracticeView;
}) {
  const tracking = canTrackPractice(identity);
  const feedback = useActionFeedback();
  const load = useCallback(
    async (signal: AbortSignal) => {
      const existing = (await listOwnPlacements(null, signal)).items.find(
        (item) => item.studentAccountId === identity.accountId,
      );
      if (existing || !tracking) return existing ?? null;
      const confirmed = await feedback.confirm({
        title: '¿Preparar tu espacio de práctica?',
        message: 'Se habilitará tu registro personal para organizar actividades y horas.',
        confirmLabel: 'Preparar espacio',
      });
      if (!confirmed) return null;
      const placement = await initializeOwnPlacement(signal);
      feedback.success('Tu espacio de práctica está listo.');
      return placement;
    },
    [tracking, identity.accountId, feedback],
  );
  const resource = usePracticumResource(load);
  return (
    <div className="practice-feature">
      {resource.error && <p role="alert">{resource.error}</p>}
      {resource.busy && !resource.data && (
        <PracticeWorkspaceLoading
          label="Cargando registros de práctica"
          showActions={tracking}
        />
      )}
      {!resource.busy && !resource.data && !resource.error && (
        <p className="surface-panel">
          {tracking
            ? 'El espacio de práctica aún no está preparado. Puedes intentarlo de nuevo cuando quieras.'
            : 'Tu cuenta tiene acceso de consulta y todavía no hay horas registradas.'}
        </p>
      )}
      {resource.data && (
        <PracticeWorkspace
          key={resource.data.id + '-' + view}
          placementId={resource.data.id}
          identity={identity}
          view={view}
          onChanged={resource.refresh}
        />
      )}
      {(resource.error || (!resource.busy && !resource.data)) && (
        <button
          type="button"
          disabled={resource.busy}
          onClick={() => {
            void resource.refresh();
          }}
        >
          Reintentar
        </button>
      )}
    </div>
  );
}

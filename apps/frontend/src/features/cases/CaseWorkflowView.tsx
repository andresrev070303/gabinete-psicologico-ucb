import { useId, useState } from 'react';
import type { CaseWorkflowView as CaseWorkflow } from './cases.types';

type Tab = 'workflow' | 'person' | 'files';
const activeStates = [
  { code: 'waiting', label: 'En espera' },
  { code: 'assigned', label: 'Asignado' },
  { code: 'evaluation', label: 'En evaluación' },
  { code: 'follow_up', label: 'En seguimiento' },
  { code: 'concluded', label: 'Concluido' },
] as const;
const closingStates = [
  { code: 'referred', label: 'Derivado' },
  { code: 'interrupted', label: 'Interrumpido' },
] as const;
const sexLabels: Readonly<Record<string, string>> = {
  female: 'Mujer',
  male: 'Hombre',
  intersex: 'Intersexual',
  other: 'Otro',
  not_disclosed: 'Prefiere no indicar',
};
const affiliationLabels: Readonly<Record<string, string>> = {
  student: 'Estudiante',
  teacher: 'Docente',
  staff: 'Administrativo/a',
  alumni: 'Egresado/a',
  older_adult: 'Adulto mayor',
  external: 'Persona externa',
  intern: 'Pasante',
  other: 'Otro',
};
function ageAt(birthDate: string | null, timestamp: string): number | null {
  if (!birthDate) return null;
  const born = new Date(`${birthDate}T00:00:00Z`);
  const at = new Date(timestamp);
  if (!Number.isFinite(born.getTime()) || !Number.isFinite(at.getTime())) return null;
  const local = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(at);
  const [year, month, day] = local.split('-').map(Number);
  let age = year! - born.getUTCFullYear();
  if (month! < born.getUTCMonth() + 1 ||
      (month === born.getUTCMonth() + 1 && day! < born.getUTCDate())) age--;
  return age >= 0 && age <= 120 ? age : null;
}
function localDate(value: string): string {
  return new Intl.DateTimeFormat('es-BO', {
    dateStyle: 'medium', timeZone: 'America/La_Paz',
  }).format(new Date(value));
}

export function CaseWorkflowView({
  item,
  showCreator,
  canEdit = false,
  onEdit,
  onBack,
}: {
  item: CaseWorkflow;
  showCreator: boolean;
  canEdit?: boolean;
  onEdit?: () => void;
  onBack: () => void;
}) {
  const id = useId();
  const [tab, setTab] = useState<Tab>('workflow');
  const reached = new Set(item.stateHistory.map((event) => event.toState));
  const closingOutcome = closingStates.find((state) => state.code === item.state);
  const branchOrigin = [...activeStates.slice(0, 4)].reverse().find((state) => reached.has(state.code)) ?? activeStates[0];
  const branchColumn = activeStates.findIndex((state) => state.code === branchOrigin.code) + 1;
  const person = item.person;
  const age = ageAt(person.birthDate, item.openedAt);

  return (
    <section className="case-workspace" aria-label={`Caso ${item.caseNumber}`}>
      <header className="case-workspace-heading surface-panel">
        <div>
          <span className="eyebrow">Seguimiento del caso</span>
          <h2>{item.caseNumber}</h2>
          <p>{person.givenNames} {person.familyNames}</p>
          {showCreator && <small>Registrado por: {item.createdByName}</small>}
        </div>
        <div className="case-workflow-current">
          <span className="case-state-pill">{item.stateLabel}</span>
          <small>{item.responsibleName ? `Responsable: ${item.responsibleName}` : 'Sin responsable asignado'}</small>
        </div>
      </header>

      {item.linkedRequest && (
        <p className="case-linked-notice" role="status">
          La solicitud se vinculó al caso abierto. Se conserva su responsable y su estado actual.
        </p>
      )}

      <div className="case-view-tabs" role="tablist" aria-label="Información del caso">
        {([
          ['workflow', 'Workflow del caso'],
          ['person', 'Ficha de la persona'],
          ['files', 'Archivos'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            id={`${id}-${key}-tab`}
            type="button"
            role="tab"
            aria-selected={tab === key}
            aria-controls={`${id}-${key}-panel`}
            onClick={() => setTab(key)}
          >
            {label}
            {key === 'files' && <span className="case-coming-soon">Próximamente</span>}
          </button>
        ))}
      </div>

      {tab === 'workflow' && (
        <section id={`${id}-workflow-panel`} role="tabpanel" aria-labelledby={`${id}-workflow-tab`} className="surface-panel case-workflow-panel">
          <div className="case-section-heading">
            <div>
              <h3>Estado del caso</h3>
            </div>
            <time dateTime={item.openedAt}>Abierto {localDate(item.openedAt)}</time>
          </div>
          <div className="case-flow-diagram">
          <ol className="case-state-list">
            {activeStates.map((state) => {
              const current = state.code === item.state;
              const completed = reached.has(state.code) && !current;
              const notSelected = state.code === 'concluded' && Boolean(closingOutcome);
              return (
                <li key={state.code} className={[
                  'case-state-step',
                  current ? 'is-current' : '',
                  completed ? 'is-complete' : '',
                  notSelected ? 'is-not-selected' : '',
                ].filter(Boolean).join(' ')} aria-current={current ? 'step' : undefined}>
                  <span className="case-state-marker" aria-hidden="true">{current ? '●' : completed ? '✓' : '○'}</span>
                  <span>{state.label}</span>
                  {current && <small>Estado actual</small>}
                </li>
              );
            })}
          </ol>
          {closingOutcome && (
            <div className={`case-state-branch is-${closingOutcome.code}`} style={{ gridColumn: branchColumn }} aria-label={`Resultado alternativo: ${closingOutcome.label}`}>
              <span className="case-state-marker" aria-hidden="true">●</span>
              <span>{closingOutcome.label}</span>
            </div>
          )}
          </div>
          <h3 className="case-history-title">Historial del workflow</h3>
          <ol className="case-history-list">
            {item.stateHistory.map((event) => (
              <li key={event.id}>
                <time dateTime={event.changedAt}>{localDate(event.changedAt)}</time>
                <div>
                  <strong>{event.toStateLabel}</strong>
                  {event.reason && <p>{event.reason}</p>}
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {tab === 'person' && (
        <section id={`${id}-person-panel`} role="tabpanel" aria-labelledby={`${id}-person-tab`} className="surface-panel case-person-panel">
          <div className="case-section-heading">
            <div>
              <h3>Ficha de la persona</h3>
              <p>Datos de identificación asociados a este caso. El estado corresponde al caso, no a la persona.</p>
            </div>
          </div>
          <dl className="case-person-details">
            <div><dt>CI</dt><dd>{person.identityDocNumber}</dd></div>
            <div><dt>Fecha de nacimiento</dt><dd>{person.birthDate ? `${person.birthDate}${age !== null ? ` · ${age} años al abrir el caso` : ''}` : 'No registrada'}</dd></div>
            <div><dt>Sexo registrado</dt><dd>{person.sexRecorded ? sexLabels[person.sexRecorded] ?? person.sexRecorded : 'No indicado'}</dd></div>
            <div><dt>Vínculo con la UCB</dt><dd>{person.affiliationKind ? affiliationLabels[person.affiliationKind] ?? person.affiliationKind : 'No registrado'}</dd></div>
            <div><dt>Carrera o programa</dt><dd>{person.academicProgramName ?? 'No registrado'}</dd></div>
            <div><dt>Ocupación</dt><dd>{person.occupationLabel === 'Otro' ? person.occupationOther ?? 'Otro' : person.occupationLabel ?? 'No registrada'}</dd></div>
            <div><dt>Teléfono</dt><dd>{person.contactPhone ?? 'No registrado'}</dd></div>
            <div><dt>Correo</dt><dd>{person.contactEmail ?? 'No registrado'}</dd></div>
          </dl>
        </section>
      )}

      {tab === 'files' && (
        <section id={`${id}-files-panel`} role="tabpanel" aria-labelledby={`${id}-files-tab`} className="surface-panel case-files-placeholder">
          <span className="case-file-placeholder-icon" aria-hidden="true">▱</span>
          <h3>Archivos del caso</h3>
          <p>La carga y consulta de archivos se habilitará en una siguiente etapa.</p>
          <small>Esta sección todavía no recibe ni almacena documentos.</small>
        </section>
      )}

      <div className="case-workspace-actions">
        {canEdit && onEdit && (
          <button type="button" onClick={onEdit}>Editar caso</button>
        )}
        <button type="button" className="primary-button" onClick={onBack}>Volver a casos</button>
      </div>
    </section>
  );
}

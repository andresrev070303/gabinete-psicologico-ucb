import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAsyncResource } from '../../lib/useAsyncResource';
import { ListSearch } from '../../components/ListSearch';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { useAutoRefresh } from '../../lib/useAutoRefresh';
import type { AuthenticatedIdentity } from '../auth/auth.types';
import { canEditCases, canIntakeCases } from './cases-access';
import { CaseIntakeWizard } from './CaseIntakeWizard';
import { CaseWorkflowView } from './CaseWorkflowView';
import { getCaseIntakeOptions, getCases, getCaseWorkflow } from './cases.api';
import type { CaseSummary, CaseWorkflowView as CaseWorkflow } from './cases.types';
import '../../styles/cases.css';

function displayDate(value: string): string {
  return new Intl.DateTimeFormat('es-BO', { dateStyle: 'medium', timeZone: 'America/La_Paz' }).format(new Date(value));
}

export function CasesPanel({
  identity,
  showCreator,
}: {
  identity: AuthenticatedIdentity['identity'];
  showCreator: boolean;
}) {
  const [workflow, setWorkflow] = useState<CaseWorkflow | null>(null);
  const [creating, setCreating] = useState(false);
  const [editingCase, setEditingCase] = useState<CaseWorkflow | null>(null);
  const [searchText, setSearchText] = useState('');
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const canCreate = canIntakeCases(identity);
  const canEdit = canEditCases(identity);
  const modalOpen = creating || editingCase !== null;
  const loadOptions = useCallback((signal: AbortSignal) => getCaseIntakeOptions(signal), []);
  const loadCases = useCallback((signal: AbortSignal) => getCases(signal), []);
  const options = useAsyncResource(loadOptions, canCreate || canEdit);
  const cases = useAsyncResource(loadCases);
  const filteredCases = useMemo(() => {
    const query = searchText.normalize('NFD').replace(/\p{M}/gu, '').trim().toLocaleLowerCase('es');
    if (!query) return cases.data ?? [];
    return (cases.data ?? []).filter((item) =>
      `${item.personName} ${item.identityDocNumber} ${item.caseNumber}`
        .normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es').includes(query),
    );
  }, [cases.data, searchText]);
  const defaultResponsibleAccountId = identity.roles.includes('psychologist') && !identity.roles.includes('director')
    ? identity.accountId
    : '';
  const searchCases = useCallback((query: string) => setSearchText(query), []);
  useAutoRefresh(cases.refresh, !cases.busy && !modalOpen && !workflow && !openingId);

  useEffect(() => {
    if (modalOpen && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [modalOpen]);

  function closeModal(): void {
    setCreating(false);
    setEditingCase(null);
    if (dialog.current?.open) dialog.current.close();
  }

  async function openCase(item: CaseSummary, forEdit = false): Promise<void> {
    setOpeningId(item.id);
    setOpenError(null);
    try {
      const detail = await getCaseWorkflow(item.id, new AbortController().signal);
      if (forEdit) {
        setEditingCase(detail);
      } else {
        setWorkflow(detail);
      }
    } catch (error) {
      setOpenError(error instanceof Error ? error.message : 'No se pudo abrir el caso.');
    } finally {
      setOpeningId(null);
    }
  }

  const wizardDialog = modalOpen ? (
    <dialog
      ref={dialog}
      className="case-intake-dialog"
      aria-labelledby="case-intake-dialog-title"
      onClose={closeModal}
      onClick={(event) => { if (event.target === dialog.current) dialog.current?.close(); }}
    >
      <div className="case-intake-dialog-content">
        <button className="case-dialog-close" type="button" aria-label="Cerrar" onClick={() => dialog.current?.close()}><span aria-hidden="true">×</span></button>
        {!options.data ? (
          <div className="case-intake-panel" aria-busy={options.busy}>
            {options.error ? <div role="alert"><p>{options.error}</p><button type="button" onClick={() => void options.refresh()}>Reintentar</button></div> : <LoadingIndicator label="Cargando opciones del registro" />}
          </div>
        ) : (
          <CaseIntakeWizard
            key={editingCase ? `edit-${editingCase.id}-${editingCase.version ?? 1}` : 'create'}
            options={options.data}
            defaultResponsibleAccountId={defaultResponsibleAccountId}
            initialCase={editingCase}
            onCreated={(item) => {
              setWorkflow(item);
              closeModal();
              void cases.refresh();
            }}
          />
        )}
      </div>
    </dialog>
  ) : null;

  if (workflow)
    return (
      <>
        <CaseWorkflowView
          item={workflow}
          showCreator={showCreator}
          canEdit={canEdit}
          onEdit={() => setEditingCase(workflow)}
          onBack={() => { setWorkflow(null); void cases.refresh(); }}
        />
        {wizardDialog}
      </>
    );

  return (
    <div className="cases-feature">
      <header className="list-toolbar">
        <ListSearch
          label="Buscar casos"
          placeholder="Nombre, CI o número de caso"
          onSearch={searchCases}
          initialQuery={searchText}
          disabled={cases.busy}
        />
        {canCreate && (
          <div className="list-actions">
            <button type="button" className="primary-button" onClick={() => setCreating(true)}>
              + Registrar caso
            </button>
          </div>
        )}
      </header>
      <section className="case-list-panel surface-panel" aria-label="Casos registrados">
      {openError && <p className="case-list-error" role="alert">{openError}</p>}
      {cases.error ? (
        <div className="case-list-error" role="alert">
          <p>{cases.error}</p>
          <button type="button" onClick={() => void cases.refresh()}>Reintentar</button>
        </div>
      ) : cases.busy ? (
        <LoadingIndicator label="Cargando casos" />
      ) : cases.data?.length && filteredCases.length ? (
        <div className="accounts-table case-table-wrap">
          <table className="case-table">
            <caption className="sr-only">Casos registrados</caption>
            <thead>
              <tr>
                <th scope="col">Caso y persona</th>
                <th scope="col">Responsable</th>
                {showCreator && <th scope="col">Registrado por</th>}
                <th scope="col">Fecha de apertura</th>
                <th scope="col">Estado</th>
                <th scope="col"><span className="sr-only">Acción</span></th>
              </tr>
            </thead>
            <tbody>
          {filteredCases.map((item: CaseSummary) => (
            <tr key={item.id}>
              <td>
                <strong>{item.personName}</strong>
                <small>Caso {item.caseNumber} · CI {item.identityDocNumber}</small>
              </td>
              <td>{item.responsibleName ?? 'Sin asignar'}</td>
              {showCreator && <td>{item.createdByName}</td>}
              <td>{displayDate(item.openedAt)}</td>
              <td><span className="case-state-pill">{item.stateLabel}</span></td>
              <td>
                <div className="case-table-actions">
                  <button type="button" disabled={openingId !== null} onClick={() => void openCase(item)}>
                    {openingId === item.id ? 'Abriendo…' : 'Ver caso'}
                  </button>
                  {canEdit && (
                    <button type="button" disabled={openingId !== null} onClick={() => void openCase(item, true)}>
                      Editar
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="case-list-empty">
          <h3>{cases.data?.length ? 'No hay casos que coincidan' : 'Aún no hay casos registrados'}</h3>
        </div>
      )}

      {wizardDialog}
      </section>
    </div>
  );
}

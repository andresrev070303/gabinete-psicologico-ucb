import { useCallback, useEffect, useRef, useState } from 'react';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { listIdentityAudit } from './account-lifecycle.api';
import { useAutoRefresh } from '../../lib/useAutoRefresh';
import type { IdentityAuditPage } from './accounts.types';
import {
  formatDateTime,
  getAuditActionLabel,
  getAuditFieldLabel,
  getUserError,
} from '../../lib/presentation';
export function IdentityAuditPanel() {
  const [opened, setOpened] = useState(false);
  return (
    <section className="accounts-feature" aria-label="Auditoría de accesos">
      <div className="list-toolbar">
        <button type="button" onClick={() => setOpened(!opened)}>
          {opened ? 'Ocultar auditoría' : 'Mostrar auditoría'}
        </button>
      </div>
      {opened && <AuditDetails />}
    </section>
  );
}
function AuditDetails() {
  const [page, setPage] = useState<IdentityAuditPage | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    void listIdentityAudit(1, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) {
          setPage(result);
          setBusy(false);
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(getUserError(failure));
          setBusy(false);
        }
      },
    );
    return () => active.current?.abort();
  }, []);
  async function load(number: number, silent = false) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    if (!silent) setBusy(true);
    setError(null);
    try {
      const result = await listIdentityAudit(number, controller.signal);
      if (!controller.signal.aborted) {
        setPage(result);
        setError(null);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(getUserError(failure));
    } finally {
      if (!controller.signal.aborted && !silent) setBusy(false);
    }
  }
  const refreshAudit = useCallback(
    () => load(page?.page ?? 1, true),
    [page?.page],
  );
  useAutoRefresh(refreshAudit, !busy);
  return (
    <div className="accounts-feature" aria-busy={busy}>
      {error && <p role="alert">{error}</p>}
      <div className="accounts-panel">
        {busy ? (
          <div className="accounts-list-loading"><LoadingIndicator label="Cargando auditoría" /></div>
        ) : (
          <>
        <div className="accounts-table">
          <table>
            <caption>Operaciones dentro de tu ámbito autorizado</caption>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Acción</th>
                <th>Cuenta</th>
                <th>Responsable / sesión / solicitud</th>
                <th>Campos modificados / motivo</th>
              </tr>
            </thead>
            <tbody>
              {page?.items.map((entry) => (
                <tr key={entry.id}>
                  <td>{formatDateTime(entry.occurredAt)}</td>
                  <td>{getAuditActionLabel(entry.action)}</td>
                  <td>{entry.targetAccountId ?? 'Sistema'}</td>
                  <td>
                    {entry.actorAccountId ?? 'Sistema'}
                    <br />
                    {entry.sessionId ?? 'Sin sesión'}
                    <br />
                    {entry.requestId}
                  </td>
                  <td>
                    {entry.changedFields.map(getAuditFieldLabel).join(', ')}
                    {entry.reason && <p>{entry.reason}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {page?.total === 0 && (
          <p>No hay operaciones registradas en tu ámbito autorizado.</p>
        )}
        {page && (
          <nav aria-label="Páginas de auditoría">
            <button
              type="button"
              disabled={busy || page.page === 1}
              onClick={() => {
                void load(page.page - 1);
              }}
            >
              Página anterior de auditoría
            </button>
            <span>Página {page.page}</span>
            <button
              type="button"
              disabled={busy || page.page * page.pageSize >= page.total}
              onClick={() => {
                void load(page.page + 1);
              }}
            >
              Página siguiente de auditoría
            </button>
          </nav>
        )}
          </>
        )}
      </div>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { AuthenticatedIdentity } from '../auth/auth.types';
import { listAccounts, inviteDirector, assignDirector } from './accounts.api';
import { inviteOperational } from './account-lifecycle.api';
import { AccountInvitationDialog } from './AccountInvitationDialog';
import { selectedRoles } from './operational-roles';
import { InvitationResult } from './InvitationResult';
import { AccountEditor } from './AccountEditor';
import {
  getEmailError,
  getContactPhoneError,
  normalizeContactPhone,
  getIdentityDocumentError,
  getIdentityDocumentNumberError,
  getIdentityDocumentComplementError,
  combineIdentityDocument,
  getNameError,
  hasFieldErrors,
  IdentityValidationError,
  normalizeEmail,
  normalizeName,
} from '../../lib/identity-validation';
import { useFieldErrors } from '../../lib/useFieldErrors';
import { useAsyncResource } from '../../lib/useAsyncResource';
import { ListSearch } from '../../components/ListSearch';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { useAutoRefresh } from '../../lib/useAutoRefresh';
import { useActionFeedback } from '../../components/ActionFeedback';
import {
  getAccountStatusLabel,
  getRoleSummary,
  getUserError,
} from '../../lib/presentation';
import type { AccountSummary, DirectorInvitation } from './accounts.types';

export function AccountsPanel({
  identity,
}: {
  identity: AuthenticatedIdentity['identity'];
}) {
  const [page, setPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [mutating, setMutating] = useState(false);
  const loader = useCallback(
    (signal: AbortSignal) => listAccounts(page, signal, searchQuery),
    [page, searchQuery],
  );
  const resource = useAsyncResource(loader);
  const accounts = resource.data;
  const busy = resource.busy || mutating;
  const searchAccounts = useCallback((query: string) => {
    setSearchQuery(query);
    setPage(1);
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [invitation, setInvitation] = useState<DirectorInvitation | null>(null);
  const [invitationOpen, setInvitationOpen] = useState(false);
  const [invitationError, setInvitationError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AccountSummary | null>(null);
  const [managed, setManaged] = useState<AccountSummary | null>(null);
  const active = useRef<AbortController | null>(null);
  const { fieldErrors, setFieldErrors, clearFieldError } = useFieldErrors();
  const feedback = useActionFeedback();
  useAutoRefresh(resource.refresh, !resource.busy && !invitationOpen && !managed && !selected && !mutating);
  const fail = (failure: unknown) => setError(getUserError(failure));
  async function load(nextPage: number) {
    setError(null);
    if (nextPage === page) await resource.refresh();
    else setPage(nextPage);
  }
  useEffect(() => () => active.current?.abort(), []);
  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutating) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const input = {
      identityDocNumber: String(data.get('identityDocNumber') ?? ''),
      givenNames: String(data.get('givenNames') ?? ''),
      familyNames: String(data.get('familyNames') ?? ''),
      email: normalizeEmail(String(data.get('email') ?? '')),
    };
    const roles = selectedRoles(data);
    const complement = String(data.get('identityDocComplement') ?? '');
    const phone = String(data.get('contactPhone') ?? '');
    const document = combineIdentityDocument(
      input.identityDocNumber,
      complement,
    );
    const numberError = getIdentityDocumentNumberError(input.identityDocNumber);
    const complementError = getIdentityDocumentComplementError(complement);
    const errors = {
      identityDocNumber:
        numberError ??
        (complementError ? undefined : getIdentityDocumentError(document)),
      identityDocComplement: complementError,
      givenNames: getNameError(input.givenNames),
      familyNames: getNameError(input.familyNames, 'familyNames'),
      email: getEmailError(input.email),
      contactPhone: getContactPhoneError(phone),
      roleCodes:
        canInviteOperational && roles.length !== 1
          ? 'Selecciona un rol operativo.'
          : undefined,
    };
    setInvitationError(null);
    setFieldErrors(errors);
    if (hasFieldErrors(errors)) return;
    const contactPhone = normalizeContactPhone(phone);
    const normalizedInput = {
      ...input,
      ...(contactPhone ? { contactPhone } : {}),
      identityDocNumber: input.identityDocNumber.trim(),
      ...(complement.trim()
        ? { identityDocComplement: complement.trim().toUpperCase() }
        : {}),
      givenNames: normalizeName(input.givenNames),
      familyNames: normalizeName(input.familyNames),
    };
    const confirmed = await feedback.confirm({
      title: 'Crear invitación',
      message: `Se creará una invitación para ${normalizedInput.email}. La persona recibirá acceso según el perfil asignado.`,
      confirmLabel: 'Crear invitación',
    });
    if (!confirmed) return;
    const controller = new AbortController();
    active.current = controller;
    setMutating(true);
    setError(null);
    setInvitation(null);
    try {
      const result = canInviteOperational
        ? await inviteOperational(
            { ...normalizedInput, roleCodes: roles },
            controller.signal,
          )
        : await inviteDirector(normalizedInput, controller.signal);
      if (!controller.signal.aborted) {
        setInvitation(result);
        feedback.success(`Invitación creada para ${normalizedInput.email}.`);
        form.reset();
        setInvitationOpen(false);
        await load(1);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (failure instanceof IdentityValidationError)
          setFieldErrors(failure.fields);
        else setInvitationError(getUserError(failure));
      }
    } finally {
      if (!controller.signal.aborted) setMutating(false);
    }
  }
  async function designate() {
    if (!selected) return;
    const controller = new AbortController();
    active.current = controller;
    setMutating(true);
    setError(null);
    try {
      await assignDirector(selected.accountId, controller.signal);
      if (!controller.signal.aborted) {
        setSelected(null);
        await load(accounts?.page ?? 1);
        feedback.success(`Designación actualizada para ${selected.givenNames} ${selected.familyNames}.`);
      }
    } catch (failure) {
      if (!controller.signal.aborted) fail(failure);
    } finally {
      if (!controller.signal.aborted) setMutating(false);
    }
  }
  const canInviteDirector =
    identity.roles.includes('administrator') &&
    identity.permissions.includes('accounts.invite_director_candidate');
  const canInviteOperational =
    identity.roles.includes('director') &&
    identity.permissions.includes('accounts.invite_operational');
  const canInvite = canInviteDirector || canInviteOperational;
  const canAssign =
    identity.roles.includes('administrator') &&
    identity.permissions.includes('director.assign');
  return (
    <div className="accounts-feature" aria-busy={busy}>
      <header className="list-toolbar">
        <ListSearch
          label="Buscar usuarios"
          placeholder="Nombre, correo o CI"
          onSearch={searchAccounts}
          initialQuery={searchQuery}
          disabled={mutating}
        />
        <div className="list-actions">
          {canInvite && (
            <button
              type="button"
              className="primary-button"
              aria-haspopup="dialog"
              disabled={busy}
              onClick={() => {
                setFieldErrors({});
                setInvitationError(null);
                setInvitationOpen(true);
              }}
            >
              Nuevo usuario
            </button>
          )}
        </div>
      </header>
      {(error || resource.error) && (
        <p role="alert">{error || resource.error}</p>
      )}
      {canInvite && invitationOpen && (
        <AccountInvitationDialog
          operational={canInviteOperational}
          busy={mutating}
          error={invitationError}
          fieldErrors={fieldErrors}
          onFieldChange={clearFieldError}
          onSubmit={invite}
          onClose={() => setInvitationOpen(false)}
        />
      )}
      {invitation && (
        <InvitationResult
          invitation={invitation}
          onDismiss={() => setInvitation(null)}
        />
      )}
      <section className="accounts-panel" aria-label="Listado de cuentas">
        {busy ? (
          <div className="accounts-list-loading">
            <LoadingIndicator label="Cargando cuentas" />
          </div>
        ) : (
          <>
        <div className="accounts-table">
          <table>
            <caption>Listado de cuentas</caption>
            <thead>
              <tr>
                <th aria-sort="ascending">Nombre</th>
                <th>CI</th>
                <th>Correo electrónico</th>
                <th>Estado</th>
                <th>Perfiles</th>
                <th>Acción</th>
              </tr>
            </thead>
            <tbody>
              {accounts?.items.map((account) => (
                <tr key={account.accountId}>
                  <td>
                    {account.givenNames} {account.familyNames}
                  </td>
                  <td>{account.identityDocNumber ?? 'Sin registrar'}</td>
                  <td>{account.email}</td>
                  <td>
                    <span
                      className={`account-status account-status--${account.status}`}
                    >
                      {getAccountStatusLabel(account.status)}
                    </span>
                  </td>
                  <td>{getRoleSummary(account.roles)}</td>
                  <td>
                    {((account.managementKind === 'operational' &&
                      identity.roles.includes('director')) ||
                      (account.managementKind === 'director' &&
                        identity.roles.includes('administrator'))) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setManaged(account);
                          setInvitation(null);
                        }}
                        aria-haspopup="dialog"
                      >
                        Gestionar cuenta
                      </button>
                    )}
                    {canAssign && account.canAssignDirector && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setSelected(account)}
                      >
                        Designar Director
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {accounts && accounts.total === 0 && (
          <p>
            {searchQuery
              ? 'No encontramos cuentas para esta búsqueda.'
              : 'No hay cuentas disponibles para tu perfil.'}
          </p>
        )}
        {accounts && (
          <nav aria-label="Páginas de cuentas">
            <button
              type="button"
              disabled={busy || accounts.page === 1}
              onClick={() => {
                void load(accounts.page - 1);
              }}
            >
              Anterior
            </button>
            <span>Página {accounts.page}</span>
            <button
              type="button"
              disabled={
                busy || accounts.page * accounts.pageSize >= accounts.total
              }
              onClick={() => {
                void load(accounts.page + 1);
              }}
            >
              Siguiente
            </button>
          </nav>
        )}
          </>
        )}
      </section>
      {managed && (
        <AccountEditor
          key={managed.accountId}
          account={managed}
          identity={identity}
          onChanged={() => load(accounts?.page ?? 1)}
          onLink={setInvitation}
          onClose={() => setManaged(null)}
        />
      )}
      {selected && (
        <fieldset>
          <legend>
            ¿Designar a {selected.givenNames} {selected.familyNames} como
            Director?
          </legend>
          <p>
            Esta acción reemplaza al Director actual y cierra las sesiones de
            las cuentas afectadas.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              void designate();
            }}
          >
            Confirmar designación del Director
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setSelected(null)}
          >
            Cancelar
          </button>
        </fieldset>
      )}
    </div>
  );
}

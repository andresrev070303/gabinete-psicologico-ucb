import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { AccountSummary, DirectorInvitation } from './accounts.types';
import type { AuthenticatedIdentity } from '../auth/auth.types';
import {
  changeRoles,
  disableAccount,
  issuePasswordReset,
  reinviteAccount,
  updateAccount,
} from './account-lifecycle.api';
import { OperationalRoleFields } from './OperationalRoleFields';
import { selectedRoles } from './operational-roles';
import { getUserError } from '../../lib/presentation';
import { FieldError } from '../../components/FieldError';
import { RequiredMark } from '../../components/RequiredMark';
import {
  getNameError,
  hasFieldErrors,
  IdentityValidationError,
  normalizeName,
} from '../../lib/identity-validation';
import { useFieldErrors } from '../../lib/useFieldErrors';

export function AccountEditor({
  account,
  identity,
  onChanged,
  onLink,
  onClose,
}: {
  account: AccountSummary;
  identity: AuthenticatedIdentity['identity'];
  onChanged: () => Promise<void>;
  onLink: (link: DirectorInvitation) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { fieldErrors, setFieldErrors, clearFieldError } = useFieldErrors();
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const permitted = (permission: string) =>
    identity.permissions.includes(permission);
  async function submit(
    event: FormEvent<HTMLFormElement>,
    work: (
      data: FormData,
      signal: AbortSignal,
    ) => Promise<void | DirectorInvitation>,
  ) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError(null);
    if (data.has('givenNames') && data.has('familyNames')) {
      const errors = {
        givenNames: getNameError(String(data.get('givenNames') ?? '')),
        familyNames: getNameError(
          String(data.get('familyNames') ?? ''),
          'familyNames',
        ),
      };
      setFieldErrors(errors);
      if (hasFieldErrors(errors)) return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError(null);
    try {
      const result = await work(data, controller.signal);
      if (!controller.signal.aborted) {
        if (result) onLink(result);
        await onChanged();
        onClose();
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (failure instanceof IdentityValidationError)
          setFieldErrors(failure.fields);
        else setError(getUserError(failure));
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const operational = account.managementKind === 'operational';
  return (
    <section aria-label={`Gestionar ${account.email}`} aria-busy={busy}>
      <h3>Gestionar {account.email}</h3>
      {error && <p role="alert">{error}</p>}
      {operational && permitted('accounts.update_operational') && (
        <form
          aria-label="Editar datos de la cuenta"
          noValidate
          onSubmit={(event) => {
            void submit(event, (data, signal) =>
              updateAccount(
                account.accountId,
                {
                  givenNames: normalizeName(
                    String(data.get('givenNames') ?? ''),
                  ),
                  familyNames: normalizeName(
                    String(data.get('familyNames') ?? ''),
                  ),
                  contactPhone:
                    String(data.get('contactPhone') ?? '').trim() || null,
                },
                signal,
              ),
            );
          }}
        >
          <label>
            <span>
              Nombres
              <RequiredMark />
            </span>
            <input
              name="givenNames"
              defaultValue={account.givenNames}
              required
              disabled={busy}
              aria-invalid={!!fieldErrors.givenNames}
              aria-describedby={
                fieldErrors.givenNames ? 'edit-given-names-error' : undefined
              }
              onChange={() => clearFieldError('givenNames')}
            />
          </label>
          <FieldError
            id="edit-given-names-error"
            message={fieldErrors.givenNames}
          />
          <label>
            <span>
              Apellidos
              <RequiredMark />
            </span>
            <input
              name="familyNames"
              defaultValue={account.familyNames}
              required
              disabled={busy}
              aria-invalid={!!fieldErrors.familyNames}
              aria-describedby={
                fieldErrors.familyNames ? 'edit-family-names-error' : undefined
              }
              onChange={() => clearFieldError('familyNames')}
            />
          </label>
          <FieldError
            id="edit-family-names-error"
            message={fieldErrors.familyNames}
          />
          <label>
            Teléfono de contacto
            <input
              name="contactPhone"
              type="tel"
              defaultValue={account.contactPhone ?? ''}
              maxLength={50}
              disabled={busy}
            />
          </label>
          <button disabled={busy}>Guardar datos</button>
        </form>
      )}
      {operational &&
        account.status !== 'disabled' &&
        permitted('roles.assign_operational') &&
        permitted('roles.revoke_operational') && (
          <form
            aria-label="Cambiar rol operativo"
            onSubmit={(event) => {
              void submit(event, (data, signal) =>
                changeRoles(account.accountId, selectedRoles(data), signal),
              );
            }}
          >
            <OperationalRoleFields
              roles={account.roles}
              disabled={busy}
              allowUnassigned
            />
            <p>
              Cambiar el rol cierra las sesiones de esta cuenta. Selecciona «Sin
              rol operativo» para retirar su acceso operativo.
            </p>
            <button disabled={busy}>Guardar rol</button>
          </form>
        )}
      {account.status !== 'disabled' &&
        permitted(
          operational ? 'accounts.disable_operational' : 'director.disable',
        ) && (
          <form
            aria-label="Desactivar cuenta"
            onSubmit={(event) => {
              void submit(event, (data, signal) =>
                disableAccount(
                  account.accountId,
                  String(data.get('reason')),
                  signal,
                ),
              );
            }}
          >
            <label>
              <span>
                Motivo de desactivación
                <RequiredMark />
              </span>
              <input
                name="reason"
                minLength={5}
                maxLength={240}
                required
                disabled={busy}
              />
            </label>
            <label>
              <input type="checkbox" required disabled={busy} />
              <span>
                Confirmo la desactivación de esta cuenta y la revocación de sus
                accesos.
                <RequiredMark />
              </span>
            </label>
            <button disabled={busy}>Desactivar cuenta</button>
          </form>
        )}
      {account.status !== 'active' &&
        permitted(
          operational ? 'accounts.reinvite_operational' : 'director.reinvite',
        ) && (
          <form
            aria-label="Volver a invitar"
            onSubmit={(event) => {
              void submit(event, (data, signal) =>
                reinviteAccount(
                  account.accountId,
                  operational ? selectedRoles(data) : [],
                  signal,
                ),
              );
            }}
          >
            {operational && (
              <OperationalRoleFields
                roles={account.roles.length ? account.roles : ['psychologist']}
                disabled={busy}
              />
            )}
            <p>
              El nuevo enlace reemplaza las invitaciones anteriores. Los accesos
              revocados no se restablecen automáticamente.
            </p>
            <button disabled={busy}>Crear nueva invitación</button>
          </form>
        )}
      {account.status === 'active' &&
        permitted(
          operational
            ? 'credentials.issue_operational_reset'
            : 'credentials.issue_director_reset',
        ) && (
          <form
            aria-label="Emitir recuperación de contraseña"
            onSubmit={(event) => {
              void submit(event, (_data, signal) =>
                issuePasswordReset(account.accountId, signal),
              );
            }}
          >
            <label>
              <input type="checkbox" required disabled={busy} />
              <span>
                Confirmo la emisión de un enlace privado de recuperación. Las
                sesiones se cerrarán al restablecer la contraseña.
                <RequiredMark />
              </span>
            </label>
            <button disabled={busy}>Emitir enlace de recuperación</button>
          </form>
        )}
      <button type="button" onClick={onClose} disabled={busy}>
        Cerrar edición de cuenta
      </button>
    </section>
  );
}

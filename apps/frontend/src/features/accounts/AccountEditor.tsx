import { useEffect, useId, useRef, useState } from 'react';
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
import { FormField } from '../../components/FormField';
import { FieldError } from '../../components/FieldError';
import { Icon } from '../../components/Icon';
import { useActionFeedback } from '../../components/ActionFeedback';
import { RequiredMark } from '../../components/RequiredMark';
import {
  getNameError,
  getContactPhoneError,
  normalizeContactPhone,
  hasFieldErrors,
  IdentityValidationError,
  normalizeName,
  getDisableReasonError,
  normalizeDisableReason,
  getAccountConfirmationError,
} from '../../lib/identity-validation';
import type { FieldErrors } from '../../lib/identity-validation';
import { useFieldErrors } from '../../lib/useFieldErrors';

type AccountAction = 'save' | 'disable' | 'reinvite' | 'reset';
const actionFailures: Record<AccountAction, string> = {
  save: 'No se pudieron guardar los cambios.',
  disable: 'No se pudo desactivar la cuenta.',
  reinvite: 'No se pudo crear la nueva invitación.',
  reset: 'No se pudo emitir el enlace de recuperación.',
};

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
  const submitting = useRef(false);
  const actionFeedback = useActionFeedback();
  const [action, setAction] = useState<AccountAction | null>(null);
  const [feedback, setFeedback] = useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const { fieldErrors, setFieldErrors, clearFieldError } = useFieldErrors();
  const active = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    element?.showModal();
    element?.querySelector<HTMLInputElement>('input:not(:disabled)')?.focus();
    return () => {
      active.current?.abort();
      if (element?.open) element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, []);
  const permitted = (permission: string) =>
    identity.permissions.includes(permission);
  const operational = account.managementKind === 'operational';
  const canEditProfile =
    operational && permitted('accounts.update_operational');
  const canEditRoles =
    operational &&
    ['active', 'invited'].includes(account.status) &&
    permitted('roles.assign_operational') &&
    permitted('roles.revoke_operational');
  function profileInput(data: FormData) {
    return {
      givenNames: normalizeName(String(data.get('givenNames') ?? '')),
      familyNames: normalizeName(String(data.get('familyNames') ?? '')),
      contactPhone: normalizeContactPhone(
        String(data.get('contactPhone') ?? ''),
      ),
    };
  }
  function rolesChanged(data: FormData) {
    const roles = selectedRoles(data);
    return (
      roles.length !== account.roles.length ||
      roles.some((role) => !account.roles.includes(role))
    );
  }
  function errorsFor(target: AccountAction): FieldErrors {
    return action === target ? fieldErrors : {};
  }
  function feedbackFor(target: AccountAction) {
    return (
      action === target &&
      feedback && (
        <p
          className="account-action-feedback"
          role={feedback.error ? 'alert' : 'status'}
        >
          {feedback.message}
        </p>
      )
    );
  }
  async function submit(
    event: FormEvent<HTMLFormElement>,
    target: AccountAction,
    work: (
      data: FormData,
      signal: AbortSignal,
    ) => Promise<void | DirectorInvitation>,
  ) {
    event.preventDefault();
    if (active.current || submitting.current) return;
    const data = new FormData(event.currentTarget);
    const errors: FieldErrors = {};
    if (target === 'save') {
      if (canEditProfile) {
        errors.givenNames = getNameError(String(data.get('givenNames') ?? ''));
        errors.familyNames = getNameError(
          String(data.get('familyNames') ?? ''),
          'familyNames',
        );
        errors.contactPhone = getContactPhoneError(
          String(data.get('contactPhone') ?? ''),
        );
      }
      if (canEditRoles && !data.has('roleCodes'))
        errors.roleCodes = 'Selecciona un rol operativo o «Sin rol operativo».';
    } else if (target === 'disable') {
      errors.reason = getDisableReasonError(String(data.get('reason') ?? ''));
      errors.confirmed = getAccountConfirmationError(
        data.has('confirmed'),
        'disable',
      );
    } else if (target === 'reset') {
      errors.confirmed = getAccountConfirmationError(
        data.has('confirmed'),
        'reset',
      );
    } else if (operational && selectedRoles(data).length !== 1) {
      errors.roleCodes =
        'Selecciona un rol operativo para la nueva invitación.';
    }
    setAction(target);
    setFeedback(null);
    setFieldErrors(errors);
    if (hasFieldErrors(errors)) return;
    if (target === 'save') {
      const input = profileInput(data);
      const profileChanged =
        canEditProfile &&
        (input.givenNames !== normalizeName(account.givenNames) ||
          input.familyNames !== normalizeName(account.familyNames) ||
          input.contactPhone !==
            normalizeContactPhone(account.contactPhone ?? ''));
      if (!profileChanged && !(canEditRoles && rolesChanged(data))) {
        setFeedback({ message: 'No hay cambios para guardar.', error: false });
        return;
      }
    }
    submitting.current = true;
    if (target === 'save' || target === 'reinvite') {
      const confirmed = await actionFeedback.confirm({
        title: target === 'save' ? 'Guardar cambios' : 'Crear nueva invitación',
        message: target === 'save'
          ? `Se actualizarán los datos o perfiles de ${account.email}. Si cambias los perfiles, sus sesiones se cerrarán.`
          : `Se emitirá un enlace nuevo para ${account.email} y se reemplazarán las invitaciones anteriores.`,
        confirmLabel: target === 'save' ? 'Guardar cambios' : 'Crear invitación',
      });
      if (!confirmed) {
        submitting.current = false;
        return;
      }
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    try {
      const result = await work(data, controller.signal);
      if (!controller.signal.aborted) {
        if (result) onLink(result);
        await onChanged();
        if (!controller.signal.aborted) {
          const messages: Record<AccountAction, string> = {
            save: 'Cambios de la cuenta guardados.',
            disable: 'Cuenta desactivada correctamente.',
            reinvite: 'Nueva invitación creada correctamente.',
            reset: 'Enlace privado de recuperación emitido correctamente.',
          };
          actionFeedback.success(messages[target]);
          onClose();
        }
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (failure instanceof IdentityValidationError)
          setFieldErrors(failure.fields);
        else
          setFeedback({
            message: `${actionFailures[target]} ${getUserError(failure)}`,
            error: true,
          });
      }
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        active.current = null;
      }
      submitting.current = false;
    }
  }
  const saveErrors = errorsFor('save');
  const disableErrors = errorsFor('disable');
  const resetErrors = errorsFor('reset');
  return (
    <dialog
      ref={dialog}
      className="account-management-dialog"
      aria-labelledby={headingId}
      aria-describedby={`${headingId}-email`}
      aria-busy={busy}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <div>
          <h2 id={headingId}>Gestionar cuenta</h2>
          <p id={`${headingId}-email`}>{account.email}</p>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Cerrar gestión de cuenta"
          disabled={busy}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </header>
      <div
        className="account-management-body"
        onChange={() => setFeedback(null)}
      >
        {(canEditProfile || canEditRoles) && (
          <form
            className="account-management-profile"
            aria-label="Editar datos de la cuenta"
            noValidate
            onSubmit={(event) => {
              void submit(event, 'save', (data, signal) =>
                canEditProfile
                  ? updateAccount(
                      account.accountId,
                      {
                        ...profileInput(data),
                        ...(canEditRoles && rolesChanged(data)
                          ? { roleCodes: selectedRoles(data) }
                          : {}),
                      },
                      signal,
                    )
                  : changeRoles(account.accountId, selectedRoles(data), signal),
              );
            }}
          >
            {canEditProfile && (
              <>
                <h3>Datos personales</h3>
                <FormField
                  label="Nombres"
                  required
                  error={saveErrors.givenNames}
                >
                  {(props) => (
                    <input
                      {...props}
                      name="givenNames"
                      defaultValue={account.givenNames}
                      disabled={busy}
                      onChange={() => clearFieldError('givenNames')}
                    />
                  )}
                </FormField>
                <FormField
                  label="Apellidos"
                  required
                  error={saveErrors.familyNames}
                >
                  {(props) => (
                    <input
                      {...props}
                      name="familyNames"
                      defaultValue={account.familyNames}
                      disabled={busy}
                      onChange={() => clearFieldError('familyNames')}
                    />
                  )}
                </FormField>
                <div className="account-management-phone">
                  <FormField
                    label="Teléfono de contacto"
                    error={saveErrors.contactPhone}
                  >
                    {(props) => (
                      <input
                        {...props}
                        name="contactPhone"
                        type="tel"
                        defaultValue={account.contactPhone ?? ''}
                        maxLength={50}
                        disabled={busy}
                        autoComplete="tel"
                        onChange={() => clearFieldError('contactPhone')}
                      />
                    )}
                  </FormField>
                </div>
              </>
            )}
            {canEditRoles && (
              <>
                <OperationalRoleFields
                  roles={account.roles}
                  disabled={busy}
                  allowUnassigned
                  error={saveErrors.roleCodes}
                  onChange={() => clearFieldError('roleCodes')}
                />
                <p>
                  Si cambias el rol, se cerrarán las sesiones de esta cuenta.
                  Selecciona «Sin rol operativo» para retirar su acceso
                  operativo.
                </p>
              </>
            )}
            {feedbackFor('save')}
            <div className="account-management-actions">
              <button type="submit" disabled={busy}>
                {busy && action === 'save' ? 'Guardando…' : 'Guardar cambios'}
              </button>
            </div>
          </form>
        )}
        {account.status !== 'disabled' &&
          permitted(
            operational ? 'accounts.disable_operational' : 'director.disable',
          ) && (
            <form
              aria-label="Desactivar cuenta"
              noValidate
              onSubmit={(event) => {
                void submit(event, 'disable', (data, signal) =>
                  disableAccount(
                    account.accountId,
                    normalizeDisableReason(String(data.get('reason') ?? '')),
                    signal,
                  ),
                );
              }}
            >
              <h3>Desactivar cuenta</h3>
              <FormField
                label="Motivo de desactivación"
                required
                error={disableErrors.reason}
              >
                {(props) => (
                  <input
                    {...props}
                    name="reason"
                    maxLength={240}
                    disabled={busy}
                    onChange={() => clearFieldError('reason')}
                  />
                )}
              </FormField>
              <label>
                <input
                  name="confirmed"
                  type="checkbox"
                  required
                  disabled={busy}
                  aria-invalid={!!disableErrors.confirmed}
                  aria-describedby={
                    disableErrors.confirmed
                      ? `${headingId}-disable-confirmation-error`
                      : undefined
                  }
                  onChange={() => clearFieldError('confirmed')}
                />
                <span>
                  Confirmo la desactivación de esta cuenta y la revocación de
                  sus accesos.
                  <RequiredMark />
                </span>
              </label>
              <FieldError
                id={`${headingId}-disable-confirmation-error`}
                message={disableErrors.confirmed}
              />
              {feedbackFor('disable')}
              <button type="submit" disabled={busy}>Desactivar cuenta</button>
            </form>
          )}
        {account.status !== 'active' &&
          permitted(
            operational ? 'accounts.reinvite_operational' : 'director.reinvite',
          ) && (
            <form
              aria-label="Volver a invitar"
              noValidate
              onSubmit={(event) => {
                void submit(event, 'reinvite', (data, signal) =>
                  reinviteAccount(
                    account.accountId,
                    operational ? selectedRoles(data) : [],
                    signal,
                  ),
                );
              }}
            >
              <h3>Nueva invitación</h3>
              {operational && (
                <OperationalRoleFields
                  roles={
                    account.roles.length ? account.roles : ['psychologist']
                  }
                  disabled={busy}
                  error={errorsFor('reinvite').roleCodes}
                  onChange={() => clearFieldError('roleCodes')}
                />
              )}
              <p>
                El nuevo enlace reemplaza las invitaciones anteriores. Los
                accesos revocados no se restablecen automáticamente.
              </p>
              {feedbackFor('reinvite')}
              <button type="submit" disabled={busy}>Crear nueva invitación</button>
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
              noValidate
              onSubmit={(event) => {
                void submit(event, 'reset', (_data, signal) =>
                  issuePasswordReset(account.accountId, signal),
                );
              }}
            >
              <h3>Recuperación de contraseña</h3>
              <label>
                <input
                  name="confirmed"
                  type="checkbox"
                  required
                  disabled={busy}
                  aria-invalid={!!resetErrors.confirmed}
                  aria-describedby={
                    resetErrors.confirmed
                      ? `${headingId}-reset-confirmation-error`
                      : undefined
                  }
                  onChange={() => clearFieldError('confirmed')}
                />
                <span>
                  Confirmo la emisión de un enlace privado de recuperación. Las
                  sesiones se cerrarán al restablecer la contraseña.
                  <RequiredMark />
                </span>
              </label>
              <FieldError
                id={`${headingId}-reset-confirmation-error`}
                message={resetErrors.confirmed}
              />
              {feedbackFor('reset')}
              <button type="submit" disabled={busy}>Emitir enlace de recuperación</button>
            </form>
          )}
      </div>
      <footer>
        <button type="button" onClick={onClose} disabled={busy}>
          Cerrar edición de cuenta
        </button>
      </footer>
    </dialog>
  );
}

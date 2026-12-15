import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  changePassword,
  getContact,
  listOwnSessions,
  revokeOwnSession,
  updateContact,
} from './account-lifecycle.api';
import type { OwnSession } from './accounts.types';
import { formatDateTime, getUserError } from '../../lib/presentation';
import { useActionFeedback } from '../../components/ActionFeedback';
import { FieldError } from '../../components/FieldError';
import { RequiredMark } from '../../components/RequiredMark';
import {
  getCurrentPasswordError,
  getNewPasswordError,
  getConfirmationError,
  getContactPhoneError,
  normalizeContactPhone,
  hasFieldErrors,
  IdentityValidationError,
  PASSWORD_REQUIREMENTS,
} from '../../lib/identity-validation';
import { useFieldErrors } from '../../lib/useFieldErrors';
import { useAutoRefresh } from '../../lib/useAutoRefresh';

export function OwnAccessPanel({
  onSessionEnded,
}: {
  onSessionEnded: () => void;
}) {
  const [opened, setOpened] = useState(false);
  return (
    <section className="own-access-panel">
      <h3>Mi acceso</h3>
      <button type="button" onClick={() => setOpened(!opened)}>
        {opened ? 'Ocultar mi acceso' : 'Gestionar mi acceso'}
      </button>
      {opened && <OwnAccessDetails onSessionEnded={onSessionEnded} />}
    </section>
  );
}
function OwnAccessDetails({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [sessions, setSessions] = useState<readonly OwnSession[]>([]);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const feedback = useActionFeedback();
  const [error, setError] = useState<string | null>(null);
  const { fieldErrors, setFieldErrors, clearFieldError } = useFieldErrors();
  const active = useRef<AbortController | null>(null);
  const refreshSessions = useCallback(async () => {
    const controller = new AbortController();
    active.current?.abort();
    active.current = controller;
    try {
      const items = await listOwnSessions(controller.signal);
      if (!controller.signal.aborted) setSessions(items);
    } catch {
      // Keep the last successfully loaded session list during a transient failure.
    }
  }, []);
  useAutoRefresh(refreshSessions, !busy);
  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    void Promise.all([
      listOwnSessions(controller.signal),
      getContact(controller.signal),
    ]).then(
      ([items, contact]) => {
        if (!controller.signal.aborted) {
          setSessions(items);
          setPhone(contact ?? '');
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
  async function run(
    work: (signal: AbortSignal) => Promise<void>,
    success: string,
  ) {
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await work(controller.signal);
      if (!controller.signal.aborted) {
        setMessage(success);
        feedback.success(success);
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
  async function password(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const currentPassword = String(data.get('currentPassword') ?? '');
    const newPassword = String(data.get('newPassword') ?? '');
    const errors = {
      currentPassword: getCurrentPasswordError(
        currentPassword,
        'currentPassword',
      ),
      newPassword: getNewPasswordError(newPassword),
      confirmation: getConfirmationError(
        newPassword,
        String(data.get('confirmation') ?? ''),
      ),
    };
    setError(null);
    setMessage(null);
    setFieldErrors(errors);
    if (hasFieldErrors(errors)) return;
    const confirmed = await feedback.confirm({
      title: 'Actualizar contraseña',
      message: 'Al cambiarla, se cerrarán todas tus sesiones y tendrás que volver a ingresar.',
      confirmLabel: 'Cambiar contraseña',
    });
    if (!confirmed) return;
    await run(async (signal) => {
      await changePassword(currentPassword, newPassword, signal);
      if (!signal.aborted) onSessionEnded();
    }, 'Contraseña actualizada. Ingresa nuevamente.');
    form.reset();
  }
  return (
    <div aria-label="Acceso de mi cuenta" aria-busy={busy}>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <form
        aria-label="Mi teléfono de contacto"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const contactPhone = getContactPhoneError(phone);
          setError(null);
          setMessage(null);
          setFieldErrors({ contactPhone });
          if (contactPhone) return;
          void (async () => {
            const confirmed = await feedback.confirm({
              title: 'Guardar teléfono de contacto',
              message: 'Se actualizará el teléfono asociado a tu cuenta.',
              confirmLabel: 'Guardar teléfono',
            });
            if (!confirmed) return;
            await run(
              (signal) => updateContact(normalizeContactPhone(phone), signal),
              'Teléfono de contacto actualizado.',
            );
          })();
        }}
      >
        <label>
          Mi teléfono de contacto
          <input
            type="tel"
            value={phone}
            maxLength={50}
            autoComplete="tel"
            aria-invalid={!!fieldErrors.contactPhone}
            aria-describedby={
              fieldErrors.contactPhone ? 'own-contact-phone-error' : undefined
            }
            onChange={(event) => {
              setPhone(event.target.value);
              clearFieldError('contactPhone');
            }}
            disabled={busy}
          />
        </label>
        <FieldError
          id="own-contact-phone-error"
          message={fieldErrors.contactPhone}
        />
        <button type="submit" disabled={busy}>Guardar contacto</button>
      </form>
      <form
        aria-label="Cambiar mi contraseña"
        noValidate
        onSubmit={(event) => {
          void password(event);
        }}
      >
        <label>
          <span>
            Contraseña actual
            <RequiredMark />
          </span>
          <input
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            required
            disabled={busy}
            aria-invalid={!!fieldErrors.currentPassword}
            aria-describedby={
              fieldErrors.currentPassword
                ? 'own-current-password-error'
                : undefined
            }
            onChange={() => clearFieldError('currentPassword')}
          />
        </label>
        <FieldError
          id="own-current-password-error"
          message={fieldErrors.currentPassword}
        />
        <label>
          <span>
            Nueva contraseña
            <RequiredMark />
          </span>
          <input
            name="newPassword"
            type="password"
            autoComplete="new-password"
            required
            disabled={busy}
            aria-invalid={!!fieldErrors.newPassword}
            aria-describedby={
              fieldErrors.newPassword
                ? 'own-new-password-error'
                : 'own-new-password-hint'
            }
            onChange={() => {
              clearFieldError('newPassword');
              clearFieldError('confirmation');
            }}
          />
        </label>
        {fieldErrors.newPassword ? (
          <FieldError
            id="own-new-password-error"
            message={fieldErrors.newPassword}
          />
        ) : (
          <p id="own-new-password-hint">{PASSWORD_REQUIREMENTS}</p>
        )}
        <label>
          <span>
            Repetir contraseña nueva
            <RequiredMark />
          </span>
          <input
            name="confirmation"
            type="password"
            autoComplete="new-password"
            required
            disabled={busy}
            aria-invalid={!!fieldErrors.confirmation}
            aria-describedby={
              fieldErrors.confirmation ? 'own-confirmation-error' : undefined
            }
            onChange={() => clearFieldError('confirmation')}
          />
        </label>
        <FieldError
          id="own-confirmation-error"
          message={fieldErrors.confirmation}
        />
        <p>Cambiar tu contraseña cierra todas tus sesiones.</p>
        <button type="submit" disabled={busy}>Cambiar mi contraseña</button>
      </form>
      <h4>Mis sesiones activas</h4>
      <ul>
        {sessions.map((session) => (
          <li key={session.id}>
            {session.current ? 'Sesión actual' : 'Otra sesión'} — Iniciada{' '}
            {formatDateTime(session.createdAt)}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                void (async () => {
                  const confirmed = await feedback.confirm({
                    title: 'Revocar sesión',
                    message: session.current
                      ? 'Se cerrará tu sesión actual y tendrás que ingresar nuevamente.'
                      : 'Esta sesión dejará de tener acceso al sistema.',
                    confirmLabel: 'Revocar sesión',
                    destructive: true,
                  });
                  if (!confirmed) return;
                  await run(async (signal) => {
                    await revokeOwnSession(session.id, signal);
                  if (signal.aborted) return;
                  if (session.current) onSessionEnded();
                  else setSessions(await listOwnSessions(signal));
                  }, 'Sesión revocada.');
                })();
              }}
            >
              Revocar sesión {session.current ? 'actual' : 'adicional'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

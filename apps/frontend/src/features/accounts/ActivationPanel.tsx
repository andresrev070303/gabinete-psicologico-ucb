import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { activateAccount } from './accounts.api';
import { getUserError } from '../../lib/presentation';
import { FieldError } from '../../components/FieldError';
import { RequiredMark } from '../../components/RequiredMark';
import {
  getNewPasswordError,
  getConfirmationError,
  hasFieldErrors,
  IdentityValidationError,
  PASSWORD_REQUIREMENTS,
} from '../../lib/identity-validation';
import { useFieldErrors } from '../../lib/useFieldErrors';

export function ActivationPanel({
  token,
  onComplete,
}: {
  token: string;
  onComplete: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [complete, setComplete] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const { fieldErrors, setFieldErrors, clearFieldError } = useFieldErrors();
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const errors = {
      password: getNewPasswordError(password),
      confirmation: getConfirmationError(password, confirmation),
    };
    setFieldErrors(errors);
    if (hasFieldErrors(errors)) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    try {
      await activateAccount(token, password, controller.signal);
      if (!controller.signal.aborted) setComplete(true);
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (failure instanceof IdentityValidationError)
          setFieldErrors(failure.fields);
        else setError(getUserError(failure));
      }
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        setPassword('');
        setConfirmation('');
      }
    }
  }
  return (
    <section
      className="authentication-panel"
      aria-labelledby="activation-title"
      aria-busy={busy}
    >
      <h1 id="activation-title">Establece tu contraseña</h1>
      {error && <p role="alert">{error}</p>}
      {complete ? (
        <>
          <p role="status">
            Tu contraseña quedó establecida. Ingresa para consultar tus accesos.
            Los candidatos a Director requieren una designación posterior.
          </p>
          <button type="button" onClick={onComplete}>
            Ir al inicio de sesión
          </button>
        </>
      ) : (
        <form
          aria-label="Activación de cuenta"
          noValidate
          onSubmit={(event) => {
            void submit(event);
          }}
        >
          <label htmlFor="activation-password">
            <span>
              Nueva contraseña
              <RequiredMark />
            </span>
          </label>
          <input
            id="activation-password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            disabled={busy}
            aria-invalid={!!fieldErrors.password}
            aria-describedby={
              fieldErrors.password
                ? 'activation-password-error'
                : 'activation-password-hint'
            }
            onChange={(event) => {
              setPassword(event.target.value);
              clearFieldError('password');
              clearFieldError('confirmation');
            }}
          />
          {fieldErrors.password ? (
            <FieldError
              id="activation-password-error"
              message={fieldErrors.password}
            />
          ) : (
            <p id="activation-password-hint">{PASSWORD_REQUIREMENTS}</p>
          )}
          <label htmlFor="activation-confirmation">
            <span>
              Repetir contraseña
              <RequiredMark />
            </span>
          </label>
          <input
            id="activation-confirmation"
            type="password"
            autoComplete="new-password"
            required
            value={confirmation}
            disabled={busy}
            aria-invalid={!!fieldErrors.confirmation}
            aria-describedby={
              fieldErrors.confirmation
                ? 'activation-confirmation-error'
                : undefined
            }
            onChange={(event) => {
              setConfirmation(event.target.value);
              clearFieldError('confirmation');
            }}
          />
          <FieldError
            id="activation-confirmation-error"
            message={fieldErrors.confirmation}
          />
          <button type="submit" disabled={busy}>
            {busy ? 'Guardando…' : 'Guardar contraseña'}
          </button>
        </form>
      )}
    </section>
  );
}

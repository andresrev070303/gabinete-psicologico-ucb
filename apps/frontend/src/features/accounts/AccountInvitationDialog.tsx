import { useEffect, useId, useRef } from 'react';
import type { FormEvent } from 'react';
import { FieldError } from '../../components/FieldError';
import { Icon } from '../../components/Icon';
import { RequiredMark } from '../../components/RequiredMark';
import type { FieldErrors, IdentityField } from '../../lib/identity-validation';
import { OperationalRoleFields } from './OperationalRoleFields';

const fields = [
  { name: 'givenNames', label: 'Nombres', type: 'text', required: true },
  { name: 'familyNames', label: 'Apellidos', type: 'text', required: true },
  { name: 'email', label: 'Correo electrónico', type: 'email', required: true },
  { name: 'identityDocNumber', label: 'CI', type: 'text', required: true },
  {
    name: 'identityDocComplement',
    label: 'Complemento',
    type: 'text',
    required: false,
  },
  {
    name: 'contactPhone',
    label: 'Teléfono de contacto',
    type: 'tel',
    required: false,
  },
] as const;

export function AccountInvitationDialog({
  operational,
  busy,
  error,
  fieldErrors,
  onFieldChange,
  onSubmit,
  onClose,
}: {
  operational: boolean;
  busy: boolean;
  error: string | null;
  fieldErrors: FieldErrors;
  onFieldChange: (field: IdentityField) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    element?.showModal();
    element?.querySelector<HTMLInputElement>('input')?.focus();
    return () => {
      if (element?.open) element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, []);

  function renderField({
    name,
    label,
    type,
    required,
  }: (typeof fields)[number]) {
    const errorId = `${id}-${name}-error`;
    return (
      <div className={`form-field account-invitation-${name}`} key={name}>
        <label>
          <span>
            {label}
            {required && <RequiredMark />}
          </span>
          <input
            name={name}
            type={type}
            inputMode={name === 'identityDocNumber' ? 'numeric' : undefined}
            placeholder={
              name === 'identityDocNumber'
                ? 'Ej. 1234567'
                : name === 'identityDocComplement'
                  ? 'Ej. 1A'
                  : undefined
            }
            autoComplete={name === 'contactPhone' ? 'tel' : 'off'}
            maxLength={name === 'contactPhone' ? 50 : undefined}
            required={required}
            disabled={busy}
            aria-invalid={!!fieldErrors[name]}
            aria-describedby={fieldErrors[name] ? errorId : undefined}
            onChange={() => onFieldChange(name)}
          />
        </label>
        <FieldError id={errorId} message={fieldErrors[name]} />
      </div>
    );
  }

  return (
    <dialog
      ref={dialog}
      className="account-invitation-dialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-description`}
      aria-busy={busy}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <h2 id={`${id}-title`}>Nuevo usuario</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Cerrar nuevo usuario"
          disabled={busy}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </header>
      <form
        noValidate
        aria-label={
          operational
            ? 'Invitar cuenta del equipo'
            : 'Invitar candidato a Director'
        }
        onSubmit={(event) => {
          void onSubmit(event);
        }}
      >
        <p id={`${id}-description`} className="account-invitation-description">
          {operational
            ? 'Invita a una persona al equipo para que active su cuenta y establezca su contraseña.'
            : 'Invita a un candidato a Director para que active su cuenta y establezca su contraseña.'}
        </p>
        {error && (
          <p className="account-invitation-error" role="alert">
            {error}
          </p>
        )}
        {fields.slice(0, 3).map(renderField)}
        <div className="account-invitation-document-fields">
          {fields.slice(3, 5).map(renderField)}
        </div>
        {renderField(fields[5])}
        {operational && (
          <OperationalRoleFields
            disabled={busy}
            error={fieldErrors.roleCodes}
            onChange={() => onFieldChange('roleCodes')}
          />
        )}
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" disabled={busy}>
            {busy ? 'Creando invitación…' : 'Crear invitación'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

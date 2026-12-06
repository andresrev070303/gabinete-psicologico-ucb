import { operationalRoles } from './operational-roles';
import { getRoleLabel } from '../../lib/presentation';
import { useId } from 'react';
import { FieldError } from '../../components/FieldError';
import { RequiredMark } from '../../components/RequiredMark';
export function OperationalRoleFields({
  roles = ['psychologist'],
  disabled = false,
  allowUnassigned = false,
  error,
  onChange,
}: {
  roles?: readonly string[];
  disabled?: boolean;
  allowUnassigned?: boolean;
  error?: string;
  onChange?: () => void;
}) {
  const errorId = useId();
  const selectedRole = roles.length === 1 ? roles[0] : undefined;
  return (
    <fieldset
      disabled={disabled}
      aria-invalid={!!error}
      aria-describedby={error ? errorId : undefined}
      onChange={onChange}
    >
      <legend>
        Rol operativo
        <RequiredMark />
      </legend>
      {operationalRoles.map((role) => (
        <label key={role}>
          <input
            type="radio"
            name="roleCodes"
            value={role}
            defaultChecked={selectedRole === role}
            required
          />
          {getRoleLabel(role)}
        </label>
      ))}
      {allowUnassigned && (
        <label>
          <input
            type="radio"
            name="roleCodes"
            value=""
            defaultChecked={roles.length === 0}
            required
          />
          Sin rol operativo
        </label>
      )}
      {roles.length > 1 && (
        <p>Selecciona el único rol que conservará esta cuenta.</p>
      )}
      <FieldError id={errorId} message={error} />
    </fieldset>
  );
}

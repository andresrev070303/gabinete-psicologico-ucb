import { operationalRoles } from './operational-roles';
import { getRoleLabel } from '../../lib/presentation';
export function OperationalRoleFields({
  roles = ['psychologist'],
  disabled = false,
  allowUnassigned = false,
}: {
  roles?: readonly string[];
  disabled?: boolean;
  allowUnassigned?: boolean;
}) {
  const selectedRole = roles.length === 1 ? roles[0] : undefined;
  return (
    <fieldset disabled={disabled}>
      <legend>Rol operativo</legend>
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
    </fieldset>
  );
}

import type { FormEvent } from 'react';
import { updatePlacement } from './practicum.api';
import { placementStatusLabels } from './practicum.presentation';
import { usePracticumMutation } from './usePracticumResource';
import type { Placement, PlacementStatus } from './practicum.types';
import { FormField } from '../../components/FormField';
import { useActionFeedback } from '../../components/ActionFeedback';
import { useFieldErrors } from '../../lib/useFieldErrors';
import {
  FormValidationError,
  getTextError,
  hasErrors,
  normalizeText,
} from '../../lib/form-validation';
import { practiceTextRules } from './practicum.validation';

export function PlacementForms({
  placement,
  onSaved,
  onCancel,
}: {
  placement: Placement;
  onSaved: () => Promise<void>;
  onCancel: () => void;
}) {
  const action = usePracticumMutation();
  const feedback = useActionFeedback();
  const { fieldErrors, setFieldErrors, clearFieldError } =
    useFieldErrors<string>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.busy) return;
    const data = new FormData(event.currentTarget);
    const reason = String(data.get('reason') ?? '');
    const status = String(data.get('status') ?? '');
    const errors = {
      reason: getTextError(reason, practiceTextRules.reason),
      status: ['active', 'completed'].includes(status)
        ? undefined
        : 'Selecciona un estado válido.',
    };
    setFieldErrors(errors);
    if (hasErrors(errors)) return;
    const confirmed = await feedback.confirm({
      title: 'Cambiar estado de la práctica',
      message: `La práctica de ${placement.studentName} pasará a “${placementStatusLabels[status as PlacementStatus]}”. ${status === 'completed' ? 'Se conservarán las horas registradas y no se podrán iniciar actividades nuevas.' : ''}`,
      confirmLabel: 'Guardar estado',
    });
    if (!confirmed) return;
    await action.run(
      (signal) =>
        updatePlacement(
          placement.id,
          {
            status: status as PlacementStatus,
            version: placement.version,
            reason: normalizeText(reason, true),
          },
          signal,
        ),
      async () => {
        await onSaved();
        feedback.success('Estado de la práctica actualizado correctamente.');
        onCancel();
      },
      (failure) => {
        if (!(failure instanceof FormValidationError)) return false;
        setFieldErrors(failure.fields);
        return true;
      },
    );
  }
  return (
    <section
      className="practice-form-panel surface-panel"
      aria-label="Cambiar estado de la práctica"
    >
      <h2>Estado de la práctica · {placement.studentName}</h2>
      {action.error && <p role="alert">{action.error}</p>}
      <form
        noValidate
        className="practice-form"
        aria-label="Estado de la práctica"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <FormField label="Estado" required error={fieldErrors.status}>
          {(props) => (
            <select
              {...props}
              name="status"
              defaultValue={placement.status}
              disabled={action.busy}
              required
              onChange={() => clearFieldError('status')}
            >
              {Object.entries(placementStatusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </FormField>
        <FormField label="Motivo" required error={fieldErrors.reason}>
          {(props) => (
            <textarea
              {...props}
              name="reason"
              minLength={5}
              maxLength={500}
              required
              disabled={action.busy}
              onChange={() => clearFieldError('reason')}
            />
          )}
        </FormField>
        <div className="practice-actions">
          <button type="submit" disabled={action.busy}>
            Guardar estado
          </button>
          <button type="button" disabled={action.busy} onClick={onCancel}>
            Cancelar
          </button>
        </div>
      </form>
    </section>
  );
}

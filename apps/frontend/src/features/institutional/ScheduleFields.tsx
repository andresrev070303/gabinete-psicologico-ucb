import type { ScheduleInput } from './institutional.schedule';
import { FormField } from '../../components/FormField';
import { ClockInput } from '../../components/ClockInput';
import { RequiredMark } from '../../components/RequiredMark';

type ScheduleFieldsProps = Readonly<{
  label: 'Inicio' | 'Fin';
  value: ScheduleInput;
  required?: boolean;
  disabled: boolean;
  minDate?: string;
  onChange: (value: ScheduleInput) => void;
  dateError?: string;
  timeError?: string;
}>;

export function ScheduleFields({
  label,
  value,
  required = false,
  disabled,
  minDate,
  onChange,
  dateError,
  timeError,
}: ScheduleFieldsProps) {
  const suffix = label.toLocaleLowerCase('es');
  const needsSchedule = required || !!value.date || !!value.time;
  return (
    <fieldset className="institutional-schedule" disabled={disabled}>
      <legend>
        {label}
        {required && <RequiredMark />}
        {!required ? ' (opcional)' : ''}
      </legend>
      <div className="institutional-schedule-row">
        <FormField label="Fecha" required={needsSchedule} error={dateError}>
          {(props) => (
            <input
              {...props}
              type="date"
              aria-label={`Fecha de ${suffix}`}
              value={value.date}
              min={minDate || undefined}
              required={needsSchedule}
              onChange={(event) =>
                onChange({ ...value, date: event.target.value })
              }
            />
          )}
        </FormField>
        <FormField label="Hora" required={needsSchedule} error={timeError}>
          {(props) => (
            <ClockInput
              {...props}
              aria-label={`Hora de ${suffix}`}
              value={value.time}
              required={needsSchedule}
              onChange={(time) => onChange({ ...value, time })}
            />
          )}
        </FormField>
      </div>
    </fieldset>
  );
}

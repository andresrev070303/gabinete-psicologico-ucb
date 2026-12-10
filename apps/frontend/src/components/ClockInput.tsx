import type { InputHTMLAttributes } from 'react';
import { clockPattern, formatClockInput } from '../lib/clock-input';

type ClockInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'onChange'
> & {
  value: string;
  onChange: (value: string) => void;
};

/** Shared 24-hour entry for institutional schedules and room reservations. */
export function ClockInput({
  value,
  onChange,
  onFocus,
  ...props
}: ClockInputProps) {
  return (
    <input
      {...props}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder="HH:mm"
      pattern={clockPattern}
      minLength={5}
      maxLength={5}
      title="Usa el formato de 24 horas, de 00:00 a 23:59; por ejemplo, 09:00 o 15:00"
      value={value}
      onFocus={(event) => {
        event.currentTarget.select();
        onFocus?.(event);
      }}
      onChange={(event) =>
        onChange(formatClockInput(event.target.value, value))
      }
    />
  );
}

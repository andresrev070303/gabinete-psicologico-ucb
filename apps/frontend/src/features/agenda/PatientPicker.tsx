import { useCallback, useEffect, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { FormField } from '../../components/FormField';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { useAsyncResource } from '../../lib/useAsyncResource';
import { getCases } from './agenda.api';
import type { CaseOption } from './agenda.types';

const patientLabel = (option: CaseOption) =>
  option.patientName ? `${option.patientName} · ${option.code}` : option.code;

export function PatientPicker({
  value,
  disabled,
  error,
  onChange,
}: {
  value: CaseOption | null;
  disabled: boolean;
  error?: string;
  onChange: (value: CaseOption | null) => void;
}) {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search), 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  const loader = useCallback(
    (signal: AbortSignal) => getCases(query, signal),
    [query],
  );
  const resource = useAsyncResource(loader, !disabled);
  const busy = resource.busy || search !== query;
  const options = busy || resource.error ? [] : (resource.data ?? []);
  function select(option: CaseOption) {
    onChange(option);
    setSearch('');
    setQuery('');
    setOpen(false);
    setActive(-1);
  }
  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setActive((previous) =>
        event.key === 'ArrowDown'
          ? Math.min(previous + 1, options.length - 1)
          : Math.max(previous - 1, 0),
      );
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      if (options[active]) select(options[active]);
    }
  }
  return (
    <div
      className="agenda-patient-picker"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
          setActive(-1);
        }
      }}
    >
      <FormField label="Paciente" required error={error}>
        {(props) => (
          <>
            <div className="agenda-patient-control">
              <input
                {...props}
                role="combobox"
                autoComplete="off"
                maxLength={80}
                disabled={disabled}
                value={value ? patientLabel(value) : search}
                placeholder="Busca y selecciona un paciente"
                aria-autocomplete="list"
                aria-expanded={open && !disabled}
                aria-controls={`${props.id}-options`}
                aria-activedescendant={
                  open && options[active]
                    ? `${props.id}-option-${active}`
                    : undefined
                }
                onFocus={(event) => {
                  event.currentTarget.select();
                  setOpen(true);
                }}
                onKeyDown={navigate}
                onChange={(event) => {
                  setSearch(event.target.value);
                  onChange(null);
                  setOpen(true);
                  setActive(-1);
                }}
              />
              <button
                type="button"
                disabled={disabled}
                aria-label="Mostrar pacientes"
                aria-expanded={open && !disabled}
                aria-controls={`${props.id}-options`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setOpen((previous) => !previous)}
              >
                <span aria-hidden="true">▾</span>
              </button>
            </div>
            {open && !disabled && (
              <div className="agenda-patient-options">
                {busy && <LoadingIndicator label="Buscando pacientes" />}
                {resource.error && !busy && (
                  <p role="alert">
                    {resource.error}{' '}
                    <button
                      type="button"
                      onClick={() => void resource.refresh()}
                    >
                      Reintentar
                    </button>
                  </p>
                )}
                <div
                  id={`${props.id}-options`}
                  role="listbox"
                  aria-label="Pacientes disponibles"
                >
                  {options.map((option, index) => (
                    <button
                      key={option.id}
                      id={`${props.id}-option-${index}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={value?.id === option.id}
                      data-active={active === index}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => select(option)}
                    >
                      <span>{option.patientName ?? 'Paciente registrado'}</span>
                      <small>{option.code}</small>
                    </button>
                  ))}
                </div>
                {!busy && !resource.error && !options.length && (
                  <p role="status">
                    No hay pacientes disponibles con esta búsqueda. Revisa el
                    registro y la asignación con Dirección.
                  </p>
                )}
                {options.length === 50 && (
                  <p>Escribe más del nombre para acotar los resultados.</p>
                )}
              </div>
            )}
          </>
        )}
      </FormField>
    </div>
  );
}

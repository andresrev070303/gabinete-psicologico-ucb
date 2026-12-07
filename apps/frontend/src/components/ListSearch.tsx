import { useCallback, useEffect, useRef, useState } from 'react';

/** Apply a partial search after typing pauses, or immediately on submit/clear. */
export function ListSearch({
  label,
  placeholder,
  onSearch,
  disabled = false,
  initialQuery = '',
}: {
  label: string;
  placeholder: string;
  onSearch: (query: string) => void;
  disabled?: boolean;
  initialQuery?: string;
}) {
  const [value, setValue] = useState(initialQuery);
  const applied = useRef(initialQuery);
  const apply = useCallback(
    (input: string) => {
      const query = input.normalize('NFC').trim().replace(/\s+/gu, ' ');
      if (disabled || query === applied.current) return;
      applied.current = query;
      onSearch(query);
    },
    [disabled, onSearch],
  );
  useEffect(() => {
    const timeout = window.setTimeout(() => apply(value), 300);
    return () => window.clearTimeout(timeout);
  }, [value, apply]);
  return (
    <form
      className="list-search"
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        apply(value);
      }}
    >
      <label>
        Buscar
        <input
          name="search"
          type="search"
          placeholder={placeholder}
          maxLength={120}
          value={value}
          disabled={disabled}
          onChange={(event) => {
            setValue(event.target.value);
            if (!event.target.value) apply('');
          }}
        />
      </label>
      <button type="submit" disabled={disabled}>
        Buscar
      </button>
      {value && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setValue('');
            apply('');
          }}
        >
          Limpiar
        </button>
      )}
    </form>
  );
}

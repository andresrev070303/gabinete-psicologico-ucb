export function LoadingIndicator({
  label = 'Cargando',
}: {
  label?: string;
}) {
  return (
    <div className="loading-indicator" role="status" aria-label={label}>
      <span className="loading-indicator-spinner" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

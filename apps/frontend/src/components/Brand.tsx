export function Brand({ light = false }: { light?: boolean }) {
  return (
    <div className={`brand${light ? ' brand--light' : ''}`}>
      <span className="brand-symbol" aria-hidden="true">+</span>
      <span>
        <strong>Gabinete UCB</strong>
        <small>Servicios Psicológicos · Cochabamba</small>
      </span>
    </div>
  );
}
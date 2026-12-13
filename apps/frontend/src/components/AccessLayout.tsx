import type { ReactNode } from 'react';
import { Brand } from './Brand';

export function AccessLayout({ children }: { children: ReactNode }) {
  return (
    <main className="access-layout">
      <section className="access-content" aria-label="Acceso al sistema">
        <div className="access-card">
          <div className="access-brand"><Brand /></div>
          {children}
        </div>
        <p className="access-footer">Gabinete de Servicios Psicológicos · Universidad Católica Boliviana “San Pablo”</p>
      </section>
    </main>
  );
}

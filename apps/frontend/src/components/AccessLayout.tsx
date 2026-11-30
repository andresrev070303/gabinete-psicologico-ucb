import type { ReactNode } from 'react';
import { Brand } from './Brand';

export function AccessLayout({ children }: { children: ReactNode }) {
  return (
    <main className="access-layout">
      <section className="access-content" aria-label="Acceso al sistema">
        <div className="access-card">
          <header className="access-brand">
            <Brand />
          </header>
          {children}
        </div>
      </section>
    </main>
  );
}

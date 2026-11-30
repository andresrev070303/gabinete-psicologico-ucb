import { useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { getRoleSummary } from '../../lib/presentation';
import type { AuthenticatedWorkspaceProps } from '../auth/AuthenticationPanel';
import { WorkspaceContent } from './WorkspaceContent';
import { WorkspaceSidebar } from './WorkspaceSidebar';
import { getNavigation } from './navigation';
import type { WorkspaceSection } from './navigation';
import { useGreeting } from './useGreeting';
import { NotificationBell } from '../notifications/NotificationBell';
import type { RecordKey } from '../institutional/institutional.types';
import {
  PracticumTimerBar,
  PracticumTimerProvider,
} from '../practicum/PracticumTimer';

export function Workspace({
  identity,
  busy,
  error,
  onSignOut,
  onSessionEnded,
}: AuthenticatedWorkspaceProps) {
  const [selected, setSelected] = useState<WorkspaceSection>('home');
  const greeting = useGreeting();
  const [menuOpen, setMenuOpen] = useState(false);
  const [institutionalTarget, setInstitutionalTarget] =
    useState<RecordKey | null>(null);
  const [institutionalRequest, setInstitutionalRequest] = useState(0);
  const mobileNavigation = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const contentHeading = useRef<HTMLHeadingElement>(null);
  const restoreMenuFocus = useRef(true);
  const items = getNavigation(identity);
  const current = items.find((item) => item.id === selected) ?? items[0]!;
  const roleSummary = getRoleSummary(identity.roles);
  const initials = (
    (identity.givenNames[0] ?? '') + (identity.familyNames[0] ?? '')
  ).toLocaleUpperCase('es-BO');

  function closeMenu(restoreFocus = true) {
    restoreMenuFocus.current = restoreFocus;
    if (mobileNavigation.current?.open) mobileNavigation.current.close();
    setMenuOpen(false);
  }
  function navigate(id: WorkspaceSection) {
    if (id === 'institutional') setInstitutionalTarget(null);
    setSelected(id);
    closeMenu(false);
    requestAnimationFrame(() => contentHeading.current?.focus());
  }
  function openMenu() {
    restoreMenuFocus.current = true;
    mobileNavigation.current?.showModal();
    setMenuOpen(true);
  }
  function handleMenuClosed() {
    setMenuOpen(false);
    if (restoreMenuFocus.current) menuButton.current?.focus();
  }

  const sidebarProps = {
    items,
    selected: current.id,
    busy,
    displayName: `${identity.givenNames} ${identity.familyNames}`,
    roleSummary,
    initials,
    onNavigate: navigate,
    onClose: () => closeMenu(),
    onSignOut,
  };

  return (
    <PracticumTimerProvider identity={identity}>
      <div className="workspace-shell">
        <a className="skip-link" href="#workspace-content">
          Saltar al contenido
        </a>
        <aside className="workspace-sidebar" aria-label="Espacio de trabajo">
          <WorkspaceSidebar {...sidebarProps} />
        </aside>
        <dialog
          ref={mobileNavigation}
          className="mobile-navigation"
          id="mobile-navigation"
          aria-label="Menú de navegación"
          onClose={handleMenuClosed}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeMenu();
          }}
        >
          <div className="mobile-navigation-content">
            <WorkspaceSidebar {...sidebarProps} mobile />
          </div>
        </dialog>
        <div className="workspace-main">
          <div className="workspace-topbar">
            <header className="workspace-header">
              <div className="header-location">
                <button
                  ref={menuButton}
                  type="button"
                  className="icon-button mobile-menu-button"
                  aria-label="Abrir menú"
                  aria-expanded={menuOpen}
                  aria-controls="mobile-navigation"
                  onClick={openMenu}
                >
                  <Icon name="menu" />
                </button>
                <div className="header-context">
                  <span>Gabinete de Servicios Psicológicos</span>
                  <small>UCB · Cochabamba</small>
                </div>
              </div>
              <div className="workspace-header-actions">
                {identity.permissions.includes('notifications.read_own') &&
                  identity.roles.some((role) =>
                    [
                      'director',
                      'psychologist',
                      'assistant',
                      'degree_student',
                    ].includes(role),
                  ) && (
                    <NotificationBell
                      key={identity.accountId}
                      onOpen={(key) => {
                        setInstitutionalTarget(key);
                        setInstitutionalRequest((value) => value + 1);
                        setSelected('institutional');
                        closeMenu(false);
                        requestAnimationFrame(() =>
                          contentHeading.current?.focus(),
                        );
                      }}
                    />
                  )}
                <button
                  className="header-account-button"
                  type="button"
                  onClick={() => navigate('profile')}
                  aria-label="Abrir mi cuenta"
                >
                  <Icon name="person" />
                  <span>Mi cuenta</span>
                </button>
              </div>
            </header>
          </div>
          <PracticumTimerBar />
          <main
            id="workspace-content"
            className="workspace-content"
            tabIndex={-1}
          >
            <div className="page-heading">
              <div>
                <h1 ref={contentHeading} tabIndex={-1}>
                  {current.id === 'home'
                    ? `${greeting}, ${identity.givenNames}.`
                    : current.label}
                </h1>
                {current.id !== 'home' && <p>{current.description}</p>}
              </div>
            </div>
            {error && (
              <p className="feedback" role="alert">
                {error}
              </p>
            )}
            <WorkspaceContent
              identity={identity}
              current={current}
              items={items}
              initials={initials}
              onNavigate={navigate}
              onSessionEnded={onSessionEnded}
              institutionalTarget={institutionalTarget}
              institutionalRequest={institutionalRequest}
            />
            <footer className="workspace-footer">
              Gabinete de Servicios Psicológicos{' '}
              <span>Universidad Católica Boliviana · Cochabamba</span>
            </footer>
          </main>
        </div>
      </div>
    </PracticumTimerProvider>
  );
}

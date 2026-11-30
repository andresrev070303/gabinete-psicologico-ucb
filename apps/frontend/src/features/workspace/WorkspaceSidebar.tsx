import { WorkspaceNavigation } from './WorkspaceNavigation';
import { Brand } from '../../components/Brand';
import { Icon } from '../../components/Icon';
import type { NavigationItem, WorkspaceSection } from './navigation';

type WorkspaceSidebarProps = Readonly<{
  items: readonly NavigationItem[];
  selected: WorkspaceSection;
  busy: boolean;
  displayName: string;
  roleSummary: string;
  initials: string;
  mobile?: boolean;
  onNavigate: (section: WorkspaceSection) => void;
  onClose: () => void;
  onSignOut: () => Promise<void>;
}>;

export function WorkspaceSidebar({
  items,
  selected,
  busy,
  displayName,
  roleSummary,
  initials,
  mobile = false,
  onNavigate,
  onClose,
  onSignOut,
}: WorkspaceSidebarProps) {
  return (
    <>
      <div className="sidebar-brand">
        <Brand light />
        {mobile && (
          <button
            type="button"
            className="icon-button"
            aria-label="Cerrar menú"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        )}
      </div>
      <button
        type="button"
        className={`sidebar-profile${selected === 'profile' ? ' is-active' : ''}`}
        aria-label={`Mi cuenta de ${displayName}`}
        aria-current={selected === 'profile' ? 'page' : undefined}
        onClick={() => onNavigate('profile')}
      >
        <span className="sidebar-avatar" aria-hidden="true">
          {initials}
        </span>
        <span className="sidebar-profile-copy">
          <strong>{displayName}</strong>
          <small>{roleSummary}</small>
          <span>Mi cuenta</span>
        </span>
        <Icon name="arrow" />
      </button>
      <div className="sidebar-menu">
        <p className="sidebar-caption">Mi espacio</p>
        <WorkspaceNavigation
          items={items}
          selected={selected}
          mobile={mobile}
          onNavigate={onNavigate}
        />
      </div>
      <div className="sidebar-footer">
        <button
          type="button"
          className="navigation-item"
          disabled={busy}
          onClick={() => {
            void onSignOut();
          }}
        >
          <Icon name="logout" />
          <span>Cerrar sesión</span>
        </button>
        <p>UCB · Cochabamba</p>
      </div>
    </>
  );
}

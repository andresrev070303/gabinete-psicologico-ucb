import { Icon } from '../../components/Icon';
import type { NavigationItem, WorkspaceSection } from './navigation';

type WorkspaceNavigationProps = Readonly<{
  items: readonly NavigationItem[];
  selected: WorkspaceSection;
  mobile?: boolean;
  onNavigate: (section: WorkspaceSection) => void;
}>;

export function WorkspaceNavigation({
  items,
  selected,
  mobile = false,
  onNavigate,
}: WorkspaceNavigationProps) {
  return (
    <nav
      className="workspace-navigation"
      aria-label={mobile ? 'Navegación móvil' : 'Navegación principal'}
    >
      {items
        .filter((item) => item.id !== 'profile')
        .map((item) => (
          <button
            key={item.id}
            type="button"
            className={`navigation-item${selected === item.id ? ' is-active' : ''}`}
            aria-current={selected === item.id ? 'page' : undefined}
            onClick={() => onNavigate(item.id)}
          >
            <Icon name={item.icon} />
            <span>{item.label}</span>
            {!item.available && (
              <span className="navigation-dot" aria-label="Próximamente" />
            )}
          </button>
        ))}
    </nav>
  );
}

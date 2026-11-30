import { Icon } from '../../components/Icon';
import type { NavigationItem, WorkspaceSection } from './navigation';

type HomePanelProps = Readonly<{
  items: readonly NavigationItem[];
  onNavigate: (section: WorkspaceSection) => void;
}>;

export function HomePanel({ items, onNavigate }: HomePanelProps) {
  const shortcuts = items
    .filter(
      (item) =>
        item.available &&
        !['home', 'profile', 'system', 'audit'].includes(item.id),
    )
    .slice(0, 4);
  const profile = items.find((item) => item.id === 'profile');
  const cards = shortcuts.length ? shortcuts : profile ? [profile] : [];
  return (
    <section className="home-panel" aria-labelledby="shortcuts-heading">
      <div className="section-heading">
        <h2 id="shortcuts-heading">Accesos rápidos</h2>
      </div>
      <div className="shortcut-grid">
        {cards.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`shortcut-card shortcut-card--${item.id}`}
            onClick={() => onNavigate(item.id)}
          >
            <span className="shortcut-icon">
              <Icon name={item.icon} />
            </span>
            <span className="shortcut-copy">
              <span className="shortcut-title">{item.label}</span>
              <span className="shortcut-description">{item.description}</span>
            </span>
            <Icon name="arrow" className="shortcut-arrow" />
          </button>
        ))}
      </div>
    </section>
  );
}

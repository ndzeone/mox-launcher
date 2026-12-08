import React from 'react';
import { Download, Home, Layers, Settings } from 'lucide-react';
import type { NavSection, NdzeUser } from '../types';

interface SidebarProps {
  active: NavSection;
  onSelect: (section: NavSection) => void;
  user: NdzeUser | null;
  activeDownloadsCount: number;
  onProfileClick: () => void;
}

const NAV_ITEMS: { id: NavSection; label: string; icon: React.ReactNode }[] = [
  { id: 'home', label: 'Главная', icon: <Home size={16} /> },
  { id: 'instances', label: 'Сборки', icon: <Layers size={16} /> },
  { id: 'downloads', label: 'Загрузки', icon: <Download size={16} /> },
  { id: 'settings', label: 'Настройки', icon: <Settings size={16} /> },
];

export const Sidebar: React.FC<SidebarProps> = ({
  active,
  onSelect,
  user,
  activeDownloadsCount,
  onProfileClick,
}) => {
  const initial = (user?.displayName || user?.username || 'N').slice(0, 1).toUpperCase();

  return (
    <aside className="sidebar" aria-label="Основная навигация">
      <div>
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <span className="lit" />
            <span />
            <span className="lit" />
            <span />
            <span className="lit" />
            <span className="lit" />
            <span className="lit" />
            <span className="lit" />
            <span />
          </div>
          <span className="brand-title">Мох</span>
        </div>

        <nav className="nav-list">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${active === item.id ? 'active' : ''}`}
              onClick={() => onSelect(item.id)}
              aria-current={active === item.id ? 'page' : undefined}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.id === 'downloads' && activeDownloadsCount > 0 && (
                <span className="nav-badge">{activeDownloadsCount}</span>
              )}
            </button>
          ))}
        </nav>
      </div>

      <button
        type="button"
        className="sidebar-profile"
        onClick={onProfileClick}
        title={user ? 'Настройки NDZE ID' : 'Войти в NDZE ID'}
      >
        <div className="avatar-circle">
          {user?.avatarUrl ? (
            <img src={user.avatarUrl} alt={user.displayName} />
          ) : (
            <span>{initial}</span>
          )}
        </div>
        <div className="profile-meta">
          <div className="profile-name">
            {user ? user.displayName : 'Войти в NDZE ID'}
          </div>
          <div className="profile-sub">
            {user ? `@${user.username}` : 'Синхронизация и профиль'}
          </div>
        </div>
      </button>
    </aside>
  );
};

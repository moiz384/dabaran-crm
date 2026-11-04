import type { ComponentType, ReactNode } from 'react';
import Image from 'next/image';
import { PanelLeftClose, PanelLeftOpen, PlugZap, Settings2, UserRoundPlus } from 'lucide-react';
import { canAssignPendingPM, type Member } from '@dabaran/shared';
import { roleLabel } from '@/lib/selectors';
import { Avatar } from '@/components/ui';
import { MAIN_NAV, type Page } from '@/components/app/navigation';
import styles from '@/styles/CRM.module.css';

interface SidebarProps {
  actor: Member;
  page: Page;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onNavigate: (page: Page) => void;
}

/** Left navigation: brand, workspace links, role-based admin links and the signed-in user. */
export function Sidebar({ actor, page, collapsed, onToggleCollapsed, onNavigate }: SidebarProps) {
  const link = (id: Page, label: string, Icon: ComponentType<{ size?: number }>) => (
    <NavLink
      key={id}
      label={label}
      icon={<Icon size={19} />}
      active={page === id}
      collapsed={collapsed}
      onClick={() => onNavigate(id)}
    />
  );

  return (
    <aside className={`${styles.sidebar} ${collapsed ? styles.sidebarCollapsed : ''}`}>
      <div className={styles.brandRow}>
        <button
          className={styles.brandButton}
          onClick={() => onNavigate('overview')}
          title="Dabaran Home"
          aria-label="Dabaran home"
        >
          {/* Logo always shows; the "dabaran" wordmark only when the sidebar is open. */}
          <Image
            src="/dabaran-logo-icon.png"
            alt=""
            width={250}
            height={121}
            priority
            className={styles.logo}
          />
          {!collapsed && <strong>dabaran</strong>}
        </button>
        <button
          className={styles.collapseBtn}
          onClick={onToggleCollapsed}
          aria-label="Toggle sidebar"
        >
          {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
        </button>
      </div>

      {!collapsed && <span className={styles.navCategory}>WORKSPACE</span>}
      <nav className={styles.navList} aria-label="Main navigation">
        {MAIN_NAV.map(item => (
          <NavLink
            key={item.id}
            label={item.label}
            icon={<item.icon size={19} strokeWidth={1.7} />}
            active={page === item.id}
            collapsed={collapsed}
            onClick={() => onNavigate(item.id)}
          />
        ))}
      </nav>

      {!collapsed && <span className={styles.navCategoryAdmin}>ADMINISTRATION</span>}
      <nav className={styles.navList} aria-label="Administration">
        {canAssignPendingPM(actor.role) && link('assignments', 'PM Assignments', UserRoundPlus)}
        {actor.role === 'admin' && link('integrations', 'Integrations', PlugZap)}
        {link('settings', 'Settings', Settings2)}
      </nav>

      <div className={styles.sideAccount}>
        <Avatar name={actor.name} />
        {!collapsed && (
          <div>
            <strong>{actor.name}</strong>
            <span>{roleLabel(actor)}</span>
          </div>
        )}
      </div>
    </aside>
  );
}

function NavLink({
  label,
  icon,
  active,
  collapsed,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  active: boolean;
  collapsed: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className={`${styles.navLink} ${active ? styles.navActive : ''}`}
      onClick={onClick}
      title={label}
    >
      {icon}
      {!collapsed && <span>{label}</span>}
    </button>
  );
}

import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
import styles from '@/styles/CRM.module.css';

/** Top bar: global search box on the left, bell + account menu (passed as children) on the right. */
export function Header({
  searchQuery,
  onSearchChange,
  children,
}: {
  searchQuery: string;
  onSearchChange: (query: string) => void;
  children: ReactNode;
}) {
  return (
    <header className={styles.header}>
      <div className={styles.searchWrap}>
        <Search size={16} />
        <input
          aria-label="Search workspace"
          placeholder="Search projects, tasks, clients, or teammates"
          value={searchQuery}
          onChange={e => onSearchChange(e.target.value)}
        />
        <kbd>⌘ K</kbd>
      </div>
      <div className={styles.headerRight}>{children}</div>
    </header>
  );
}

export function HeaderDivider() {
  return <div className={styles.headerDivider} />;
}

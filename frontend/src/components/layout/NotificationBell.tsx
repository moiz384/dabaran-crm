import { Bell } from 'lucide-react';
import type { Notice } from '@dabaran/shared';
import styles from '@/styles/CRM.module.css';

/** Header bell icon with a red unread dot and a dropdown of the latest four notifications. */
export function NotificationBell({
  open,
  notices,
  onToggle,
  onViewAll,
  onOpenNotice,
}: {
  open: boolean;
  notices: Notice[];
  onToggle: () => void;
  onViewAll: () => void;
  onOpenNotice: (notice: Notice) => void;
}) {
  const hasUnread = notices.some(n => !n.readAt);

  return (
    <div className={styles.relative}>
      <button
        className={`${styles.iconButton} ${open ? styles.buttonSelected : ''}`}
        onClick={onToggle}
        aria-label="Notifications"
        aria-expanded={open}
      >
        <Bell size={20} />
        {hasUnread && <span className={styles.redDot} />}
      </button>

      {open && (
        <div className={styles.popover}>
          <div className={styles.popoverTitle}>
            <strong>Notifications</strong>
            <button onClick={onViewAll}>View all</button>
          </div>
          {notices.slice(0, 4).map(n => (
            <button
              key={n.id}
              className={`${styles.noticeRow} ${!n.readAt ? styles.noticeUnread : ''}`}
              onClick={() => onOpenNotice(n)}
            >
              <span className={styles.noticeMarker} />
              <span>
                <strong>{n.title}</strong>
                <small>{n.message}</small>
              </span>
            </button>
          ))}
          {!notices.length && <p className={styles.popoverEmpty}>You're all caught up.</p>}
        </div>
      )}
    </div>
  );
}

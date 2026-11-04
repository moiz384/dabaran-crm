import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Notice } from '@dabaran/shared';
import { formatDate } from '@/lib/format';
import { Card, EmptyState, PageHeading } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

type Tab = 'all' | 'unread';

/** Full notification feed with All / Unread tabs and "Mark all as read" (Figma S06 / P08 / R09). */
export function NotificationsPage({
  notices,
  onMarkAllRead,
  onOpen,
}: {
  notices: Notice[];
  onMarkAllRead: () => void;
  onOpen: (notice: Notice) => void;
}) {
  const [tab, setTab] = useState<Tab>('all');
  const visible = notices.filter(n => tab === 'all' || !n.readAt);

  return (
    <>
      <PageHeading
        title="Notifications"
        sub="Assignments, project updates and messages that need your attention."
      />
      <Card>
        <div className={styles.notificationTabs}>
          <div className={styles.tabs}>
            <button className={tab === 'all' ? styles.tabActive : ''} onClick={() => setTab('all')}>
              All notifications
            </button>
            <button
              className={tab === 'unread' ? styles.tabActive : ''}
              onClick={() => setTab('unread')}
            >
              Unread
            </button>
          </div>
          <button className={styles.textButton} onClick={onMarkAllRead}>
            Mark all as read
          </button>
        </div>

        {visible.length ? (
          visible.map(n => (
            <button
              className={`${styles.noticePageRow} ${!n.readAt ? styles.noticeUnread : ''}`}
              key={n.id}
              onClick={() => onOpen(n)}
            >
              <span className={styles.noticeMarker} />
              <div>
                <strong>{n.title}</strong>
                <p>{n.message}</p>
              </div>
              <small>{formatDate(n.createdAt)}</small>
              <ChevronRight size={17} />
            </button>
          ))
        ) : (
          <EmptyState title="All caught up" subtitle="No notifications in this view." />
        )}
      </Card>
    </>
  );
}

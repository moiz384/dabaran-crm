import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { AUDIT_ACTION_LABEL, AUDIT_ACTIONS, type AuditEntry } from '@dabaran/shared';
import { Card, EmptyState, PageHeading } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

const RANGES = [
  { value: 'all', label: 'Date range: All time', days: Infinity },
  { value: '1', label: 'Last 24 hours', days: 1 },
  { value: '7', label: 'Last 7 days', days: 7 },
  { value: '30', label: 'Last 30 days', days: 30 },
];

/** "29 Oct · 10:45" in the viewer's time zone. */
const formatWhen = (iso: string) => {
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `${day} · ${time}`;
};

/** Admin-only record of sensitive changes (Figma A11). Entries are written by the database. */
export function AuditLogPage({ loadAudit }: { loadAudit: () => Promise<AuditEntry[] | null> }) {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [query, setQuery] = useState('');
  const [action, setAction] = useState('all');
  const [actor, setActor] = useState('all');
  const [range, setRange] = useState('all');

  useEffect(() => {
    void loadAudit().then(setEntries);
    // Load once when the page opens.
  }, []);

  const actors = useMemo(
    () => [...new Set((entries ?? []).map(e => e.actorName))].sort(),
    [entries],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const days = RANGES.find(r => r.value === range)?.days ?? Infinity;
    const since = Date.now() - days * 24 * 60 * 60 * 1000;
    return (entries ?? []).filter(
      e =>
        (action === 'all' || e.action === action) &&
        (actor === 'all' || e.actorName === actor) &&
        new Date(e.at).getTime() >= since &&
        (!q ||
          [AUDIT_ACTION_LABEL[e.action], e.actorName, e.target, e.detail].some(v =>
            v.toLowerCase().includes(q),
          )),
    );
  }, [entries, query, action, actor, range]);

  return (
    <>
      <PageHeading
        title="Audit log"
        sub="Changes to staff roles, PM assignments, payment intake, and project activity."
      />

      <div className={styles.filters}>
        <div className={styles.fieldSearch}>
          <Search size={16} />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search activity"
          />
        </div>
        <select
          aria-label="Filter by event type"
          value={action}
          onChange={e => setAction(e.target.value)}
        >
          <option value="all">Event type: All</option>
          {AUDIT_ACTIONS.map(a => (
            <option key={a} value={a}>
              {AUDIT_ACTION_LABEL[a]}
            </option>
          ))}
        </select>
        <select aria-label="Filter by actor" value={actor} onChange={e => setActor(e.target.value)}>
          <option value="all">Actor: All</option>
          {actors.map(a => (
            <option key={a}>{a}</option>
          ))}
        </select>
        <select aria-label="Date range" value={range} onChange={e => setRange(e.target.value)}>
          {RANGES.map(r => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </div>

      <Card className={styles.tableCard}>
        <div className={styles.tableTop}>
          <h2>Recent activity</h2>
          <small>Recorded automatically by the database. Entries can&apos;t be edited.</small>
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>EVENT</th>
                <th>ACTOR</th>
                <th>TARGET</th>
                <th>TIMESTAMP</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(e => (
                <tr key={e.id}>
                  <td>
                    <strong>{AUDIT_ACTION_LABEL[e.action]}</strong>
                    {e.detail && <small>{e.detail}</small>}
                  </td>
                  <td>{e.actorName}</td>
                  <td>{e.target}</td>
                  <td>{formatWhen(e.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {entries && !rows.length && (
          <EmptyState
            title={entries.length ? 'No matching activity' : 'No activity yet'}
            subtitle={
              entries.length
                ? 'Try a different search or filter.'
                : 'Role changes, PM assignments, new projects and payments will appear here.'
            }
          />
        )}
        {!entries && <p className={styles.tableNote}>Loading activity…</p>}
      </Card>
    </>
  );
}

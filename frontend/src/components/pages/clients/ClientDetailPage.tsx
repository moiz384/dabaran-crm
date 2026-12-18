import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { type Client, type ClientUpdate, type CRMState } from '@dabaran/shared';
import { EditClientModal } from '@/components/forms/EditRecordModals';
import { formatCurrency } from '@/lib/format';
import { findMember, lastEdited, projectStatusLabel } from '@/lib/selectors';
import { BackLink, Button, Card, DetailList, PageHeading, Pill } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

type Tab = 'overview' | 'communications';

/** One client: overview + linked projects, and a communications tab (Figma W22 / W23). */
export function ClientDetailPage({
  state,
  client,
  onBack,
  onProject,
  onInbox,
  onEdit,
}: {
  state: CRMState;
  client: Client;
  onEdit: (changes: ClientUpdate) => Promise<unknown>;
  onBack: () => void;
  onProject: (id: string) => void;
  onInbox: () => void;
}) {
  const [tab, setTab] = useState<Tab>('overview');
  const [editing, setEditing] = useState(false);
  const projects = state.projects.filter(p => p.clientId === client.id);
  const departments = [...new Set(projects.map(p => p.category))].join(', ');
  const totalBudget = projects.reduce((sum, p) => sum + (p.budgetUsd || 0), 0);

  return (
    <>
      <BackLink label="Clients" onClick={onBack} />
      <PageHeading
        title={client.legalName}
        sub={`Brand: ${client.brandName} · Company-wide client record`}
        action={
          <Button secondary onClick={() => setEditing(true)}>
            <Pencil size={15} /> Edit client
          </Button>
        }
      />
      {editing && (
        <EditClientModal client={client} onClose={() => setEditing(false)} onSave={onEdit} />
      )}

      <div className={styles.tabs}>
        <button
          className={tab === 'overview' ? styles.tabActive : ''}
          onClick={() => setTab('overview')}
        >
          Overview
        </button>
        <button
          className={tab === 'communications' ? styles.tabActive : ''}
          onClick={() => setTab('communications')}
        >
          Communications
        </button>
      </div>

      {tab === 'overview' ? (
        <div className={styles.dashboardColumns}>
          <Card>
            <h2>Client overview</h2>
            <DetailList
              items={[
                ['Legal name', client.legalName],
                ['Brand name', client.brandName],
                ['Projects', `${projects.length} linked`],
                ['Last edited', lastEdited(state, client)],
                ['Department coverage', departments || '—'],
                ['Recorded budget', formatCurrency(totalBudget)],
              ]}
            />
            <p className={styles.preWrap}>{client.summary}</p>
          </Card>
          <Card>
            <h2>Linked projects</h2>
            {projects.map(p => (
              <button key={p.id} className={styles.taskRowCompact} onClick={() => onProject(p.id)}>
                <div>
                  <strong>{p.name}</strong>
                  <small>{findMember(state, p.pmId)?.name || 'Unassigned'}</small>
                </div>
                <Pill kind={projectStatusLabel(p)}>{projectStatusLabel(p)}</Pill>
              </button>
            ))}
          </Card>
        </div>
      ) : (
        <Card>
          <h2>Client communications</h2>
          <p className={styles.muted}>
            Email history appears here after the Google Workspace mailboxes are connected and client
            threads are matched.
          </p>
          <Button onClick={onInbox}>Open shared inbox</Button>
        </Card>
      )}
    </>
  );
}

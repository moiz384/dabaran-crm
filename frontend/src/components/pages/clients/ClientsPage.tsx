import { ChevronRight, Plus } from 'lucide-react';
import type { CRMState } from '@dabaran/shared';
import { initials } from '@/lib/format';
import { Button, PageHeading } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/** Client directory grid (Figma W21). No separate contacts module by design. */
export function ClientsPage({
  state,
  onClient,
  onNew,
}: {
  state: CRMState;
  onClient: (id: string) => void;
  onNew: () => void;
}) {
  return (
    <>
      <PageHeading
        title="Clients"
        sub="Company names, brands and project ownership — no separate contacts module."
        action={
          <Button onClick={onNew}>
            <Plus size={16} /> New client
          </Button>
        }
      />
      <div className={styles.clientGrid}>
        {state.clients.map(c => {
          const projectCount = state.projects.filter(p => p.clientId === c.id).length;
          return (
            <button className={styles.clientCard} key={c.id} onClick={() => onClient(c.id)}>
              <div className={styles.clientCardIcon}>{initials(c.brandName || c.legalName)}</div>
              <div>
                <h3>{c.legalName}</h3>
                <small>{c.brandName}</small>
                <p>{c.summary || 'Client overview'}</p>
                <span>
                  {projectCount} linked projects <ChevronRight size={14} />
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </>
  );
}

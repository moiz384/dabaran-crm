import { ROLE_LABEL, type CRMState, type Member } from '@dabaran/shared';
import { roleLabel } from '@/lib/selectors';
import { Avatar, Card, DetailList, PageHeading } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/** Profile and role summary. Admins also see the staff list. */
export function SettingsPage({ state, actor }: { state: CRMState; actor: Member }) {
  return (
    <>
      <PageHeading title="Workspace settings" sub="Your role and workspace status." />
      <div className={styles.dashboardColumns}>
        <Card>
          <h2>My profile</h2>
          <DetailList
            items={[
              ['Name', actor.name],
              ['Role', roleLabel(actor)],
              ['Department', actor.department || '—'],
              ['Access', 'All company projects and budgets'],
            ]}
          />
        </Card>

        <Card>
          <h2>Roles and capabilities</h2>
          <p className={styles.muted}>
            All four roles can create projects and tasks. Production-created projects require a
            Senior PM to assign the Project Manager. Admin manages staff and integrations.
          </p>
          {actor.role === 'admin' && (
            <div className={styles.staffList}>
              {state.members.map(m => (
                <div key={m.id}>
                  <Avatar name={m.name} size="sm" />
                  <strong>{m.name}</strong>
                  <span>{ROLE_LABEL[m.role]}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

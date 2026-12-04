import { Check, X } from 'lucide-react';
import { ROLE_CAPABILITIES, ROLE_LABEL, ROLES } from '@dabaran/shared';
import { BackLink, Card, PageHeading } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/**
 * What each role can do (Figma A04). Rows come from ROLE_CAPABILITIES, which uses the same rule
 * functions the app and API enforce. Open to every role, so anyone can see why a button is missing.
 */
export function RolesPage({ onBack }: { onBack?: () => void }) {
  return (
    <>
      {onBack && <BackLink label="People & Roles" onClick={onBack} />}
      <PageHeading
        title="Role capabilities"
        sub="All four roles see every project and its budget. Only selected actions depend on role."
      />

      <div className={styles.calloutCard}>
        <h2>One shared project view for the whole company</h2>
        <p>All team members can view projects and budgets without a separate approval step.</p>
      </div>

      <Card className={styles.tableCard}>
        <div className={styles.tableTop}>
          <h2>What each role can do</h2>
        </div>
        <div className={styles.tableScroll}>
          <table className={`${styles.table} ${styles.capabilityTable}`}>
            <thead>
              <tr>
                <th>CAPABILITY</th>
                {ROLES.map(r => (
                  <th key={r}>{ROLE_LABEL[r].toUpperCase()}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROLE_CAPABILITIES.map(c => (
                <tr key={c.label}>
                  <td>{c.label}</td>
                  {ROLES.map(r =>
                    c.allowed(r) ? (
                      <td key={r}>
                        <span className={styles.capYes} aria-label="Allowed">
                          <Check size={14} />
                        </span>
                      </td>
                    ) : (
                      <td key={r}>
                        <span className={styles.capNo} aria-label="Not allowed">
                          <X size={14} />
                        </span>
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className={styles.calloutCard}>
        <p>
          Roles come from each person&apos;s CRM group in Google Workspace. Email replies follow the
          connected Google mailbox&apos;s own sending permissions, whatever the CRM role.
        </p>
      </div>
    </>
  );
}

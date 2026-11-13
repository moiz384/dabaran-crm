import { ChevronDown } from 'lucide-react';
import { ROLE_LABEL, type Member } from '@dabaran/shared';
import { roleLabel } from '@/lib/selectors';
import { DEMO_MODE } from '@/lib/config';
import { Avatar } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/**
 * Header profile button and dropdown.
 * Demo mode: lets you switch persona (Admin / Senior PM / PM / Production).
 * Live mode: signs out of Supabase.
 */
export function AccountMenu({
  open,
  actor,
  members,
  onToggle,
  onSwitchPersona,
}: {
  open: boolean;
  actor: Member;
  members: Member[];
  onToggle: () => void;
  onSwitchPersona: (memberId: string) => void;
}) {
  async function signOut() {
    const api = await import('@/lib/supabase/client');
    await api.createClient().auth.signOut();
    location.href = '/login';
  }

  return (
    <div className={styles.relative}>
      <button className={styles.accountButton} onClick={onToggle}>
        <Avatar name={actor.name} src={actor.avatarUrl} />
        <span>{actor.name.split(' ')[0]}</span>
        <ChevronDown size={14} />
      </button>

      {open && (
        <div className={styles.accountMenu}>
          <div className={styles.accountMenuTop}>
            <strong>{actor.name}</strong>
            <small>{roleLabel(actor)}</small>
          </div>

          {DEMO_MODE ? (
            <>
              <label className={styles.smallLabel} htmlFor="demo-actor">
                Switch demo persona
              </label>
              <select
                id="demo-actor"
                value={actor.id}
                onChange={e => onSwitchPersona(e.target.value)}
              >
                {members.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.name} · {ROLE_LABEL[m.role]}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <button onClick={signOut}>Sign out</button>
          )}
        </div>
      )}
    </div>
  );
}

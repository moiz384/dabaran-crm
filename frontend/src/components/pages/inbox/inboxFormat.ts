import { addressLabel, type CRMState, type ThreadSummary } from '@dabaran/shared';
import { findClient, findProject, projectTitle } from '@/lib/selectors';

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const yesterdayOf = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
const time = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** Conversation list: "10:42", "Yesterday", "Tue", or "29 Oct". */
export function listTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (sameDay(d, now)) return time(d);
  if (sameDay(d, yesterdayOf(now))) return 'Yesterday';
  if (now.getTime() - d.getTime() < 6 * 864e5) {
    return d.toLocaleDateString('en-GB', { weekday: 'short' });
  }
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** Message header: "Today, 10:42", "Yesterday, 09:19" or "29 Oct 2026, 10:42". */
export function fullTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (sameDay(d, now)) return `Today, ${time(d)}`;
  if (sameDay(d, yesterdayOf(now))) return `Yesterday, ${time(d)}`;
  const day = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return `${day}, ${time(d)}`;
}

/** "248 KB" */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** "Paramount Limo · PPC Campaign", the client alone, or "No project". */
export function threadLabel(
  state: CRMState,
  thread: Pick<ThreadSummary, 'projectId' | 'clientId'>,
) {
  const project = thread.projectId ? findProject(state, thread.projectId) : undefined;
  if (project) return projectTitle(state, project);
  const client = thread.clientId ? findClient(state, thread.clientId) : undefined;
  return client ? client.brandName || client.legalName : 'No project';
}

/**
 * The other party, like Gmail: when we sent the latest message, who it went to.
 * `ours` = the company's mailbox addresses, lower case.
 */
export function whoLabel(
  t: Pick<ThreadSummary, 'from' | 'participants'>,
  ours: ReadonlySet<string>,
): string {
  if (!ours.has(t.from.email.toLowerCase())) return addressLabel(t.from);
  const others = t.participants.filter(p => !ours.has(p.email.toLowerCase()));
  return others.length
    ? `To ${others.slice(0, 2).map(addressLabel).join(', ')}`
    : addressLabel(t.from);
}

import { ChevronRight, X } from 'lucide-react';
import type { CRMState } from '@dabaran/shared';
import { projectTitle } from '@/lib/selectors';
import styles from '@/styles/CRM.module.css';

const MAX_RESULTS = 10;

interface SearchResult {
  id: string;
  type: 'Project' | 'Task' | 'Client' | 'Teammate';
  title: string;
  open: () => void;
}

/** Results dropdown under the header search box. Matches projects, tasks, clients and teammates. */
export function GlobalSearch({
  state,
  query,
  onProject,
  onTask,
  onClient,
  onPM,
  onClose,
}: {
  state: CRMState;
  query: string;
  onProject: (id: string) => void;
  onTask: (id: string) => void;
  onClient: (id: string) => void;
  onPM: (id: string) => void;
  onClose: () => void;
}) {
  const q = query.toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(q);

  const results: SearchResult[] = [
    ...state.projects
      .filter(p => matches(projectTitle(state, p)))
      .map(p => ({
        id: p.id,
        type: 'Project' as const,
        title: projectTitle(state, p),
        open: () => onProject(p.id),
      })),
    ...state.tasks
      .filter(t => matches(t.title))
      .map(t => ({ id: t.id, type: 'Task' as const, title: t.title, open: () => onTask(t.id) })),
    ...state.clients
      .filter(c => matches(`${c.legalName} ${c.brandName}`))
      .map(c => ({
        id: c.id,
        type: 'Client' as const,
        title: c.legalName,
        open: () => onClient(c.id),
      })),
    ...state.members
      .filter(m => matches(m.name))
      .map(m => ({ id: m.id, type: 'Teammate' as const, title: m.name, open: () => onPM(m.id) })),
  ].slice(0, MAX_RESULTS);

  return (
    <div className={styles.searchResults}>
      <div>
        <strong>Search results</strong>
        <button onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      {results.length ? (
        results.map(r => (
          <button key={`${r.type}-${r.id}`} onClick={r.open}>
            <span>{r.type}</span>
            <strong>{r.title}</strong>
            <ChevronRight size={14} />
          </button>
        ))
      ) : (
        <p>No matching projects, tasks or clients.</p>
      )}
    </div>
  );
}

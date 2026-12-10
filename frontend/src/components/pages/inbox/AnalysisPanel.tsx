import { useEffect, useState } from 'react';
import { AlertTriangle, Link2, ListPlus, RefreshCw, Sparkles } from 'lucide-react';
import {
  EMAIL_KIND_LABEL,
  type AnalysisResponse,
  type Client,
  type CRMState,
  type Member,
  type Project,
  type ProjectInput,
  type Task,
  type TaskInput,
  type ThreadSummary,
} from '@dabaran/shared';
import { findClient, findProject, projectTitle } from '@/lib/selectors';
import { Button, Pill } from '@/components/ui';
import { ProjectFromEmailModal } from './ProjectFromEmailModal';
import styles from '@/styles/CRM.module.css';

export interface AnalysisActions {
  load: (threadId: string) => Promise<AnalysisResponse | null>;
  analyse: (threadId: string, refresh?: boolean) => Promise<AnalysisResponse | null>;
}

export interface CrmActions {
  actor: Member;
  createClient: (
    legalName: string,
    brandName: string,
    summary: string,
  ) => Promise<Client | undefined>;
  createProject: (input: ProjectInput) => Promise<Project | undefined>;
  createTask: (input: TaskInput) => Promise<Task | undefined>;
}

const CONFIDENCE_PILL = { high: 'Active', medium: 'Planning', low: 'Overdue' } as const;
const READER_NAME: Record<string, string> = {
  rules: 'the CRM’s built-in rules (no AI), so check the details',
  'claude-opus-5-5': 'Claude Opus 5.5',
};

const money = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

/**
 * "Analyse email" (Claude reads the conversation) and what it suggests: the client, contact,
 * project, budget, dates and tasks. Suggestions only; every change needs a click.
 */
export function AnalysisPanel({
  state,
  thread,
  analysis: actions,
  crm,
  onLink,
}: {
  state: CRMState;
  thread: ThreadSummary;
  analysis: AnalysisActions;
  crm: CrmActions;
  onLink: (projectId: string) => Promise<void>;
}) {
  const [result, setResult] = useState<AnalysisResponse | null>(null);
  const [running, setRunning] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    setResult(null);
    let live = true;
    void actions.load(thread.id).then(r => live && setResult(r));
    return () => {
      live = false;
    };
  }, [thread.id]);

  const run = async (refresh: boolean) => {
    setRunning(true);
    const r = await actions.analyse(thread.id, refresh);
    setRunning(false);
    if (r) setResult(r);
  };

  const a = result?.analysis;
  if (!a) {
    return (
      <div className={styles.analysisBar}>
        <Sparkles size={16} />
        <span>
          {running
            ? 'Reading the conversation…'
            : 'Pull the client, contact, project, budget, dates and requested work out of this conversation.'}
        </span>
        <Button secondary disabled={running} onClick={() => void run(false)}>
          {running ? 'Analysing…' : 'Analyse email'}
        </Button>
      </div>
    );
  }

  const client = a.client.matchedClientId ? findClient(state, a.client.matchedClientId) : undefined;
  const project = a.project.matchedProjectId
    ? findProject(state, a.project.matchedProjectId)
    : undefined;
  const linkedHere = Boolean(project && thread.projectId === project.id);

  return (
    <section className={styles.analysis} aria-label="AI suggestions">
      <header className={styles.analysisHead}>
        <span className={styles.analysisTitle}>
          <Sparkles size={15} /> Suggestions · {EMAIL_KIND_LABEL[a.kind]}
        </span>
        <Pill kind={CONFIDENCE_PILL[a.confidence]}>{a.confidence} confidence</Pill>
        <button
          type="button"
          className={styles.textLink}
          disabled={running}
          onClick={() => void run(true)}
          title="Analyse again"
        >
          <RefreshCw size={13} /> {running ? 'Analysing…' : 'Re-analyse'}
        </button>
      </header>
      <p className={styles.analysisSummary}>{a.summary}</p>
      {result?.outdated && (
        <p className={styles.warnBox}>
          <AlertTriangle size={15} />
          <span>New messages arrived since this analysis. Re-analyse to include them.</span>
        </p>
      )}
      {a.caveats && (
        <p className={styles.warnBox}>
          <AlertTriangle size={15} />
          <span>{a.caveats}</span>
        </p>
      )}

      <dl className={styles.analysisFacts}>
        <dt>Client</dt>
        <dd>
          {client
            ? `${client.brandName || client.legalName} (existing)`
            : a.client.legalName || a.client.brandName
              ? `New: ${[...new Set([a.client.legalName, a.client.brandName].filter(Boolean))].join(' / ')}`
              : '—'}
          {a.client.website && <small> · {a.client.website}</small>}
        </dd>
        <dt>Contact</dt>
        <dd>
          {[a.contact.name, a.contact.role].filter(Boolean).join(', ') || '—'}
          {(a.contact.email || a.contact.phone) && (
            <small> · {[a.contact.email, a.contact.phone].filter(Boolean).join(' · ')}</small>
          )}
        </dd>
        <dt>Project</dt>
        <dd>
          {project
            ? `${projectTitle(state, project)} (existing)`
            : a.project.suggestedName
              ? `New: ${a.project.suggestedName}${a.project.category ? ` · ${a.project.category}` : ''}`
              : '—'}
        </dd>
        {(a.project.budgetUsd !== null || a.project.budgetNote) && (
          <>
            <dt>Budget</dt>
            <dd>
              {a.project.budgetUsd !== null ? money(a.project.budgetUsd) : a.project.budgetNote}
            </dd>
          </>
        )}
        {(a.project.plannedStart || a.project.dueDate) && (
          <>
            <dt>Dates</dt>
            <dd>
              {[
                a.project.plannedStart && `Start ${a.project.plannedStart}`,
                a.project.dueDate && `Due ${a.project.dueDate}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </dd>
          </>
        )}
      </dl>

      <div className={styles.analysisActions}>
        {project && !linkedHere && (
          <Button secondary onClick={() => void onLink(project.id)}>
            <Link2 size={15} /> Link to {projectTitle(state, project)}
          </Button>
        )}
        {!project && (
          <Button secondary onClick={() => setCreating(true)}>
            <ListPlus size={15} /> Create project…
          </Button>
        )}
      </div>

      {a.tasks.length > 0 && (
        <SuggestedTasks
          state={state}
          crm={crm}
          tasks={a.tasks}
          defaultProjectId={thread.projectId ?? project?.id ?? ''}
          requestedBy={a.contact.name ?? a.contact.email ?? ''}
        />
      )}

      <p className={styles.analysisFoot}>
        Read by {READER_NAME[a.model] ?? a.model} · nothing changes until you click.
      </p>

      {creating && (
        <ProjectFromEmailModal
          state={state}
          analysis={a}
          onCreateClient={crm.createClient}
          onCreateProject={crm.createProject}
          onLink={onLink}
          onClose={() => setCreating(false)}
        />
      )}
    </section>
  );
}

/** The tasks Claude found, to create on a project with one click (after picking who does them). */
function SuggestedTasks({
  state,
  crm,
  tasks,
  defaultProjectId,
  requestedBy,
}: {
  state: CRMState;
  crm: CrmActions;
  tasks: NonNullable<AnalysisResponse['analysis']>['tasks'];
  defaultProjectId: string;
  requestedBy: string;
}) {
  const [picked, setPicked] = useState<Set<number>>(() => new Set(tasks.map((_, i) => i)));
  const [projectId, setProjectId] = useState(defaultProjectId);
  const [assigneeId, setAssigneeId] = useState(crm.actor.id);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(0);

  useEffect(() => setProjectId(p => p || defaultProjectId), [defaultProjectId]);

  const create = async () => {
    setSaving(true);
    let made = 0;
    for (const [i, t] of tasks.entries()) {
      if (!picked.has(i)) continue;
      const task = await crm.createTask({
        title: t.title,
        projectId,
        assigneeId,
        requestedBy,
        purpose: 'From a client email',
        description: t.description,
        priority: t.priority,
        dueDate: t.dueDate,
      });
      if (!task) break;
      made++;
    }
    setSaving(false);
    setDone(made);
    if (made) setPicked(new Set());
  };

  return (
    <div className={styles.analysisTasks}>
      <h3>Requested work</h3>
      <ul>
        {tasks.map((t, i) => (
          <li key={i}>
            <label>
              <input
                type="checkbox"
                checked={picked.has(i)}
                onChange={() =>
                  setPicked(prev => {
                    const next = new Set(prev);
                    if (next.has(i)) next.delete(i);
                    else next.add(i);
                    return next;
                  })
                }
              />
              <span>
                <strong>{t.title}</strong>
                <small>
                  {[t.description, t.dueDate && `due ${t.dueDate}`, `${t.priority} priority`]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className={styles.formRow}>
        <label className={styles.fieldLabel}>
          <span>Project</span>
          <select value={projectId} onChange={e => setProjectId(e.target.value)}>
            <option value="">Choose a project…</option>
            {state.projects.map(p => (
              <option key={p.id} value={p.id}>
                {projectTitle(state, p)}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.fieldLabel}>
          <span>Assign to</span>
          <select value={assigneeId} onChange={e => setAssigneeId(e.target.value)}>
            {state.members.map(m => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={styles.analysisActions}>
        <Button
          secondary
          disabled={!projectId || !picked.size || saving}
          onClick={() => void create()}
        >
          <ListPlus size={15} />{' '}
          {saving ? 'Creating…' : `Create ${picked.size} task${picked.size === 1 ? '' : 's'}`}
        </Button>
        {done > 0 && (
          <small className={styles.muted}>
            {done} task{done === 1 ? '' : 's'} created.
          </small>
        )}
      </div>
    </div>
  );
}

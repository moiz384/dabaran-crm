import { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import {
  formatStatus,
  typedTaskDepartment,
  type LinkBuildingType,
  type Priority,
  type TaskType,
} from '@dabaran/shared';
import { PRIORITY_OPTIONS } from '@/lib/options';
import { findMember, projectTitle } from '@/lib/selectors';
import type { CRMController } from '@/lib/useCRM';
import { Button, Modal } from '@/components/ui';
import styles from '@/styles/CRM.module.css';
import { DuplicateWarning } from './DuplicateWarning';
import { TaskTypeFields, taskTypeName } from './TaskTypeFields';

/** Snippets inserted by the description toolbar. */
const MARKDOWN_SNIPPETS = [
  { label: <strong>B</strong>, snippet: '**Bold text**' },
  { label: <em>I</em>, snippet: '*Italic text*' },
  { label: '• List', snippet: '- List item' },
  { label: 'Link', snippet: '[Link text](https://)' },
];

/**
 * "Create task" modal (Figma W13–W15).
 * Records who requested the task and why. No checklist by design.
 * Similar tasks in the same project trigger a duplicate warning first.
 */
export function TaskForm({ store, onClose }: { store: CRMController; onClose: () => void }) {
  const { state, createTaskAction } = store;

  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState(state.projects[0]?.id || '');
  const [assigneeId, setAssigneeId] = useState(
    state.members.find(m => m.role === 'production')?.id || '',
  );
  const [requestedBy, setRequestedBy] = useState('');
  const [purpose, setPurpose] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [plannedStart, setPlannedStart] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [taskType, setTaskType] = useState<TaskType | null>(null);
  const [taskSubtype, setTaskSubtype] = useState<LinkBuildingType | null>(null);
  const [showDuplicates, setShowDuplicates] = useState(false);
  const typed = typedTaskDepartment(state.projects.find(p => p.id === projectId)?.category);

  function pickType(type: TaskType | null, subtype: LinkBuildingType | null) {
    // A name the type filled in follows the type; one typed by hand stays.
    const before = taskTypeName(taskType, taskSubtype);
    if (!title.trim() || title === before) setTitle(taskTypeName(type, subtype));
    setTaskType(type);
    setTaskSubtype(subtype);
  }
  const [saving, setSaving] = useState(false);

  const similarTasks = () => store.duplicates.tasks(title, projectId);

  async function save(skipDuplicateCheck = false) {
    if (!skipDuplicateCheck && similarTasks().length) {
      setShowDuplicates(true);
      return;
    }
    setSaving(true);
    const task = await createTaskAction({
      title,
      projectId,
      assigneeId,
      requestedBy,
      purpose,
      description,
      priority,
      plannedStart: plannedStart || null,
      dueDate: dueDate || null,
      taskType: typed ? taskType : null,
      taskSubtype: typed && taskType === 'link_building' ? taskSubtype : null,
    });
    setSaving(false);
    if (task) onClose();
  }

  function insertSnippet(snippet: string) {
    setDescription(current => `${current}${current ? '\n' : ''}${snippet}`);
  }

  return (
    <Modal title="Create task" onClose={onClose} wide>
      <form
        className={styles.formLayout}
        onSubmit={e => {
          e.preventDefault();
          void save();
        }}
      >
        {/* ── Main column: assignment details ── */}
        <div className={styles.formMain}>
          <h3>Assignment details</h3>
          <label className={styles.fieldLabel}>
            Task name *
            <input
              required
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="e.g. Create website design concept for client pitch"
            />
          </label>

          <div className={styles.formRow}>
            <label className={styles.fieldLabel}>
              Project *
              <select value={projectId} required onChange={e => setProjectId(e.target.value)}>
                {state.projects.map(p => (
                  <option value={p.id} key={p.id}>
                    {projectTitle(state, p)}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.fieldLabel}>
              Assignee *
              <select required value={assigneeId} onChange={e => setAssigneeId(e.target.value)}>
                {state.members.map(m => (
                  <option value={m.id} key={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {typed && <TaskTypeFields type={taskType} subtype={taskSubtype} onChange={pickType} />}

          <div className={styles.formRow}>
            <label className={styles.fieldLabel}>
              Requested by
              <input
                value={requestedBy}
                onChange={e => setRequestedBy(e.target.value)}
                placeholder="e.g. Director · Hasan"
              />
            </label>
            <label className={styles.fieldLabel}>
              Purpose (optional)
              <input
                value={purpose}
                onChange={e => setPurpose(e.target.value)}
                placeholder="e.g. Concept for sales pitch"
              />
            </label>
          </div>

          <div className={styles.formRow}>
            <label className={styles.fieldLabel}>
              Planned start (optional)
              <input
                type="date"
                value={plannedStart}
                onChange={e => setPlannedStart(e.target.value)}
              />
            </label>
            <label className={styles.fieldLabel}>
              Due date
              <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} />
            </label>
          </div>

          <label className={styles.fieldLabel}>
            Description <small>Basic Markdown formatting</small>
            <div className={styles.editor}>
              <div className={styles.editorToolbar}>
                {MARKDOWN_SNIPPETS.map(({ label, snippet }) => (
                  <button key={snippet} type="button" onClick={() => insertSnippet(snippet)}>
                    {label}
                  </button>
                ))}
              </div>
              <textarea
                rows={6}
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="Write the brief, background, links, and expected outcome…"
              />
            </div>
          </label>
        </div>

        {/* ── Side column: context + priority ── */}
        <aside className={styles.formAside}>
          <h3>Task context</h3>
          <h4>Requested by</h4>
          <p className={styles.muted}>
            Record who asked for the task, even if they aren't the assignee or creator.
          </p>
          <h4>Created by</h4>
          <p className={styles.muted}>Automatically recorded from the signed-in member.</p>
          <h4>Priority</h4>
          <select value={priority} onChange={e => setPriority(e.target.value as Priority)}>
            {PRIORITY_OPTIONS.map(o => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <div className={styles.integrationNote}>
            <AlertCircle size={20} />
            <strong>Duplicate check</strong>
            <p>
              Similar tasks in this project will be shown before saving. No checklist is required.
            </p>
          </div>
        </aside>

        <div className={styles.formActions}>
          <Button secondary onClick={onClose}>
            Cancel
          </Button>
          <button type="submit" className={styles.btnPrimary} disabled={saving}>
            {saving ? 'Creating…' : 'Create task'}
          </button>
        </div>
      </form>

      {showDuplicates && (
        <DuplicateWarning
          title="Similar task already exists"
          message="Review the existing assignment before creating another task."
          matches={similarTasks().map(t => ({
            id: t.id,
            name: t.title,
            detail: `${findMember(state, t.assigneeId)?.name || 'Teammate'} · ${formatStatus(t.status)}`,
          }))}
          backLabel="Back to editing"
          onBack={() => setShowDuplicates(false)}
          onCreateAnyway={() => void save(true)}
        />
      )}
    </Modal>
  );
}

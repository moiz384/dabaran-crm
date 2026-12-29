import { useState, type FormEvent, type ReactNode } from 'react';
import {
  canReassignProjectPM,
  DEPARTMENTS,
  typedTaskDepartment,
  type Client,
  type ClientUpdate,
  type CRMState,
  type Department,
  type LinkBuildingType,
  type Member,
  type Priority,
  type Project,
  type ProjectStatus,
  type ProjectUpdate,
  type Task,
  type TaskType,
  type TaskUpdate,
} from '@dabaran/shared';
import { TaskTypeFields } from './TaskTypeFields';
import { PRIORITY_OPTIONS, PROJECT_STATUS_OPTIONS } from '@/lib/options';
import { projectManagers } from '@/lib/selectors';
import { Button, Modal } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/** Only the fields whose value differs from the original. */
function changed<T extends object>(original: Partial<T>, edited: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(edited).filter(([key, value]) => original[key as keyof T] !== value),
  ) as Partial<T>;
}

/** Empty input → null (clears the date or budget). */
const orNull = (value: string) => (value.trim() ? value : null);

function EditForm({
  title,
  saving,
  dirty,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  saving: boolean;
  dirty: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <Modal title={title} onClose={onClose} wide>
      <form
        className={styles.simpleForm}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {children}
        <div className={styles.formActions}>
          <Button secondary onClick={onClose}>
            Cancel
          </Button>
          <button className={styles.btnPrimary} type="submit" disabled={saving || !dirty}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Edit a project's details and status; Admins and Senior PMs can also change its PM. */
export function EditProjectModal({
  state,
  actor,
  project,
  onClose,
  onSave,
}: {
  state: CRMState;
  actor: Member;
  project: Project;
  onClose: () => void;
  onSave: (changes: ProjectUpdate) => Promise<unknown>;
}) {
  const [name, setName] = useState(project.name);
  const [category, setCategory] = useState<Department>(project.category);
  const [status, setStatus] = useState<ProjectStatus>(project.status);
  const [pmId, setPmId] = useState(project.pmId ?? '');
  const [budget, setBudget] = useState(project.budgetUsd == null ? '' : String(project.budgetUsd));
  const [plannedStart, setPlannedStart] = useState(project.plannedStart ?? '');
  const [dueDate, setDueDate] = useState(project.dueDate ?? '');
  const [description, setDescription] = useState(project.description);
  const [saving, setSaving] = useState(false);
  const mayChangePM = canReassignProjectPM(actor.role);

  const edited: ProjectUpdate = {
    name,
    category,
    status,
    budgetUsd: budget.trim() ? Number(budget) : null,
    plannedStart: orNull(plannedStart),
    dueDate: orNull(dueDate),
    description,
    ...(mayChangePM && pmId ? { pmId } : {}),
  };
  const changes = changed<ProjectUpdate>({ ...project, pmId: project.pmId ?? undefined }, edited);
  const dirty = Object.keys(changes).length > 0;

  return (
    <EditForm
      title="Edit project"
      saving={saving}
      dirty={dirty}
      onClose={onClose}
      onSubmit={() => {
        setSaving(true);
        void onSave(changes).then(done => {
          setSaving(false);
          if (done) onClose();
        });
      }}
    >
      <label className={styles.fieldLabel}>
        Project name *
        <input required value={name} onChange={e => setName(e.target.value)} />
      </label>
      <div className={styles.formRow}>
        <label className={styles.fieldLabel}>
          Status
          <select value={status} onChange={e => setStatus(e.target.value as ProjectStatus)}>
            {PROJECT_STATUS_OPTIONS.map(o => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.fieldLabel}>
          Department / project type
          <select value={category} onChange={e => setCategory(e.target.value as Department)}>
            {DEPARTMENTS.map(d => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
      </div>
      <div className={styles.formRow}>
        <label className={styles.fieldLabel}>
          Project Manager
          <select value={pmId} disabled={!mayChangePM} onChange={e => setPmId(e.target.value)}>
            {!project.pmId && <option value="">Not assigned yet</option>}
            {projectManagers(state).map(m => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          {!mayChangePM && (
            <small className={styles.muted}>Admins and Senior PMs can change the PM.</small>
          )}
        </label>
        <label className={styles.fieldLabel}>
          Budget (USD)
          <input
            type="number"
            min="0"
            step="0.01"
            value={budget}
            onChange={e => setBudget(e.target.value)}
            placeholder="Not set"
          />
        </label>
      </div>
      <div className={styles.formRow}>
        <label className={styles.fieldLabel}>
          Planned start
          <input type="date" value={plannedStart} onChange={e => setPlannedStart(e.target.value)} />
        </label>
        <label className={styles.fieldLabel}>
          Due date
          <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} />
        </label>
      </div>
      <label className={styles.fieldLabel}>
        Description
        <textarea rows={4} value={description} onChange={e => setDescription(e.target.value)} />
      </label>
      <p className={styles.muted}>
        The client and received date can&apos;t be changed. Setting the status to In progress
        records the start date.
      </p>
    </EditForm>
  );
}

/** Edit a task's details; its creator, the project's PM and managers can give it to someone else. */
export function EditTaskModal({
  state,
  actor,
  task,
  onClose,
  onSave,
}: {
  state: CRMState;
  actor: Member;
  task: Task;
  onClose: () => void;
  onSave: (changes: TaskUpdate) => Promise<unknown>;
}) {
  const [title, setTitle] = useState(task.title);
  const [assigneeId, setAssigneeId] = useState(task.assigneeId);
  const [priority, setPriority] = useState<Priority>(task.priority);
  const [plannedStart, setPlannedStart] = useState(task.plannedStart ?? '');
  const [dueDate, setDueDate] = useState(task.dueDate ?? '');
  const [requestedBy, setRequestedBy] = useState(task.requestedBy);
  const [purpose, setPurpose] = useState(task.purpose);
  const [description, setDescription] = useState(task.description);
  const [taskType, setTaskType] = useState<TaskType | null>(task.taskType ?? null);
  const [taskSubtype, setTaskSubtype] = useState<LinkBuildingType | null>(task.taskSubtype ?? null);
  const [saving, setSaving] = useState(false);
  const people = [...state.members].sort((a, b) => a.name.localeCompare(b.name));
  const typed = typedTaskDepartment(state.projects.find(p => p.id === task.projectId)?.category);

  const original = {
    ...task,
    taskType: task.taskType ?? null,
    taskSubtype: task.taskSubtype ?? null,
  };
  const changes = changed<TaskUpdate>(original, {
    ...(typed ? { taskType, taskSubtype } : {}),
    title,
    assigneeId,
    priority,
    plannedStart: orNull(plannedStart),
    dueDate: orNull(dueDate),
    requestedBy,
    purpose,
    description,
  });
  const dirty = Object.keys(changes).length > 0;

  return (
    <EditForm
      title="Edit task"
      saving={saving}
      dirty={dirty}
      onClose={onClose}
      onSubmit={() => {
        setSaving(true);
        void onSave(changes).then(done => {
          setSaving(false);
          if (done) onClose();
        });
      }}
    >
      <label className={styles.fieldLabel}>
        Task *
        <input required value={title} onChange={e => setTitle(e.target.value)} />
      </label>
      {typed && (
        <TaskTypeFields
          type={taskType}
          subtype={taskSubtype}
          onChange={(type, sub) => {
            setTaskType(type);
            setTaskSubtype(sub);
          }}
        />
      )}
      <div className={styles.formRow}>
        <label className={styles.fieldLabel}>
          Assignee
          <select value={assigneeId} onChange={e => setAssigneeId(e.target.value)}>
            {people.map(m => (
              <option key={m.id} value={m.id}>
                {m.id === actor.id ? `Me (${m.name})` : m.name}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.fieldLabel}>
          Priority
          <select value={priority} onChange={e => setPriority(e.target.value as Priority)}>
            {PRIORITY_OPTIONS.map(o => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={styles.formRow}>
        <label className={styles.fieldLabel}>
          Planned start
          <input type="date" value={plannedStart} onChange={e => setPlannedStart(e.target.value)} />
        </label>
        <label className={styles.fieldLabel}>
          Due date
          <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} />
        </label>
      </div>
      <div className={styles.formRow}>
        <label className={styles.fieldLabel}>
          Requested by
          <input value={requestedBy} onChange={e => setRequestedBy(e.target.value)} />
        </label>
        <label className={styles.fieldLabel}>
          Purpose
          <input value={purpose} onChange={e => setPurpose(e.target.value)} />
        </label>
      </div>
      <label className={styles.fieldLabel}>
        Description
        <textarea rows={4} value={description} onChange={e => setDescription(e.target.value)} />
      </label>
      <p className={styles.muted}>
        Changes are added to the task&apos;s history. The new and previous assignee are told when it
        changes hands, and the assignee when the due date moves.
      </p>
    </EditForm>
  );
}

/** Edit a client's names and overview. */
export function EditClientModal({
  client,
  onClose,
  onSave,
}: {
  client: Client;
  onClose: () => void;
  onSave: (changes: ClientUpdate) => Promise<unknown>;
}) {
  const [legalName, setLegalName] = useState(client.legalName);
  const [brandName, setBrandName] = useState(client.brandName);
  const [summary, setSummary] = useState(client.summary);
  const [saving, setSaving] = useState(false);
  const changes = changed<ClientUpdate>(client, { legalName, brandName, summary });

  return (
    <EditForm
      title="Edit client"
      saving={saving}
      dirty={Object.keys(changes).length > 0}
      onClose={onClose}
      onSubmit={() => {
        setSaving(true);
        void onSave(changes).then(done => {
          setSaving(false);
          if (done) onClose();
        });
      }}
    >
      <label className={styles.fieldLabel}>
        Legal company name *
        <input required value={legalName} onChange={e => setLegalName(e.target.value)} />
      </label>
      <label className={styles.fieldLabel}>
        Brand / trading name
        <input value={brandName} onChange={e => setBrandName(e.target.value)} />
      </label>
      <label className={styles.fieldLabel}>
        Brief client overview
        <textarea rows={3} value={summary} onChange={e => setSummary(e.target.value)} />
      </label>
    </EditForm>
  );
}

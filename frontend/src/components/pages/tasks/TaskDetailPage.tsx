import { useState, type FormEvent } from 'react';
import { Pencil, Send } from 'lucide-react';
import {
  formatStatus,
  type TaskUpdate,
  type CRMState,
  type Member,
  type Task,
  type TaskStatus,
} from '@dabaran/shared';
import { formatDate } from '@/lib/format';
import { TASK_STATUS_OPTIONS } from '@/lib/options';
import { findMember, findProject, taskStatusLabel } from '@/lib/selectors';
import type { CRMController } from '@/lib/useCRM';
import {
  Avatar,
  BackLink,
  Button,
  Card,
  CardHeader,
  DetailList,
  PageHeading,
  Pill,
} from '@/components/ui';
import { EditTaskModal } from '@/components/forms/EditRecordModals';
import { CommentText, MentionTextarea, useMentions } from './Mentions';
import styles from '@/styles/CRM.module.css';

/** One task: purpose, description, activity feed with comment/status form, and info panel (Figma W16). */
export function TaskDetailPage({
  state,
  actor,
  task,
  onSaveUpdate,
  onEdit,
  onBack,
}: {
  state: CRMState;
  actor: Member;
  task: Task;
  onSaveUpdate: CRMController['updateTaskAction'];
  onEdit: (changes: TaskUpdate) => Promise<unknown>;
  onBack: () => void;
}) {
  // Everyone can change status and details; every change is in the task's history.
  const [editing, setEditing] = useState(false);

  const [note, setNote] = useState('');
  const [status, setStatus] = useState<TaskStatus>(task.status);
  const hasChanges = note.trim() !== '' || status !== task.status;
  // Anyone on the team can be @mentioned (not yourself); they're notified.
  const mentionable = state.members.filter(m => m.id !== actor.id);
  const mentions = useMentions(mentionable);

  const projectName = findProject(state, task.projectId)?.name;
  const activities = state.activities.filter(a => a.taskId === task.id);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!hasChanges) return;
    await onSaveUpdate(task.id, mentions.toMessage(note), status);
    setNote('');
    mentions.reset();
  }

  return (
    <>
      <BackLink label="My Tasks" onClick={onBack} />
      <PageHeading
        title={task.title}
        sub={`${projectName || 'Project'} · Requested by ${task.requestedBy || 'Not specified'}`}
        action={
          <div className={styles.headingActions}>
            <Pill kind={taskStatusLabel(task)}>{taskStatusLabel(task)}</Pill>
            <Button secondary onClick={() => setEditing(true)}>
              <Pencil size={15} /> Edit task
            </Button>
          </div>
        }
      />
      {editing && (
        <EditTaskModal
          state={state}
          actor={actor}
          task={task}
          onClose={() => setEditing(false)}
          onSave={onEdit}
        />
      )}

      <div className={styles.dashboardColumns}>
        {/* ── Left: overview + activity ── */}
        <Card>
          <CardHeader>
            <h2>Task overview</h2>
          </CardHeader>
          {task.purpose && (
            <div className={styles.taskTextBlock}>
              <label>Purpose</label>
              <p>{task.purpose}</p>
            </div>
          )}
          <div className={styles.taskTextBlock}>
            <label>Description</label>
            <p className={styles.preWrap}>{task.description || 'No description provided.'}</p>
          </div>

          <div className={styles.sectionDivider} />

          <CardHeader>
            <div>
              <h2>Activity & comments</h2>
              <span>Updates and discussion from your team.</span>
            </div>
          </CardHeader>
          <div className={styles.activityList}>
            {activities.map(a => {
              const author = findMember(state, a.actorId);
              return (
                <div className={styles.activityRow} key={a.id}>
                  <Avatar name={author?.name || 'User'} src={author?.avatarUrl} size="sm" />
                  <div>
                    <div>
                      <strong>{author?.name || 'Team member'}</strong>
                      <small>{formatDate(a.createdAt)}</small>
                    </div>
                    {a.type === 'comment' ? (
                      <CommentText text={a.message} viewerId={actor.id} />
                    ) : (
                      <p>{a.message}</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={save} className={styles.commentForm}>
            <label className={styles.fieldLabel}>
              Update status
              <select value={status} onChange={e => setStatus(e.target.value as TaskStatus)}>
                {TASK_STATUS_OPTIONS.map(o => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <div className={styles.fieldLabel}>
              <span>Comment or progress note</span>
              <MentionTextarea
                label="Comment or progress note"
                value={note}
                onChange={setNote}
                members={mentionable}
                onPick={mentions.remember}
                placeholder="What changed, what's blocked, or what happens next? Type @ to mention someone."
              />
              <small className={styles.muted}>
                The people on this task are notified. Type @ to bring someone else in.
              </small>
            </div>
            <button type="submit" className={styles.btnPrimary} disabled={!hasChanges}>
              <Send size={15} /> Save update
            </button>
          </form>
        </Card>

        {/* ── Right: task information ── */}
        <Card>
          <CardHeader>
            <h2>Task information</h2>
          </CardHeader>
          <DetailList
            items={[
              ['Status', formatStatus(task.status)],
              ['Project', projectName || '—'],
              ['Requested by', task.requestedBy || 'Not specified'],
              ['Assignee', findMember(state, task.assigneeId)?.name || '—'],
              ['Created by', findMember(state, task.createdBy)?.name || '—'],
              ['Received', formatDate(task.receivedAt)],
              ['Started', formatDate(task.startedAt)],
              ['Due date', formatDate(task.dueDate)],
              ['Priority', formatStatus(task.priority)],
            ]}
          />
        </Card>
      </div>
    </>
  );
}

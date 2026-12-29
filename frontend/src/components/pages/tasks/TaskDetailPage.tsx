import { useState, type FormEvent } from 'react';
import { Check, Pencil, RotateCcw, Send, ThumbsUp, UserCheck } from 'lucide-react';
import {
  canSetTaskStatus,
  formatStatus,
  isTaskReviewer,
  reviewRequired,
  sendsToClient,
  TASK_STATUS_WORDS,
  taskTypeLabel,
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
import { TaskFiles } from './TaskFiles';
import styles from '@/styles/CRM.module.css';

/** One task: purpose, description, activity feed with comment/status form, and info panel (Figma W16). */
export function TaskDetailPage({
  state,
  actor,
  task,
  onSaveUpdate,
  onEdit,
  onBack,
  files,
}: {
  state: CRMState;
  actor: Member;
  task: Task;
  onSaveUpdate: CRMController['updateTaskAction'];
  onEdit: (changes: TaskUpdate) => Promise<unknown>;
  onBack: () => void;
  files: CRMController['taskFiles'];
}) {
  // Everyone can change status and details; every change is in the task's history.
  const [editing, setEditing] = useState(false);

  const [note, setNote] = useState('');
  const [status, setStatus] = useState<TaskStatus>(task.status);
  const hasChanges = note.trim() !== '' || status !== task.status;
  // Anyone on the team can be @mentioned (not yourself); they're notified.
  const mentionable = state.members.filter(m => m.id !== actor.id);
  const mentions = useMentions(mentionable);

  const project = findProject(state, task.projectId);
  const projectName = project?.name;
  const activities = state.activities.filter(a => a.taskId === task.id);
  const typeLabel = taskTypeLabel(task);
  const [stepError, setStepError] = useState('');

  // Statuses this person may choose (on SEO projects, Production submit for review instead).
  const statusOptions = TASK_STATUS_OPTIONS.filter(
    o => o.value === task.status || canSetTaskStatus(actor.role, project?.category, o.value),
  );
  // The review steps' buttons. Reviewers: the project's PM and the task's creator (or the
  // department's Senior PMs), plus Admins and Senior PMs.
  const manager = actor.role === 'admin' || actor.role === 'senior_pm';
  const reviewer = isTaskReviewer(actor, task, project) || manager;
  const allowed = (s: TaskStatus) => canSetTaskStatus(actor.role, project?.category, s);
  const working = ['todo', 'in_progress', 'blocked', 'changes_requested'].includes(task.status);

  async function record(next: TaskStatus | undefined) {
    const ok = await onSaveUpdate(task.id, mentions.toMessage(note), next);
    if (!ok) return;
    setNote('');
    setStepError('');
    mentions.reset();
    if (next) setStatus(next);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!hasChanges) return;
    await record(status !== task.status ? status : undefined);
  }

  function step(next: TaskStatus, needsNote = false) {
    if (needsNote && !note.trim()) {
      setStepError('Say what needs changing in the comment box first.');
      return;
    }
    void record(next);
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

          <TaskFiles state={state} actor={actor} taskId={task.id} files={files} />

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
            <div className={styles.reviewActions}>
              {working && task.assigneeId === actor.id && (
                <Button onClick={() => step('in_review')}>
                  <Send size={15} /> Submit for review
                </Button>
              )}
              {task.status === 'in_review' && reviewer && allowed('qa_approved') && (
                <>
                  <Button onClick={() => step('qa_approved')}>
                    <ThumbsUp size={15} /> Approve (QA)
                  </Button>
                  <Button secondary onClick={() => step('changes_requested', true)}>
                    <RotateCcw size={15} /> Request changes
                  </Button>
                </>
              )}
              {task.status === 'qa_approved' &&
                (sendsToClient(actor, project) || reviewer) &&
                allowed('sent_to_client') && (
                  <Button onClick={() => step('sent_to_client')}>
                    <UserCheck size={15} /> Mark as sent to client
                  </Button>
                )}
              {task.status === 'sent_to_client' &&
                (sendsToClient(actor, project) || reviewer) &&
                allowed('completed') && (
                  <Button onClick={() => step('completed')}>
                    <Check size={15} /> Client approved
                  </Button>
                )}
              {task.status === 'in_review' && !reviewer && (
                <span className={styles.muted}>
                  Waiting for review by the project&apos;s manager.
                </span>
              )}
              {working && task.assigneeId === actor.id && reviewRequired(project?.category) && (
                <span className={styles.muted}>
                  When it&apos;s done, upload the files or add the links above, then submit it for
                  review.
                </span>
              )}
              {stepError && <span className={styles.formError}>{stepError}</span>}
            </div>
            <label className={styles.fieldLabel}>
              Update status
              <select value={status} onChange={e => setStatus(e.target.value as TaskStatus)}>
                {statusOptions.map(o => (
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
              ['Status', TASK_STATUS_WORDS[task.status] ?? formatStatus(task.status)],
              ...(typeLabel ? [['Task type', typeLabel] as [string, string]] : []),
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

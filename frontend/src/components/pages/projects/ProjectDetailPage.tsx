import { useState } from 'react';
import { ChevronRight, Pencil } from 'lucide-react';
import {
  canAssignPendingPM,
  type CRMState,
  type Member,
  type Project,
  type ProjectUpdate,
} from '@dabaran/shared';
import { formatCurrency, formatDate } from '@/lib/format';
import {
  findClient,
  findMember,
  lastEdited,
  projectStatusLabel,
  projectTitle,
  taskStatusLabel,
} from '@/lib/selectors';
import {
  BackLink,
  Button,
  Card,
  CardHeader,
  DetailList,
  EmptyState,
  PageHeading,
  Pill,
  Stat,
} from '@/components/ui';
import type { CRMController } from '@/lib/useCRM';
import { EditProjectModal } from '@/components/forms/EditRecordModals';
import { ProjectEmails } from './ProjectEmails';
import styles from '@/styles/CRM.module.css';

/** One project: task list, budget vs payments received, key dates (Figma W28) and its emails. */
export function ProjectDetailPage({
  state,
  actor,
  project,
  onBack,
  onTask,
  onAssign,
  onEdit,
  inbox,
}: {
  state: CRMState;
  actor: Member;
  project: Project;
  onBack: () => void;
  onTask: (id: string) => void;
  onAssign: () => void;
  onEdit: (changes: ProjectUpdate) => Promise<unknown>;
  inbox: CRMController['inbox'];
}) {
  const tasks = state.tasks.filter(t => t.projectId === project.id);
  const openTaskCount = tasks.filter(t => t.status !== 'completed').length;
  const payments = state.payments.filter(p => p.projectId === project.id);
  const totalPaid = payments.reduce((sum, p) => sum + p.amount, 0);
  const needsPM = project.pmId === null && canAssignPendingPM(actor.role);
  const [editing, setEditing] = useState(false);

  return (
    <>
      <BackLink label="All projects" onClick={onBack} />
      <PageHeading
        title={projectTitle(state, project)}
        sub={`${project.category} · Received ${formatDate(project.receivedAt)} · Company-wide project`}
        action={
          <div className={styles.headingActions}>
            {needsPM ? (
              <Button onClick={onAssign}>Assign Project Manager</Button>
            ) : (
              <Pill kind={projectStatusLabel(project)}>{projectStatusLabel(project)}</Pill>
            )}
            <Button secondary onClick={() => setEditing(true)}>
              <Pencil size={15} /> Edit project
            </Button>
          </div>
        }
      />

      <div className={styles.statGrid}>
        <Stat label="Total tasks" value={tasks.length} subtitle={`${openTaskCount} still open`} />
        <Stat
          label="Project budget"
          value={formatCurrency(project.budgetUsd)}
          subtitle="Visible to every team member"
          kind="green"
        />
        <Stat
          label="Received payment"
          value={formatCurrency(totalPaid)}
          subtitle={payments.length ? 'Verified portal records' : 'No payment records linked'}
        />
      </div>

      <div className={styles.dashboardColumns}>
        <Card>
          <CardHeader>
            <div>
              <h2>Tasks & next actions</h2>
              <span>Owners, current statuses, and deadlines</span>
            </div>
          </CardHeader>
          {tasks.length ? (
            tasks.map(t => (
              <button className={styles.taskRowCompact} key={t.id} onClick={() => onTask(t.id)}>
                <div>
                  <strong>{t.title}</strong>
                  <small>
                    {findMember(state, t.assigneeId)?.name} · Due {formatDate(t.dueDate)}
                  </small>
                </div>
                <Pill kind={taskStatusLabel(t)}>{taskStatusLabel(t)}</Pill>
                <ChevronRight size={16} />
              </button>
            ))
          ) : (
            <EmptyState
              title="No tasks yet"
              subtitle="Create a task and assign it to a teammate."
            />
          )}
        </Card>

        <Card>
          <CardHeader>
            <h2>Project information</h2>
          </CardHeader>
          <DetailList
            items={[
              ['Client', findClient(state, project.clientId)?.legalName],
              ['Department', project.category],
              ['Project Manager', findMember(state, project.pmId)?.name || 'Awaiting assignment'],
              ['Received', formatDate(project.receivedAt)],
              ['Planned start', formatDate(project.plannedStart)],
              ['Actually started', formatDate(project.startedAt)],
              ['Due', formatDate(project.dueDate)],
              ['Created by', findMember(state, project.createdBy)?.name],
              ['Last edited', lastEdited(state, project)],
            ]}
          />
        </Card>
      </div>

      {project.description && (
        <Card className={styles.spacingTop}>
          <h2>Project description</h2>
          <p className={styles.preWrap}>{project.description}</p>
        </Card>
      )}

      <ProjectEmails state={state} actor={actor} project={project} inbox={inbox} />

      {editing && (
        <EditProjectModal
          state={state}
          actor={actor}
          project={project}
          onClose={() => setEditing(false)}
          onSave={onEdit}
        />
      )}
    </>
  );
}

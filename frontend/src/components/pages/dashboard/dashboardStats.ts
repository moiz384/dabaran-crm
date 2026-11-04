import { dueState, type CRMState, type Member } from '@dabaran/shared';
import { padTwo } from '@/lib/format';
import { projectManagers, projectNeedsAttention } from '@/lib/selectors';
import type { StatTone } from '@/components/ui';

interface StatTile {
  label: string;
  value: string;
  subtitle: string;
  kind?: StatTone;
}

/** Heading text for the dashboard, which differs per role. */
export function dashboardHeading(actor: Member): { title: string; sub: string } {
  switch (actor.role) {
    case 'production':
      return {
        title: 'My work overview',
        sub: 'See what is on your desk and follow tasks you delegated.',
      };
    case 'admin':
      return {
        title: 'Organization delivery overview',
        sub: 'Track ownership, overdue work and projects waiting for a manager.',
      };
    case 'pm':
      return {
        title: 'Team delivery overview',
        sub: 'Select a Project Manager to review their projects, deadlines and outstanding actions.',
      };
    case 'senior_pm':
      return {
        title: 'Project Manager overview',
        sub: 'Select a Project Manager to review their projects, deadlines and outstanding actions.',
      };
  }
}

/** The three stat tiles at the top of the dashboard, computed for the signed-in role. */
export function dashboardStats(state: CRMState, actor: Member): [StatTile, StatTile, StatTile] {
  const myTasks = state.tasks.filter(t => t.assigneeId === actor.id);
  const myOpenTasks = myTasks.filter(t => t.status !== 'completed');
  const myOverdueTasks = myTasks.filter(t => dueState(t.dueDate, t.status) === 'overdue');
  const delegatedTasks = state.tasks.filter(
    t => t.createdBy === actor.id && t.assigneeId !== actor.id,
  );
  const unassignedProjects = state.projects.filter(p => !p.pmId);
  const attentionProjects = state.projects.filter(projectNeedsAttention);

  const attentionTile: StatTile = {
    label: 'Needs attention',
    value: padTwo(actor.role === 'production' ? myOverdueTasks.length : attentionProjects.length),
    subtitle: 'Overdue or at risk',
    kind: 'red',
  };

  switch (actor.role) {
    case 'production':
      return [
        { label: 'My open tasks', value: padTwo(myOpenTasks.length), subtitle: 'Assigned to you' },
        {
          label: 'My delegated tasks',
          value: padTwo(delegatedTasks.length),
          subtitle: 'Visible company-wide',
          kind: 'green',
        },
        attentionTile,
      ];
    case 'admin':
      return [
        {
          label: 'Company projects',
          value: padTwo(state.projects.length),
          subtitle: 'Across your current scope',
        },
        {
          label: 'Unassigned projects',
          value: padTwo(unassignedProjects.length),
          subtitle: 'Needs a PM',
          kind: 'green',
        },
        attentionTile,
      ];
    case 'pm':
      return [
        {
          label: 'My projects',
          value: padTwo(state.projects.filter(p => p.pmId === actor.id).length),
          subtitle: 'Across your current scope',
        },
        {
          label: 'Company projects',
          value: padTwo(state.projects.length),
          subtitle: 'Visible company-wide',
          kind: 'green',
        },
        attentionTile,
      ];
    case 'senior_pm':
      return [
        {
          label: 'Project Managers',
          value: padTwo(projectManagers(state).length),
          subtitle: 'Across your current scope',
        },
        {
          label: 'Company projects',
          value: padTwo(state.projects.length),
          subtitle: 'Visible company-wide',
          kind: 'green',
        },
        attentionTile,
      ];
  }
}

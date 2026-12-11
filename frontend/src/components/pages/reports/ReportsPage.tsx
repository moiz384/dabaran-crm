import { useMemo } from 'react';
import { DEPARTMENTS, dueState, type CRMState } from '@dabaran/shared';
import { formatCurrency } from '@/lib/format';
import { PROJECT_STATUS_FILTERS } from '@/lib/options';
import { findClient, projectStatusLabel } from '@/lib/selectors';
import { completedAt, weekStart } from '@/lib/work';
import { PageHeading, Stat } from '@/components/ui';
import {
  BarList,
  ChartCard,
  Columns,
  CRITICAL,
  SERIES,
  StackedBarList,
  type BarRow,
  type StackRow,
} from '@/components/charts/Charts';
import styles from '@/styles/CRM.module.css';

/** Weeks shown in "Tasks completed per week". */
const WEEKS = 8;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const shortDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/**
 * Company-wide numbers from the CRM's own data (no Figma screen exists for it). Everyone sees
 * every project and its budget, so Reports are open to all roles.
 */
export function ReportsPage({ state }: { state: CRMState }) {
  const r = useMemo(() => {
    const now = new Date();
    const active = state.projects.filter(p => p.status !== 'completed');
    const openTasks = state.tasks.filter(t => t.status !== 'completed');
    const lateTasks = openTasks.filter(t => dueState(t.dueDate, t.status, now) === 'overdue');
    const doneDates = state.tasks
      .map(t => completedAt(state, t))
      .filter((d): d is string => Boolean(d))
      .map(d => new Date(d));
    const monthAgo = now.getTime() - 30 * 864e5;

    const byDepartment: BarRow[] = DEPARTMENTS.map(d => {
      const n = active.filter(p => p.category === d).length;
      return { id: d, label: d, value: n, tooltip: `${d}: ${plural(n, 'active project')}` };
    })
      .filter(x => x.value > 0)
      .sort((a, b) => b.value - a.value);

    const byStatus: BarRow[] = PROJECT_STATUS_FILTERS.map(s => {
      const n = state.projects.filter(p => projectStatusLabel(p) === s).length;
      return { id: s, label: s, value: n, tooltip: `${s}: ${plural(n, 'project')}` };
    });

    const workload: StackRow[] = state.members
      .map(m => {
        const mine = openTasks.filter(t => t.assigneeId === m.id);
        const late = mine.filter(t => lateTasks.includes(t)).length;
        return {
          id: m.id,
          label: m.name,
          parts: [mine.length - late, late],
          tooltip: `${m.name}: ${plural(mine.length, 'open task')}, ${late} overdue`,
        };
      })
      .filter(x => x.parts[0] + x.parts[1] > 0)
      .sort((a, b) => b.parts[0] + b.parts[1] - (a.parts[0] + a.parts[1]));

    const thisWeek = weekStart(now);
    const perWeek: BarRow[] = Array.from({ length: WEEKS }, (_, i) => {
      const start = new Date(thisWeek);
      start.setDate(start.getDate() - (WEEKS - 1 - i) * 7);
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      const n = doneDates.filter(d => d >= start && d < end).length;
      const label = i === WEEKS - 1 ? 'This week' : shortDate(start);
      return {
        id: start.toISOString(),
        label,
        value: n,
        tooltip: `Week of ${shortDate(start)}: ${plural(n, 'task')} completed`,
      };
    });

    const budgetByClient = new Map<string, number>();
    for (const p of active) {
      if (p.budgetUsd)
        budgetByClient.set(p.clientId, (budgetByClient.get(p.clientId) ?? 0) + p.budgetUsd);
    }
    const budgets: BarRow[] = [...budgetByClient.entries()]
      .map(([clientId, total]) => {
        const c = findClient(state, clientId);
        const name = c?.brandName || c?.legalName || 'Client';
        return {
          id: clientId,
          label: name,
          value: total,
          display: formatCurrency(total),
          tooltip: `${name}: ${formatCurrency(total)} across active projects`,
        };
      })
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);

    const budgetTotal = active.reduce((sum, p) => sum + (p.budgetUsd ?? 0), 0);
    return {
      tiles: [
        {
          label: 'Active projects',
          value: String(active.length),
          subtitle: `${active.filter(p => p.status === 'planning').length} in planning`,
        },
        {
          label: 'Overdue projects',
          value: String(state.projects.filter(p => projectStatusLabel(p) === 'Overdue').length),
          subtitle: 'past their due date',
          kind: 'red' as const,
        },
        {
          label: 'Budget in active projects',
          value: formatCurrency(budgetTotal),
          subtitle: `${active.filter(p => p.budgetUsd).length} with a budget`,
        },
        {
          label: 'Open tasks',
          value: String(openTasks.length),
          subtitle: `${openTasks.filter(t => t.status === 'blocked').length} blocked`,
        },
        {
          label: 'Overdue tasks',
          value: String(lateTasks.length),
          subtitle: 'need attention',
          kind: 'red' as const,
        },
        {
          label: 'Tasks completed',
          value: String(doneDates.filter(d => d.getTime() >= monthAgo).length),
          subtitle: 'in the last 30 days',
          kind: 'green' as const,
        },
      ],
      byDepartment,
      byStatus,
      workload,
      perWeek,
      budgets,
    };
  }, [state]);

  return (
    <>
      <PageHeading title="Reports" sub="Projects, workload and delivery across the company." />

      <div className={styles.statGrid}>
        {r.tiles.map(t => (
          <Stat key={t.label} {...t} />
        ))}
      </div>

      <div className={styles.reportGrid}>
        <ChartCard
          title="Tasks completed per week"
          caption={`Last ${WEEKS} weeks`}
          table={{
            columns: ['Week of', 'Completed'],
            rows: r.perWeek.map(w => [w.label, w.value]),
          }}
        >
          <Columns cols={r.perWeek} />
        </ChartCard>

        <ChartCard
          title="Open tasks by person"
          caption="On track and overdue"
          table={{
            columns: ['Person', 'On track', 'Overdue', 'Open'],
            rows: r.workload.map(w => [w.label, w.parts[0], w.parts[1], w.parts[0] + w.parts[1]]),
          }}
        >
          <StackedBarList
            rows={r.workload}
            series={[
              { label: 'On track', color: SERIES },
              { label: 'Overdue', color: CRITICAL },
            ]}
          />
        </ChartCard>

        <ChartCard
          title="Active projects by department"
          table={{
            columns: ['Department', 'Active projects'],
            rows: r.byDepartment.map(d => [d.label, d.value]),
          }}
        >
          <BarList rows={r.byDepartment} />
        </ChartCard>

        <ChartCard
          title="Projects by status"
          table={{ columns: ['Status', 'Projects'], rows: r.byStatus.map(s => [s.label, s.value]) }}
        >
          <BarList rows={r.byStatus} />
        </ChartCard>

        <ChartCard
          title="Budget by client"
          caption="Active projects, top 8"
          table={{
            columns: ['Client', 'Budget'],
            rows: r.budgets.map(b => [b.label, b.display ?? b.value]),
          }}
        >
          <BarList rows={r.budgets} />
        </ChartCard>
      </div>
    </>
  );
}

'use client';
/**
 * Root of the CRM UI.
 *
 * Responsibilities (and nothing else):
 *   1. Load data          → useCRM()           (src/lib/useCRM.ts)
 *   2. Track navigation   → useAppNavigation() (src/components/app/useAppNavigation.ts)
 *   3. Lay out the shell  → Sidebar + Header + content area
 *   4. Pick which page and which modal to render
 *
 * Page bodies live in src/components/pages/, modals in src/components/forms/.
 */
import { useEffect, useRef, useState } from 'react';
import { canManageStaff } from '@dabaran/shared';
import { useCRM } from '@/lib/useCRM';
import { takeNoticeLink } from '@/lib/noticeLink';
import {
  activeNoticesFor,
  findClient,
  findMember,
  findProject,
  resolveActivePM,
} from '@/lib/selectors';
import styles from '@/styles/CRM.module.css';

import { useAppNavigation } from './app/useAppNavigation';

import { AccountMenu } from './layout/AccountMenu';
import { GlobalSearch } from './layout/GlobalSearch';
import { Header, HeaderDivider } from './layout/Header';
import { LoadingScreen } from './layout/LoadingScreen';
import { NotificationBell } from './layout/NotificationBell';
import { Sidebar } from './layout/Sidebar';
import { StatusBanners } from './layout/StatusBanners';

import { AssignmentsPage } from './pages/assignments/AssignmentsPage';
import { ClientDetailPage } from './pages/clients/ClientDetailPage';
import { ClientsPage } from './pages/clients/ClientsPage';
import { DashboardPage } from './pages/dashboard/DashboardPage';
import { InboxPage } from './pages/inbox/InboxPage';
import { CalendarPage } from './pages/calendar/CalendarPage';
import { ReportsPage } from './pages/reports/ReportsPage';
import { NotificationsPage } from './pages/notifications/NotificationsPage';
import { ProjectDetailPage } from './pages/projects/ProjectDetailPage';
import { ProjectsPage } from './pages/projects/ProjectsPage';
import { IntegrationsPage } from './pages/settings/IntegrationsPage';
import { SettingsPage } from './pages/settings/SettingsPage';
import { AuditLogPage } from './pages/admin/AuditLogPage';
import { PeoplePage } from './pages/admin/PeoplePage';
import { RolesPage } from './pages/admin/RolesPage';
import { TaskDetailPage } from './pages/tasks/TaskDetailPage';
import { TasksPage } from './pages/tasks/TasksPage';

import { AssignPMModal } from './forms/AssignPMModal';
import { ClientForm } from './forms/ClientForm';
import { ProjectForm } from './forms/ProjectForm';
import { TaskForm } from './forms/TaskForm';

export default function CRMApp() {
  const store = useCRM();
  const nav = useAppNavigation();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const { state, actorId } = store;
  const actor = findMember(state, actorId) || state.members[0];

  // "Open in the CRM" links in email alerts: /?notice=<id> opens what the notification is about.
  const linkHandled = useRef(false);
  useEffect(() => {
    if (linkHandled.current || store.loading) return;
    linkHandled.current = true;
    const id = takeNoticeLink();
    if (!id) return;
    const notice = state.notices.find(n => n.id === id);
    if (notice) nav.openNotice(notice);
    else nav.goto('notifications');
  }, [store.loading, state.notices, nav]);

  if (store.loading || !actor) {
    return <LoadingScreen loading={store.loading} error={store.error} />;
  }

  const notices = activeNoticesFor(state, actorId);

  function switchPersona(memberId: string) {
    store.setActorId(memberId);
    nav.resetSelectedPM();
    nav.goto('overview');
  }

  /** The main content for the current page (list view, or detail view when a record is selected). */
  function renderPage() {
    switch (nav.page) {
      case 'overview':
        return (
          <DashboardPage
            state={state}
            actor={actor}
            activePM={resolveActivePM(state, actor, nav.selectedPM)}
            onSelectPM={nav.selectPM}
            onProject={nav.openProject}
            onTask={nav.openTask}
            onOpenAssignments={() => nav.goto('assignments')}
            onNewProject={() => nav.openModal('project')}
          />
        );

      case 'projects': {
        const project = nav.projectId ? findProject(state, nav.projectId) : undefined;
        return project ? (
          <ProjectDetailPage
            state={state}
            actor={actor}
            project={project}
            onBack={nav.closeProject}
            onTask={nav.openTask}
            onAssign={() => nav.openAssignModal(project.id)}
            onEdit={changes => store.editProjectAction(project.id, changes)}
            inbox={store.inbox}
          />
        ) : (
          <ProjectsPage
            state={state}
            actor={actor}
            onProject={nav.openProject}
            onNew={() => nav.openModal('project')}
          />
        );
      }

      case 'tasks': {
        const task = state.tasks.find(t => t.id === nav.taskId);
        return task ? (
          <TaskDetailPage
            // Re-mount when switching tasks so the comment/status form resets.
            key={task.id}
            state={state}
            actor={actor}
            task={task}
            onSaveUpdate={store.updateTaskAction}
            onEdit={changes => store.editTaskAction(task.id, changes)}
            onBack={nav.closeTask}
            files={store.taskFiles}
          />
        ) : (
          <TasksPage
            state={state}
            actor={actor}
            onTask={nav.openTask}
            onNew={() => nav.openModal('task')}
            onStatus={(taskId, status) => store.updateTaskAction(taskId, '', status)}
          />
        );
      }

      case 'clients': {
        const client = nav.clientId ? findClient(state, nav.clientId) : undefined;
        return client ? (
          <ClientDetailPage
            state={state}
            client={client}
            onEdit={changes => store.editClientAction(client.id, changes)}
            onBack={nav.closeClient}
            onProject={nav.openProject}
            onInbox={() => nav.goto('inbox')}
          />
        ) : (
          <ClientsPage
            state={state}
            onClient={nav.selectClient}
            onNew={() => nav.openModal('client')}
          />
        );
      }

      case 'inbox':
        return (
          <InboxPage
            // A new notification click opens a fresh Inbox on that conversation.
            key={nav.mailThread?.at ?? 'inbox'}
            state={state}
            actor={actor}
            inbox={store.inbox}
            openThreadId={nav.mailThread?.id ?? null}
          />
        );

      case 'calendar':
        return (
          <CalendarPage
            state={state}
            actor={actor}
            onTask={nav.openTask}
            onProject={nav.openProject}
          />
        );

      case 'reports':
        return <ReportsPage state={state} />;

      case 'notifications':
        return (
          <NotificationsPage
            notices={notices}
            onMarkAllRead={() => void store.markReadAction()}
            onOpen={nav.openNotice}
          />
        );

      case 'assignments':
        return (
          <AssignmentsPage
            state={state}
            actor={actor}
            onAssign={nav.openAssignModal}
            onProject={nav.openProject}
          />
        );

      case 'integrations':
        return (
          <IntegrationsPage
            onTestGoogle={store.testGoogle}
            mailboxes={store.mailboxes}
            members={state.members}
          />
        );

      case 'settings':
        return (
          <SettingsPage
            actor={actor}
            onUploadAvatar={store.uploadAvatarAction}
            onRemoveAvatar={store.removeAvatarAction}
            onEmailAlerts={store.setEmailAlertsAction}
            onError={store.setError}
            onViewRoles={() => nav.goto('roles')}
            onManageStaff={() => nav.goto('people')}
          />
        );

      case 'people':
        return canManageStaff(actor.role) ? (
          <PeoplePage
            actorId={actor.id}
            loadPeople={store.loadPeople}
            onUpdateMember={store.updateMemberAction}
            onMailImport={store.setMailImportAction}
            onLinkAccounts={store.linkAccountsAction}
            onUnlinkAccount={store.unlinkAccountAction}
            onViewPermissions={() => nav.goto('roles')}
            onSyncDirectory={store.syncDirectory}
          />
        ) : null;

      case 'roles':
        return (
          <RolesPage onBack={canManageStaff(actor.role) ? () => nav.goto('people') : undefined} />
        );

      case 'audit':
        return canManageStaff(actor.role) ? <AuditLogPage loadAudit={store.loadAudit} /> : null;
    }
  }

  return (
    <div className={styles.appShell}>
      <Sidebar
        actor={actor}
        page={nav.page}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed(v => !v)}
        onNavigate={nav.goto}
      />

      <div className={styles.workspace}>
        <Header searchQuery={nav.searchQuery} onSearchChange={nav.setSearchQuery}>
          <NotificationBell
            open={nav.bellOpen}
            notices={notices}
            onToggle={nav.toggleBell}
            onViewAll={() => nav.goto('notifications')}
            onOpenNotice={nav.openNotice}
          />
          <HeaderDivider />
          <AccountMenu
            open={nav.accountOpen}
            actor={actor}
            members={state.members}
            onToggle={nav.toggleAccount}
            onSwitchPersona={switchPersona}
          />
        </Header>

        {nav.searchQuery.trim() && (
          <GlobalSearch
            state={state}
            query={nav.searchQuery}
            onProject={nav.openProject}
            onTask={nav.openTask}
            onClient={nav.openClient}
            onPM={nav.showPMPortfolio}
            onClose={() => nav.setSearchQuery('')}
          />
        )}

        <main className={styles.content}>
          <StatusBanners
            error={store.error}
            message={store.message}
            onDismissError={() => store.setError('')}
            onDismissMessage={() => store.setMessage('')}
            onResetDemo={store.resetDemo}
          />
          {renderPage()}
        </main>
      </div>

      {nav.modal === 'project' && <ProjectForm store={store} onClose={nav.closeModal} />}
      {nav.modal === 'task' && <TaskForm store={store} onClose={nav.closeModal} />}
      {nav.modal === 'client' && <ClientForm store={store} onClose={nav.closeModal} />}
      {nav.modal === 'assign' && nav.assignProjectId && (
        <AssignPMModal store={store} projectId={nav.assignProjectId} onClose={nav.closeModal} />
      )}
    </div>
  );
}

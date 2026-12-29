import { useState } from 'react';
import type { Notice } from '@dabaran/shared';
import type { ModalType, Page } from './navigation';

/**
 * All UI navigation state for the app shell:
 * current page, the selected record on that page, open menus, open modal and global search.
 *
 * Data (projects, tasks, …) lives in useCRM(); this hook only tracks *where the user is*.
 */
export function useAppNavigation() {
  const [page, setPage] = useState<Page>('overview');

  // Selected record per page. null → show the list view.
  const [projectId, setProjectId] = useState<string | null>(null);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  /** Inbox: a conversation to open (from a notification); `at` tells repeat clicks apart. */
  const [mailThread, setMailThread] = useState<{ id: string; at: number } | null>(null);

  // PM chosen on the dashboard roster (Senior PM / Admin view).
  const [selectedPM, setSelectedPM] = useState<string | null>(null);

  // Header popovers and search.
  const [bellOpen, setBellOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Modals.
  const [modal, setModal] = useState<ModalType>(null);
  const [assignProjectId, setAssignProjectId] = useState<string | null>(null);

  /** Switch to a page's list view and close every popover. */
  function goto(next: Page) {
    setPage(next);
    setProjectId(null);
    setTaskId(null);
    setClientId(null);
    setMailThread(null);
    setBellOpen(false);
    setAccountOpen(false);
    setSearchQuery('');
  }

  function openProject(id: string) {
    setPage('projects');
    setProjectId(id);
    setTaskId(null);
    setSearchQuery('');
  }

  function openTask(id: string) {
    setPage('tasks');
    setTaskId(id);
    setProjectId(null);
    setSearchQuery('');
  }

  /** Open a client from global search. */
  function openClient(id: string) {
    setClientId(id);
    setPage('clients');
    setSearchQuery('');
  }

  /** Jump to the dashboard with a specific PM's portfolio selected. */
  function showPMPortfolio(id: string) {
    setSelectedPM(id);
    goto('overview');
  }

  /** Route a clicked notification to the screen it refers to. */
  function openNotice(notice: Pick<Notice, 'type' | 'targetId'>) {
    goto('notifications');
    switch (notice.type) {
      case 'project_unassigned':
        setPage('assignments');
        setProjectId(notice.targetId);
        break;
      case 'task_assigned':
      case 'task_updated':
      case 'task_comment':
      case 'task_mention':
      case 'task_due':
        setPage('tasks');
        setTaskId(notice.targetId);
        break;
      case 'project_assigned':
        setPage('projects');
        setProjectId(notice.targetId);
        break;
      case 'payment_received':
        setPage('integrations');
        break;
      case 'email_assigned':
        setPage('inbox');
        setMailThread({ id: notice.targetId, at: Date.now() });
        break;
    }
  }

  function toggleBell() {
    setBellOpen(open => !open);
    setAccountOpen(false);
  }

  function toggleAccount() {
    setAccountOpen(open => !open);
    setBellOpen(false);
  }

  function openModal(type: Exclude<ModalType, 'assign' | null>) {
    setModal(type);
  }

  function openAssignModal(projectId: string) {
    setAssignProjectId(projectId);
    setModal('assign');
  }

  function closeModal() {
    setModal(null);
    setAssignProjectId(null);
  }

  return {
    page,
    projectId,
    taskId,
    clientId,
    mailThread,
    selectedPM,
    bellOpen,
    accountOpen,
    searchQuery,
    modal,
    assignProjectId,

    goto,
    openProject,
    openTask,
    openClient,
    openNotice,
    showPMPortfolio,
    selectPM: setSelectedPM,
    selectClient: setClientId,
    closeProject: () => setProjectId(null),
    closeTask: () => setTaskId(null),
    closeClient: () => setClientId(null),
    resetSelectedPM: () => setSelectedPM(null),
    setSearchQuery,
    toggleBell,
    toggleAccount,
    openModal,
    openAssignModal,
    closeModal,
  };
}

export type AppNavigation = ReturnType<typeof useAppNavigation>;

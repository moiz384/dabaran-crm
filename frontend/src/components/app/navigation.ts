import {
  BarChart3,
  CalendarDays,
  FolderKanban,
  Inbox,
  LayoutDashboard,
  ListTodo,
  UsersRound,
} from 'lucide-react';

/** Every screen the app can show. There is no URL routing yet — this is in-memory state. */
export type Page =
  | 'overview'
  | 'projects'
  | 'tasks'
  | 'inbox'
  | 'clients'
  | 'calendar'
  | 'reports'
  | 'notifications'
  | 'assignments'
  | 'settings'
  | 'integrations'
  | 'people'
  | 'roles'
  | 'audit';

/** Which modal (if any) is open on top of the current page. */
export type ModalType = 'project' | 'task' | 'client' | 'assign' | null;

/** "Workspace" section of the sidebar. Admin-only links are added in Sidebar.tsx. */
export const MAIN_NAV = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'tasks', label: 'My Tasks', icon: ListTodo },
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'clients', label: 'Clients', icon: UsersRound },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
] as const satisfies readonly { id: Page; label: string; icon: unknown }[];

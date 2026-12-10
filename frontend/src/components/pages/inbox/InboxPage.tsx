import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FolderKanban,
  Inbox,
  Mail,
  Mails,
  MessageSquare,
  Paperclip,
  PenSquare,
  Search,
  Send,
  ShieldAlert,
  Star,
  Trash2,
} from 'lucide-react';
import {
  addressLabel,
  inFolder,
  isBinned,
  MAIL_FOLDERS,
  type MailFolder,
  type ComposeInput,
  type CRMState,
  type EmailAttachment,
  type InboxResponse,
  type ReplyInput,
  type ThreadAction,
  type ThreadResponse,
  type ThreadSummary,
} from '@dabaran/shared';
import { DEMO_MODE } from '@/lib/config';
import type { CRMController } from '@/lib/useCRM';
import { projectTitle } from '@/lib/selectors';
import { Card, PageHeading } from '@/components/ui';
import { ComposeModal } from './ComposeModal';
import { LinkThreadModal } from './LinkThreadModal';
import { listTime, threadLabel } from './inboxFormat';
import type { CrmActions } from './AnalysisPanel';
import { ThreadView } from './ThreadView';
import styles from '@/styles/CRM.module.css';

type InboxActions = CRMController['inbox'];

/**
 * The selected folder: a mail folder (inbox, sent, spam…), conversations not linked to a
 * project yet, or one project ("project:<id>").
 */
type Folder = MailFolder | 'unassigned' | `project:${string}`;
const UNASSIGNED = 'unassigned';
const projectFolder = (id: string): Folder => `project:${id}`;
const folderProjectId = (f: Folder) => (f.startsWith('project:') ? f.slice(8) : null);

const FOLDER_ICON: Record<MailFolder, typeof Inbox> = {
  inbox: Inbox,
  starred: Star,
  sent: Send,
  spam: ShieldAlert,
  trash: Trash2,
  all: Mails,
};

/** Wide enough to show the list and a conversation side by side. */
const SIDE_BY_SIDE = '(min-width: 1201px)';

const newestFirst = (a: ThreadSummary, b: ThreadSummary) =>
  b.lastMessageAt.localeCompare(a.lastMessageAt);

/**
 * Shared inbox (Figma W24–W26): project folders, conversations, and the open conversation
 * with its reply box. Mail comes from the connected Google Workspace mailboxes.
 */
export function InboxPage({
  state,
  inbox,
  crm,
}: {
  state: CRMState;
  inbox: InboxActions;
  crm: CrmActions;
}) {
  const [data, setData] = useState<InboxResponse | null>(null);
  const [folder, setFolder] = useState<Folder>('inbox');
  const [folderQuery, setFolderQuery] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<ThreadResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [composing, setComposing] = useState(false);
  const [checking, setChecking] = useState(false);
  /** Conversations imported so far during a first import, else null. */
  const [imported, setImported] = useState<number | null>(null);
  // Ignore slow responses for a conversation the user has already clicked away from.
  const latestRequest = useRef<string | null>(null);

  const threads = useMemo(() => data?.threads ?? [], [data]);
  const mailboxes = useMemo(() => data?.mailboxes ?? [], [data]);

  /** Put a changed conversation back into the list, newest first. */
  const mergeThread = useCallback((thread: ThreadSummary) => {
    setData(
      d =>
        d && {
          ...d,
          threads: [thread, ...d.threads.filter(t => t.id !== thread.id)].sort(newestFirst),
        },
    );
  }, []);

  const openThread = useCallback(
    async (id: string) => {
      latestRequest.current = id;
      setSelectedId(id);
      const result = await inbox.loadThread(id);
      if (latestRequest.current !== id) return;
      if (!result) {
        setSelectedId(null); // the error is in the banner
        return;
      }
      setOpen(result);
      if (result.thread.unread) {
        void inbox.markRead(id);
        mergeThread({ ...result.thread, unread: false });
      }
    },
    [inbox, mergeThread],
  );

  useEffect(() => {
    let live = true;
    void inbox.load().then(async result => {
      if (!live) return;
      setData(result);
      // On wide screens, open the newest conversation straight away (Figma W24).
      const first = result?.threads.find(t => inFolder(t, 'inbox'));
      if (first && window.matchMedia(SIDE_BY_SIDE).matches) void openThread(first.id);
      if (DEMO_MODE || !result) return;
      // Then bring in new mail from Gmail. The first time, this imports the person's own
      // mailbox in rounds while the Inbox stays open, refreshing the list after each round.
      setChecking(true);
      let failures = 0;
      while (live) {
        const round = await inbox.refresh();
        if (!live) return;
        if (!round) {
          if (++failures > 2) break;
          await new Promise(r => setTimeout(r, 3_000));
          continue;
        }
        failures = 0;
        setImported(round.importing ? round.importedThreads : null);
        const fresh = await inbox.load();
        if (live && fresh) setData(fresh);
        if (!round.remaining) break;
      }
      if (live) {
        setChecking(false);
        setImported(null);
      }
    });
    return () => {
      live = false;
    };
    // Load once when the page opens.
  }, []);

  /** Project folders: conversations linked to each project (not in Spam or Trash). */
  const folders = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of threads) {
      if (t.projectId && !isBinned(t)) counts.set(t.projectId, (counts.get(t.projectId) ?? 0) + 1);
    }
    const q = folderQuery.trim().toLowerCase();
    return state.projects
      .filter(p => counts.has(p.id))
      .map(p => ({ id: p.id, name: projectTitle(state, p), count: counts.get(p.id) ?? 0 }))
      .filter(f => !q || f.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [state, threads, folderQuery]);

  const inSelected = useCallback(
    (t: ThreadSummary) => {
      const project = folderProjectId(folder);
      if (project) return t.projectId === project && !isBinned(t);
      if (folder === UNASSIGNED) return !t.projectId && !t.clientId && inFolder(t, 'all');
      return inFolder(t, folder as MailFolder);
    },
    [folder],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return threads
      .filter(inSelected)
      .filter(
        t =>
          !q ||
          [t.subject, t.snippet, t.from.name, t.from.email, threadLabel(state, t)].some(v =>
            v.toLowerCase().includes(q),
          ),
      );
  }, [state, threads, inSelected, query]);

  /** Gmail shows unread counts on its folders; Spam shows how many are in it. */
  const mailCount = (f: MailFolder) =>
    f === 'spam'
      ? threads.filter(t => inFolder(t, 'spam')).length
      : threads.filter(t => t.unread && inFolder(t, f)).length;
  const unassignedCount = threads.filter(
    t => !t.projectId && !t.clientId && inFolder(t, 'all'),
  ).length;
  const folderTitle = folderProjectId(folder)
    ? (folders.find(f => projectFolder(f.id) === folder)?.name ?? 'Project')
    : folder === UNASSIGNED
      ? 'Unassigned'
      : (MAIL_FOLDERS.find(f => f.id === folder)?.label ?? 'Conversations');
  const canCompose = Boolean(
    data?.sendingEnabled && mailboxes.some(m => m.canSend && m.status === 'connected'),
  );
  const connected = mailboxes.filter(m => m.status === 'connected');
  const ours = useMemo(() => new Set(mailboxes.map(m => m.address.toLowerCase())), [mailboxes]);

  /** The other party, like Gmail: when we sent the latest message, show who it went to. */
  const whoLabel = (t: ThreadSummary) => {
    if (!ours.has(t.from.email.toLowerCase())) return addressLabel(t.from);
    const others = t.participants.filter(p => !ours.has(p.email.toLowerCase()));
    return others.length
      ? `To ${others.slice(0, 2).map(addressLabel).join(', ')}`
      : addressLabel(t.from);
  };

  const reply = async (input: ReplyInput, fromAddress: string) => {
    if (!open) return false;
    const result = await inbox.reply(open.thread.id, input, fromAddress);
    if (!result) return false;
    setOpen(result);
    mergeThread(result.thread);
    return true;
  };

  const compose = async (input: ComposeInput, fromAddress: string) => {
    const result = await inbox.compose(input, fromAddress);
    if (!result) return false;
    mergeThread(result.thread);
    latestRequest.current = result.thread.id;
    setSelectedId(result.thread.id);
    setOpen(result);
    return true;
  };

  /**
   * Archive, delete, spam… Like Gmail, when the conversation leaves the folder you're looking
   * at (or is marked unread), you go back to the list.
   */
  const runAction = async (action: ThreadAction) => {
    if (!open) return;
    const result = await inbox.action(open.thread.id, action);
    if (!result) return;
    mergeThread(result.thread);
    if (action === 'unread' || !inSelected(result.thread)) {
      latestRequest.current = null;
      setSelectedId(null);
      setOpen(null);
    } else {
      setOpen(result);
    }
  };

  /** Saves an attachment with its own file name. */
  const download = async (attachment: EmailAttachment) => {
    const blob = await inbox.attachment(attachment.id);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = attachment.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const link = async (projectId: string | null) => {
    if (!open) return;
    const project = projectId ? state.projects.find(p => p.id === projectId) : undefined;
    const result = await inbox.link(
      open.thread.id,
      projectId,
      project ? projectTitle(state, project) : 'the new project',
    );
    if (!result) return;
    setOpen(result);
    mergeThread(result.thread);
    setLinking(false);
  };

  const folderButton = (
    id: Folder,
    name: string,
    count: number,
    icon = <FolderKanban size={16} />,
  ) => (
    <button
      type="button"
      key={id}
      className={`${styles.folderItem} ${folder === id ? styles.folderSelected : ''}`}
      aria-current={folder === id}
      onClick={() => setFolder(id)}
    >
      {icon}
      <span className={styles.folderName}>{name}</span>
      {count > 0 && <small className={styles.folderCount}>{count}</small>}
    </button>
  );

  return (
    <>
      <PageHeading
        title="Shared inbox"
        sub="Read and reply to Google Workspace email from the CRM, grouped by client and project."
      />
      <div className={`${styles.inboxGrid} ${selectedId ? styles.inboxHasOpen : ''}`}>
        {/* ── Folders ── */}
        <Card className={styles.inboxFolders}>
          <nav className={styles.folderList} aria-label="Inbox folders">
            <h2 className={styles.folderSection}>Mail</h2>
            {MAIL_FOLDERS.map(f => {
              const Icon = FOLDER_ICON[f.id];
              return folderButton(f.id, f.label, mailCount(f.id), <Icon size={16} />);
            })}
            <h2 className={styles.folderSection}>Projects</h2>
            <div className={styles.fieldSearch}>
              <Search size={15} />
              <input
                value={folderQuery}
                onChange={e => setFolderQuery(e.target.value)}
                placeholder="Find a project"
                aria-label="Find a project"
              />
            </div>
            {folderButton(UNASSIGNED, 'Unassigned', unassignedCount, <Inbox size={16} />)}
            {folders.map(f => folderButton(projectFolder(f.id), f.name, f.count))}
          </nav>
          <p className={styles.folderFoot} title={connected.map(m => m.address).join('\n')}>
            {data
              ? connected.length
                ? `${connected.length} mailbox${connected.length === 1 ? '' : 'es'} connected`
                : 'No mailboxes connected yet'
              : ''}
          </p>
        </Card>

        {/* ── Conversations ── */}
        <Card className={styles.inboxThread}>
          <div className={styles.inboxColumnHead}>
            <h2>
              {folderTitle}
              {checking && imported === null && (
                <small className={styles.checkingMail}> Checking for new mail…</small>
              )}
            </h2>
            {canCompose && (
              <button type="button" className={styles.textLink} onClick={() => setComposing(true)}>
                <PenSquare size={14} /> New email
              </button>
            )}
          </div>
          {imported !== null && (
            <p className={styles.noteBox}>
              Importing your mail from Gmail (the last year)… {imported.toLocaleString('en-US')}{' '}
              conversations so far. It carries on in the background if you leave this page.
            </p>
          )}
          <div className={styles.fieldSearch}>
            <Search size={15} />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search messages"
              aria-label="Search messages"
            />
          </div>
          <div className={styles.threadList}>
            {visible.map(t => (
              <button
                type="button"
                key={t.id}
                className={`${styles.threadItem} ${selectedId === t.id ? styles.threadSelected : ''} ${t.unread ? styles.threadUnread : ''}`}
                aria-current={selectedId === t.id}
                onClick={() => void openThread(t.id)}
              >
                <span className={styles.threadTop}>
                  <span
                    className={
                      t.projectId || t.clientId ? styles.threadProject : styles.threadUnassigned
                    }
                  >
                    {threadLabel(state, t)}
                  </span>
                  <small>{listTime(t.lastMessageAt)}</small>
                </span>
                <span className={styles.threadFrom}>
                  {whoLabel(t)}
                  {t.messageCount > 1 && <small> ({t.messageCount})</small>}
                </span>
                <span className={styles.threadSubject}>
                  {t.unread && <i className={styles.unreadDot} aria-label="Unread" />}
                  {t.subject}
                  {t.hasAttachments && <Paperclip size={12} aria-label="Has attachments" />}
                </span>
                <span className={styles.threadSnippet}>{t.snippet}</span>
              </button>
            ))}
            {data && !visible.length && (
              <div className={styles.mailEmpty}>
                <Mail size={27} />
                <strong>
                  {!threads.length
                    ? connected.length
                      ? 'No conversations yet'
                      : 'No connected mailboxes'
                    : 'Nothing here'}
                </strong>
                <p>
                  {!threads.length
                    ? connected.length
                      ? 'Email appears here as the connected mailboxes sync.'
                      : 'Email appears here once an Admin connects the Google Workspace mailboxes.'
                    : 'Try another folder or search.'}
                </p>
              </div>
            )}
            {!data && <p className={styles.tableNote}>Loading conversations…</p>}
          </div>
        </Card>

        {/* ── Open conversation ── */}
        <Card className={styles.inboxView}>
          {open && open.thread.id === selectedId ? (
            <ThreadView
              state={state}
              open={open}
              mailboxes={mailboxes}
              sendingEnabled={data?.sendingEnabled ?? false}
              onBack={() => {
                latestRequest.current = null;
                setSelectedId(null);
              }}
              onLink={() => setLinking(true)}
              onReply={reply}
              onDownload={download}
              loadImage={inbox.inlineImage}
              onAction={runAction}
              analysis={{ load: inbox.analysis, analyse: inbox.analyse }}
              crm={crm}
              onLinkProject={link}
            />
          ) : (
            <div className={styles.mailEmpty}>
              <MessageSquare size={27} />
              <strong>{selectedId ? 'Opening conversation…' : 'Select a conversation'}</strong>
              <p>Messages, project linking and replies appear here.</p>
            </div>
          )}
        </Card>
      </div>

      {linking && open && (
        <LinkThreadModal
          state={state}
          thread={open.thread}
          mailboxes={mailboxes}
          onClose={() => setLinking(false)}
          onLink={link}
        />
      )}
      {composing && (
        <ComposeModal
          state={state}
          mailboxes={mailboxes}
          defaultProjectId={folderProjectId(folder)}
          onClose={() => setComposing(false)}
          onSend={compose}
        />
      )}
    </>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FolderKanban,
  FolderX,
  Inbox,
  Mail,
  Mails,
  MessageSquare,
  PenSquare,
  Search,
  Send,
  ShieldAlert,
  Star,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  inFolder,
  isBinned,
  MAIL_FOLDERS,
  type ComposeInput,
  type CRMState,
  type MailFolder,
  type Member,
  type ThreadAction,
  type ThreadSummary,
} from '@dabaran/shared';
import { DEMO_MODE } from '@/lib/config';
import type { CRMController } from '@/lib/useCRM';
import { projectTitle } from '@/lib/selectors';
import { Card, PageHeading } from '@/components/ui';
import { ComposeModal } from './ComposeModal';
import { LinkThreadModal } from './LinkThreadModal';
import { threadLabel, whoLabel } from './inboxFormat';
import { ThreadRow } from './ThreadRow';
import { ThreadView } from './ThreadView';
import { TagDot } from './TriageBar';
import { useConversation, useMailList } from './useConversation';
import styles from '@/styles/CRM.module.css';

type InboxActions = CRMController['inbox'];

/**
 * The selected folder: a mail folder (inbox, sent, spam…), conversations assigned to you,
 * conversations not linked to a project yet, one project ("project:<id>") or one tag
 * ("tag:<id>").
 */
type Folder = MailFolder | 'assigned' | 'unlinked' | `project:${string}` | `tag:${string}`;
const projectFolder = (id: string): Folder => `project:${id}`;
const tagFolder = (id: string): Folder => `tag:${id}`;
const folderProjectId = (f: Folder) => (f.startsWith('project:') ? f.slice(8) : null);
const folderTagId = (f: Folder) => (f.startsWith('tag:') ? f.slice(4) : null);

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

const isLinked = (t: ThreadSummary) => Boolean(t.projectId || t.clientId);

/**
 * Shared inbox (Figma W24–W26): mail folders, "Assigned to me", project and tag folders, the
 * conversations, and the open conversation with its reply box. Mail comes from the connected
 * Google Workspace mailboxes.
 */
export function InboxPage({
  state,
  actor,
  inbox,
  openThreadId,
}: {
  state: CRMState;
  actor: Member;
  inbox: InboxActions;
  /** Open this conversation first (from an "Email assigned to you" notification). */
  openThreadId?: string | null;
}) {
  const list = useMailList();
  const { data, setData } = list;
  const conv = useConversation(state, inbox, list);
  const { open, selectedId, openThread } = conv;
  const [folder, setFolder] = useState<Folder>(openThreadId ? 'assigned' : 'inbox');
  const [folderQuery, setFolderQuery] = useState('');
  const [query, setQuery] = useState('');
  const [linking, setLinking] = useState(false);
  const [composing, setComposing] = useState(false);
  const [checking, setChecking] = useState(false);
  /** Conversations imported so far during a first import, else null. */
  const [imported, setImported] = useState<number | null>(null);

  const threads = useMemo(() => data?.threads ?? [], [data]);
  const mailboxes = useMemo(() => data?.mailboxes ?? [], [data]);
  const tags = useMemo(() => data?.tags ?? [], [data]);

  useEffect(() => {
    let live = true;
    void inbox.load().then(async result => {
      if (!live) return;
      setData(result);
      if (openThreadId) {
        void openThread(openThreadId);
      } else {
        // On wide screens, open the newest conversation straight away (Figma W24).
        const first = result?.threads.find(t => inFolder(t, 'inbox'));
        if (first && window.matchMedia(SIDE_BY_SIDE).matches) void openThread(first.id);
      }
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
      const tag = folderTagId(folder);
      if (tag) return t.tagIds.includes(tag) && !isBinned(t);
      if (folder === 'assigned') return t.assignedTo === actor.id && !isBinned(t);
      if (folder === 'unlinked') return !isLinked(t) && inFolder(t, 'all');
      return inFolder(t, folder as MailFolder);
    },
    [folder, actor.id],
  );

  const ours = useMemo(() => new Set(mailboxes.map(m => m.address.toLowerCase())), [mailboxes]);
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
  const countWhere = (test: (t: ThreadSummary) => boolean) =>
    threads.filter(t => test(t) && !isBinned(t)).length;
  const folderTitle = folderProjectId(folder)
    ? (folders.find(f => projectFolder(f.id) === folder)?.name ?? 'Project')
    : folderTagId(folder)
      ? (tags.find(t => tagFolder(t.id) === folder)?.name ?? 'Tag')
      : folder === 'assigned'
        ? 'Assigned to me'
        : folder === 'unlinked'
          ? 'No project'
          : (MAIL_FOLDERS.find(f => f.id === folder)?.label ?? 'Conversations');
  const canCompose = Boolean(
    data?.sendingEnabled && mailboxes.some(m => m.canSend && m.status === 'connected'),
  );
  const connected = mailboxes.filter(m => m.status === 'connected');

  const compose = async (input: ComposeInput, fromAddress: string) => {
    const result = await inbox.compose(input, fromAddress);
    if (!result) return false;
    conv.select(result);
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
    conv.show(result);
    if (action === 'unread' || !inSelected(result.thread)) conv.close();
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
        sub="Read and reply to Google Workspace email, link it to projects, and assign and tag it for the team."
      />
      <div className={`${styles.inboxGrid} ${selectedId ? styles.inboxHasOpen : ''}`}>
        {/* ── Folders ── */}
        <Card className={styles.inboxFolders}>
          <nav className={styles.folderList} aria-label="Inbox folders">
            <h2 className={styles.folderSection}>Mail</h2>
            {MAIL_FOLDERS.flatMap(f => {
              const Icon = FOLDER_ICON[f.id];
              const button = folderButton(f.id, f.label, mailCount(f.id), <Icon size={16} />);
              return f.id === 'inbox'
                ? [
                    button,
                    folderButton(
                      'assigned',
                      'Assigned to me',
                      countWhere(t => t.assignedTo === actor.id),
                      <UserCheck size={16} />,
                    ),
                  ]
                : [button];
            })}
            {tags.length > 0 && <h2 className={styles.folderSection}>Tags</h2>}
            {tags.map(t =>
              folderButton(
                tagFolder(t.id),
                t.name,
                countWhere(x => x.tagIds.includes(t.id)),
                <TagDot color={t.color} />,
              ),
            )}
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
            {folderButton(
              'unlinked',
              'No project',
              threads.filter(t => !isLinked(t) && inFolder(t, 'all')).length,
              <FolderX size={16} />,
            )}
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
              <ThreadRow
                key={t.id}
                state={state}
                thread={t}
                who={whoLabel(t, ours)}
                tags={tags}
                selected={selectedId === t.id}
                actorId={actor.id}
                onOpen={() => void openThread(t.id)}
              />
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
                    : folder === 'assigned'
                      ? 'Conversations a colleague gives you appear here.'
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
              actor={actor}
              open={open}
              mailboxes={mailboxes}
              sendingEnabled={data?.sendingEnabled ?? false}
              onBack={conv.close}
              onLink={() => setLinking(true)}
              onReply={conv.reply}
              onDownload={conv.download}
              loadImage={inbox.inlineImage}
              onAction={runAction}
              triage={{
                tags,
                onAssign: conv.assign,
                onTag: conv.tag,
                onCreateTag: conv.createTag,
                onDeleteTag: conv.deleteTag,
              }}
            />
          ) : (
            <div className={styles.mailEmpty}>
              <MessageSquare size={27} />
              <strong>{selectedId ? 'Opening conversation…' : 'Select a conversation'}</strong>
              <p>Messages, project linking, assignment, tags and replies appear here.</p>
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
          onLink={async projectId => {
            if (await conv.link(projectId)) setLinking(false);
          }}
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

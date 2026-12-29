import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  FolderKanban,
  FolderOpen,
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
  Users,
} from 'lucide-react';
import {
  emailDomain,
  inFolder,
  isBinned,
  MAIL_FOLDERS,
  type ComposeInput,
  type CRMState,
  type Mailbox,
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
 * conversations you're on in anyone's mailbox ("involved"), every project's conversations
 * ("projects"), conversations not linked to a project yet, one project ("project:<id>") or
 * one tag ("tag:<id>").
 */
type Folder =
  | MailFolder
  | 'assigned'
  | 'involved'
  | 'projects'
  | 'unlinked'
  | `project:${string}`
  | `tag:${string}`;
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

/** How often an open Inbox checks for new mail. */
const INBOX_REFRESH_MS = 60_000;

/** Wide enough to show the list and a conversation side by side. */
const SIDE_BY_SIDE = '(min-width: 1201px)';

const isLinked = (t: ThreadSummary) => Boolean(t.projectId || t.clientId);

const SPECIAL_FOLDER_TITLE: Partial<Record<Folder, string>> = {
  assigned: 'Assigned to me',
  involved: "Emails I'm on",
  projects: 'All project emails',
  unlinked: 'No project',
};

/** Your own Gmail (or an account linked to yours) is in the CRM. */
const hasOwnMailbox = (mailboxes: Mailbox[]) =>
  mailboxes.some(m => m.canRead && m.kind === 'personal');

/** The account picked in the Inbox ("all", or a mailbox id), remembered on this browser. */
const ACCOUNT_KEY = 'dabaran-crm-inbox-account';
const ALL_ACCOUNTS = 'all';

/**
 * The mailboxes you can read, for the account switch: your own (including accounts linked to
 * yours, e.g. your kinetic-flow.com address) first, then shared ones.
 */
const readableAccounts = (mailboxes: Mailbox[]) =>
  mailboxes
    .filter(m => m.canRead)
    .sort(
      (a, b) =>
        Number(a.kind === 'shared') - Number(b.kind === 'shared') ||
        a.address.localeCompare(b.address),
    );

/** Short name for an account on a list row: its domain when that tells them apart. */
function accountLabel(box: Mailbox, accounts: Mailbox[]) {
  const domain = emailDomain(box.address);
  const unique = accounts.filter(a => emailDomain(a.address) === domain).length === 1;
  return unique ? domain : box.address;
}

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
  const { open, selectedId, openThread, reloadOpen } = conv;
  const [folder, setFolder] = useState<Folder>(openThreadId ? 'assigned' : 'inbox');
  const [folderQuery, setFolderQuery] = useState('');
  const [query, setQuery] = useState('');
  const [linking, setLinking] = useState(false);
  const [composing, setComposing] = useState(false);
  const [checking, setChecking] = useState(false);
  /** Conversations imported so far during a first import, else null. */
  const [imported, setImported] = useState<number | null>(null);

  const mailboxes = useMemo(() => data?.mailboxes ?? [], [data]);
  // With more than one account (e.g. dabaran.com and kinetic-flow.com), see one at a time or all.
  const accounts = useMemo(() => readableAccounts(mailboxes), [mailboxes]);
  const [accountChoice, setAccountChoice] = useState(() =>
    typeof localStorage === 'undefined'
      ? ALL_ACCOUNTS
      : (localStorage.getItem(ACCOUNT_KEY) ?? ALL_ACCOUNTS),
  );
  const switchable = accounts.length > 1;
  const account =
    switchable && accounts.some(a => a.id === accountChoice) ? accountChoice : ALL_ACCOUNTS;
  const chooseAccount = (id: string) => {
    setAccountChoice(id);
    try {
      localStorage.setItem(ACCOUNT_KEY, id);
    } catch {}
  };
  const allThreads = useMemo(() => data?.threads ?? [], [data]);
  const threads = useMemo(
    () =>
      account === ALL_ACCOUNTS
        ? allThreads
        : allThreads.filter(t => t.mailboxIds.includes(account)),
    [allThreads, account],
  );
  /** On each row in "All accounts": which of your accounts it came to. */
  const rowAccount = (t: ThreadSummary) => {
    if (!switchable || account !== ALL_ACCOUNTS) return undefined;
    const box = accounts.find(a => t.mailboxIds.includes(a.id));
    return box ? accountLabel(box, accounts) : undefined;
  };
  const tags = useMemo(() => data?.tags ?? [], [data]);

  useEffect(() => {
    let live = true;
    void inbox.load().then(async result => {
      if (!live) return;
      setData(result);
      if (openThreadId) {
        void openThread(openThreadId);
      } else {
        // Without Gmail of your own in the CRM (e.g. a director's, kept out), start with the
        // conversations you're on instead of an Inbox that's always empty.
        const own = hasOwnMailbox(result?.mailboxes ?? []);
        if (result && !own) setFolder('involved');
        // On wide screens, open the newest conversation straight away (Figma W24).
        const first = result?.threads.find(t =>
          own ? inFolder(t, 'inbox') : t.involved && !isBinned(t),
        );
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

  // Auto-refresh: while the Inbox is open and visible, check for new mail every minute (after
  // the first import above has finished) and update the list, and the open conversation if a
  // new message arrived in it. Quiet: a missed round just waits for the next one.
  const busyImporting = useRef(true);
  useEffect(() => {
    busyImporting.current = checking;
  }, [checking]);
  // The timer reads the latest values through a ref, so re-renders don't restart it.
  const latest = useRef({ inbox, reloadOpen, open });
  useEffect(() => {
    latest.current = { inbox, reloadOpen, open };
  });
  useEffect(() => {
    let live = true;
    let busy = false;
    let checkedAt = Date.now();
    const timer = setInterval(async () => {
      if (busy || busyImporting.current || document.visibilityState !== 'visible') return;
      if (Date.now() - checkedAt < INBOX_REFRESH_MS) return;
      busy = true;
      try {
        const { inbox: actions } = latest.current;
        if (!DEMO_MODE) await actions.refresh();
        const fresh = live ? await actions.reload() : null;
        checkedAt = Date.now();
        if (!live || !fresh) return;
        setData(fresh);
        const shown = latest.current.open?.thread;
        const now = shown && fresh.threads.find(t => t.id === shown.id);
        if (now && now.lastMessageAt !== shown.lastMessageAt)
          void latest.current.reloadOpen(now.id);
      } finally {
        busy = false;
      }
    }, 5_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [setData]);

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
      if (folder === 'involved') return t.involved && !isBinned(t);
      if (folder === 'projects') return isLinked(t) && !isBinned(t);
      if (folder === 'unlinked') return !isLinked(t) && inFolder(t, 'all');
      return inFolder(t, folder as MailFolder);
    },
    [folder, actor.id],
  );

  // Your addresses, so a row you sent reads "To …" (yours too when your Gmail isn't imported).
  const ours = useMemo(
    () =>
      new Set(
        [...mailboxes.map(m => m.address), actor.email ?? '']
          .map(a => a.toLowerCase())
          .filter(Boolean),
      ),
    [mailboxes, actor.email],
  );
  /** No Gmail of your own in the CRM (kept out by an Admin, or not connected yet). */
  const noOwnMail = Boolean(data) && !hasOwnMailbox(mailboxes);
  /** No mailbox at all: the mail folders (Inbox, Sent…) would always be empty. */
  const noMailFolders = Boolean(data) && !mailboxes.some(m => m.canRead);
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
      : (SPECIAL_FOLDER_TITLE[folder] ??
        MAIL_FOLDERS.find(f => f.id === folder)?.label ??
        'Conversations');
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
            {switchable && (
              <>
                <h2 className={styles.folderSection}>Accounts</h2>
                {[{ id: ALL_ACCOUNTS, address: 'All accounts' }, ...accounts].map(a => {
                  const unread = allThreads.filter(
                    t =>
                      t.unread &&
                      inFolder(t, 'inbox') &&
                      (a.id === ALL_ACCOUNTS || t.mailboxIds.includes(a.id)),
                  ).length;
                  return (
                    <button
                      type="button"
                      key={a.id}
                      className={`${styles.folderItem} ${account === a.id ? styles.folderSelected : ''}`}
                      aria-pressed={account === a.id}
                      title={a.address}
                      onClick={() => chooseAccount(a.id)}
                    >
                      {a.id === ALL_ACCOUNTS ? <Mails size={16} /> : <AtSign size={16} />}
                      <span className={styles.folderName}>{a.address}</span>
                      {unread > 0 && <small className={styles.folderCount}>{unread}</small>}
                    </button>
                  );
                })}
              </>
            )}
            <h2 className={styles.folderSection}>Mail</h2>
            {noOwnMail &&
              folderButton(
                'involved',
                "Emails I'm on",
                countWhere(t => t.involved),
                <Users size={16} />,
              )}
            {noMailFolders &&
              folderButton(
                'assigned',
                'Assigned to me',
                countWhere(t => t.assignedTo === actor.id),
                <UserCheck size={16} />,
              )}
            {!noMailFolders &&
              MAIL_FOLDERS.flatMap(f => {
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
              'projects',
              'All project emails',
              countWhere(isLinked),
              <FolderOpen size={16} />,
            )}
            {!noMailFolders &&
              folderButton(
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
          {noOwnMail && (folder === 'involved' || folder === 'assigned') && (
            <p className={styles.noteBox}>
              Your own Gmail isn&apos;t brought into the CRM. Here you see every conversation
              you&apos;re on (sent, To, Cc or Bcc) in colleagues&apos; mailboxes, all project
              emails, and anything assigned to you.
            </p>
          )}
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
                account={rowAccount(t)}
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
                  {!threads.length && !noOwnMail
                    ? connected.length
                      ? 'No conversations yet'
                      : 'No connected mailboxes'
                    : 'Nothing here'}
                </strong>
                <p>
                  {folder === 'involved'
                    ? "Conversations you send or are copied on appear here once they're in a colleague's mailbox in the CRM."
                    : folder === 'assigned'
                      ? 'Conversations a colleague gives you appear here.'
                      : !threads.length && !noOwnMail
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
          defaultMailboxId={account === ALL_ACCOUNTS ? null : account}
          defaultProjectId={folderProjectId(folder)}
          onClose={() => setComposing(false)}
          onSend={compose}
        />
      )}
    </>
  );
}

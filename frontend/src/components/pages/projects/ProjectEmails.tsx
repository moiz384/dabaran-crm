import { useEffect, useMemo, useState } from 'react';
import { Mail, MessageSquare, PenSquare, Search } from 'lucide-react';
import type {
  ComposeInput,
  CRMState,
  Member,
  Project,
  ThreadAction,
  ThreadSummary,
} from '@dabaran/shared';
import type { CRMController } from '@/lib/useCRM';
import { CardHeader } from '@/components/ui';
import { ComposeModal } from '@/components/pages/inbox/ComposeModal';
import { LinkThreadModal } from '@/components/pages/inbox/LinkThreadModal';
import { whoLabel } from '@/components/pages/inbox/inboxFormat';
import { ThreadRow } from '@/components/pages/inbox/ThreadRow';
import { ThreadView } from '@/components/pages/inbox/ThreadView';
import { useConversation, useMailList } from '@/components/pages/inbox/useConversation';
import styles from '@/styles/CRM.module.css';

/**
 * Every email conversation linked to the project, for everyone on the team: read, reply, assign
 * and tag here without going to the Inbox. Conversations are linked from the Inbox (or sent from
 * here, which links them straight away).
 */
export function ProjectEmails({
  state,
  actor,
  project,
  inbox,
}: {
  state: CRMState;
  actor: Member;
  project: Project;
  inbox: CRMController['inbox'];
}) {
  const list = useMailList();
  const { data, setData } = list;
  // Moved to another project or unlinked: it leaves this list.
  const conv = useConversation(state, inbox, list, t => t.projectId === project.id);
  const { open, selectedId } = conv;
  const [query, setQuery] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [linking, setLinking] = useState(false);
  const [composing, setComposing] = useState(false);

  useEffect(() => {
    let live = true;
    setData(null);
    conv.close();
    void inbox.projectEmails(project.id).then(result => {
      if (live) setData(result);
    });
    return () => {
      live = false;
    };
    // Reload when another project is opened.
  }, [project.id]);

  const threads = useMemo(() => data?.threads ?? [], [data]);
  const tags = useMemo(() => data?.tags ?? [], [data]);
  const mailboxes = useMemo(() => data?.mailboxes ?? [], [data]);
  const ours = useMemo(() => new Set(mailboxes.map(m => m.address.toLowerCase())), [mailboxes]);
  const usedTags = tags.filter(t => threads.some(x => x.tagIds.includes(t.id)));

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return threads.filter(
      (t: ThreadSummary) =>
        (!tagFilter || t.tagIds.includes(tagFilter)) &&
        (!q ||
          [t.subject, t.snippet, t.from.name, t.from.email].some(v => v.toLowerCase().includes(q))),
    );
  }, [threads, query, tagFilter]);

  const canCompose = Boolean(
    data?.sendingEnabled && mailboxes.some(m => m.canSend && m.status === 'connected'),
  );
  const messageCount = threads.reduce((n, t) => n + t.messageCount, 0);

  const compose = async (input: ComposeInput, fromAddress: string) => {
    const result = await inbox.compose(input, fromAddress);
    if (!result) return false;
    conv.select(result);
    return true;
  };

  /** Gmail actions on your own copy; it stays on the project page either way. */
  const runAction = async (action: ThreadAction) => {
    if (!open) return;
    const result = await inbox.action(open.thread.id, action);
    if (!result) return;
    conv.show(result);
    if (action === 'unread') conv.close();
  };

  return (
    <section
      className={`${styles.card} ${styles.projectMail}`}
      aria-labelledby="project-mail-title"
    >
      <CardHeader>
        <div>
          <h2 id="project-mail-title">Emails</h2>
          <span>
            {data
              ? threads.length
                ? `${threads.length} conversation${threads.length === 1 ? '' : 's'} · ${messageCount} email${messageCount === 1 ? '' : 's'}, visible to the whole team`
                : 'Link conversations from the Inbox to keep them here for the team'
              : 'Loading…'}
          </span>
        </div>
        {canCompose && (
          <button type="button" className={styles.textLink} onClick={() => setComposing(true)}>
            <PenSquare size={14} /> New email
          </button>
        )}
      </CardHeader>

      {threads.length > 0 && (
        <div className={`${styles.projectMailGrid} ${selectedId ? styles.inboxHasOpen : ''}`}>
          <div className={styles.projectMailList}>
            <div className={styles.projectMailFilters}>
              <div className={styles.fieldSearch}>
                <Search size={15} />
                <input
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Search this project's email"
                  aria-label="Search this project's email"
                />
              </div>
              {usedTags.length > 0 && (
                <select
                  value={tagFilter}
                  onChange={e => setTagFilter(e.target.value)}
                  aria-label="Filter by tag"
                >
                  <option value="">All tags</option>
                  {usedTags.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              )}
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
                  showProject={false}
                  actorId={actor.id}
                  onOpen={() => void conv.openThread(t.id)}
                />
              ))}
              {!visible.length && <p className={styles.tableNote}>Nothing matches.</p>}
            </div>
          </div>
          <div className={styles.projectMailView}>
            {open && open.thread.id === selectedId ? (
              <ThreadView
                state={state}
                actor={actor}
                open={open}
                mailboxes={mailboxes}
                sendingEnabled={data?.sendingEnabled ?? false}
                onBack={conv.close}
                backLabel="Project emails"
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
                <p>Read, reply, assign and tag it here.</p>
              </div>
            )}
          </div>
        </div>
      )}
      {data && !threads.length && (
        <div className={styles.mailEmpty}>
          <Mail size={27} />
          <strong>No emails linked yet</strong>
          <p>
            In the Inbox, open a conversation and choose &ldquo;Link to project&rdquo;. Every email
            in it, and any reply, then shows here.
          </p>
        </div>
      )}

      {linking && open && (
        <LinkThreadModal
          state={state}
          thread={open.thread}
          mailboxes={mailboxes}
          onClose={() => setLinking(false)}
          onLink={async projectId => {
            if (!(await conv.link(projectId))) return;
            setLinking(false);
            if (projectId !== project.id) conv.close();
          }}
        />
      )}
      {composing && (
        <ComposeModal
          state={state}
          mailboxes={mailboxes}
          defaultProjectId={project.id}
          onClose={() => setComposing(false)}
          onSend={compose}
        />
      )}
    </section>
  );
}

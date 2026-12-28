import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CRMState,
  EmailAttachment,
  EmailTag,
  InboxResponse,
  ReplyInput,
  TagColor,
  ThreadResponse,
  ThreadSummary,
} from '@dabaran/shared';
import type { CRMController } from '@/lib/useCRM';
import { findMember, projectTitle } from '@/lib/selectors';

type InboxActions = CRMController['inbox'];

const newestFirst = (a: ThreadSummary, b: ThreadSummary) =>
  b.lastMessageAt.localeCompare(a.lastMessageAt);

/** A list of conversations with the tags, as loaded for the Inbox or a project. */
export function useMailList() {
  const [data, setData] = useState<InboxResponse | null>(null);

  /** Put a changed conversation back into the list, newest first. */
  const merge = useCallback((thread: ThreadSummary) => {
    setData(
      d =>
        d && {
          ...d,
          threads: [thread, ...d.threads.filter(t => t.id !== thread.id)].sort(newestFirst),
        },
    );
  }, []);

  const drop = useCallback((threadId: string) => {
    setData(d => d && { ...d, threads: d.threads.filter(t => t.id !== threadId) });
  }, []);

  const addTag = useCallback((tag: EmailTag) => {
    setData(d =>
      !d || d.tags.some(t => t.id === tag.id)
        ? d
        : { ...d, tags: [...d.tags, tag].sort((a, b) => a.name.localeCompare(b.name)) },
    );
  }, []);

  const removeTag = useCallback((tagId: string) => {
    setData(
      d =>
        d && {
          ...d,
          tags: d.tags.filter(t => t.id !== tagId),
          threads: d.threads.map(t =>
            t.tagIds.includes(tagId) ? { ...t, tagIds: t.tagIds.filter(id => id !== tagId) } : t,
          ),
        },
    );
  }, []);

  return { data, setData, merge, drop, addTag, removeTag };
}

export type MailList = ReturnType<typeof useMailList>;

/**
 * The open conversation and everything you can do to it (reply, link, assign, tag…), shared by
 * the Inbox and a project's Emails section. Changes are put back into `list`; a conversation
 * for which `belongs` is false (e.g. moved to another project) is taken out of it.
 */
export function useConversation(
  state: CRMState,
  inbox: InboxActions,
  list: MailList,
  belongs: (thread: ThreadSummary) => boolean = () => true,
) {
  const [open, setOpen] = useState<ThreadResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Ignore slow responses for a conversation the user has already clicked away from.
  const latestRequest = useRef<string | null>(null);
  const keep = useRef(belongs);
  useEffect(() => {
    keep.current = belongs;
  });
  const { merge, drop } = list;
  const changed = useRef((thread: ThreadSummary) =>
    keep.current(thread) ? merge(thread) : drop(thread.id),
  );

  /** Show a fresh copy (if it's still the open one) and update the list. */
  const show = useCallback((result: ThreadResponse) => {
    changed.current(result.thread);
    if (latestRequest.current === result.thread.id) setOpen(result);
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
        changed.current({ ...result.thread, unread: false });
      }
    },
    [inbox],
  );

  /** Auto-refresh: quietly reload the open conversation (e.g. a new message arrived in it). */
  const reloadOpen = useCallback(
    async (id: string) => {
      if (latestRequest.current !== id) return;
      const result = await inbox.reloadThread(id);
      if (!result || latestRequest.current !== id) return;
      setOpen(result);
      if (result.thread.unread) {
        void inbox.markRead(id);
        changed.current({ ...result.thread, unread: false });
      }
    },
    [inbox],
  );

  /** Make a conversation the open one (e.g. one just sent). */
  const select = useCallback((result: ThreadResponse) => {
    latestRequest.current = result.thread.id;
    setSelectedId(result.thread.id);
    setOpen(result);
    changed.current(result.thread);
  }, []);

  const close = useCallback(() => {
    latestRequest.current = null;
    setSelectedId(null);
    setOpen(null);
  }, []);

  const threadId = open?.thread.id;

  const reply = async (input: ReplyInput, fromAddress: string) => {
    if (!threadId) return false;
    const result = await inbox.reply(threadId, input, fromAddress);
    if (!result) return false;
    show(result);
    return true;
  };

  /** Link to a project, or unlink with null. */
  const link = async (projectId: string | null) => {
    if (!threadId) return null;
    const project = projectId ? state.projects.find(p => p.id === projectId) : undefined;
    const result = await inbox.link(
      threadId,
      projectId,
      project ? projectTitle(state, project) : 'the project',
    );
    if (result) show(result);
    return result;
  };

  const assign = async (memberId: string | null) => {
    if (!threadId) return;
    const name = findMember(state, memberId)?.name ?? 'them';
    const result = await inbox.assign(threadId, memberId, name);
    if (result) show(result);
  };

  const tag = async (tagId: string, on: boolean) => {
    if (!threadId) return;
    const result = await inbox.tag(threadId, tagId, on);
    if (result) show(result);
  };

  /** Creates the tag (or finds it by name) and puts it on the open conversation. */
  const createTag = async (name: string, color: TagColor): Promise<EmailTag | null> => {
    const created = await inbox.createTag(name, color);
    if (!created) return null;
    list.addTag(created);
    if (threadId && !open?.thread.tagIds.includes(created.id)) await tag(created.id, true);
    return created;
  };

  /** Deletes a tag everywhere. */
  const deleteTag = async (target: EmailTag) => {
    if (!(await inbox.deleteTag(target.id, target.name))) return;
    list.removeTag(target.id);
    setOpen(o =>
      o && o.thread.tagIds.includes(target.id)
        ? { ...o, thread: { ...o.thread, tagIds: o.thread.tagIds.filter(id => id !== target.id) } }
        : o,
    );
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

  return {
    open,
    selectedId,
    openThread,
    reloadOpen,
    select,
    close,
    show,
    reply,
    link,
    assign,
    tag,
    createTag,
    deleteTag,
    download,
  };
}

export type Conversation = ReturnType<typeof useConversation>;

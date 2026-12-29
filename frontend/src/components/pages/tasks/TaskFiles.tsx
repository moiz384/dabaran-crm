import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { FileText, Image as ImageIcon, Link2, Paperclip, Plus, Upload, X } from 'lucide-react';
import { SHARED_DRIVE_NAME, type CRMState, type Member, type TaskFile } from '@dabaran/shared';
import { formatDate } from '@/lib/format';
import { findMember, findProject } from '@/lib/selectors';
import type { CRMController } from '@/lib/useCRM';
import { Button } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

const size = (bytes: number | null) =>
  bytes == null
    ? ''
    : bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const icon = (f: TaskFile) =>
  f.kind === 'link' ? (
    <Link2 size={16} />
  ) : f.mimeType?.startsWith('image/') ? (
    <ImageIcon size={16} />
  ) : (
    <FileText size={16} />
  );

interface Sending {
  key: string;
  name: string;
  size: number;
  sent: number;
}

/**
 * Files and links on a task. Files are uploaded from the computer (button or drag and drop)
 * straight into the company shared drive, in this task's folder; links are for work that
 * lives elsewhere (a live guest post, a Sheet already in Drive).
 */
export function TaskFiles({
  state,
  actor,
  taskId,
  files: api,
}: {
  state: CRMState;
  actor: Member;
  taskId: string;
  files: CRMController['taskFiles'];
}) {
  const [files, setFiles] = useState<TaskFile[] | null>(null);
  const [sending, setSending] = useState<Sending[]>([]);
  const [linking, setLinking] = useState(false);
  const [url, setUrl] = useState('');
  const [linkName, setLinkName] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const task = state.tasks.find(t => t.id === taskId);
  const project = task ? findProject(state, task.projectId) : undefined;
  // Someone else may add a file: the task's history grows, so look again.
  const historyCount = state.activities.filter(a => a.taskId === taskId).length;
  // The controller is a new object on every render; only the task and its history matter.
  const listRef = useRef(api.list);
  listRef.current = api.list;
  useEffect(() => {
    let live = true;
    void listRef.current(taskId).then(list => {
      if (live && list) setFiles(list);
    });
    return () => {
      live = false;
    };
  }, [taskId, historyCount]);

  const reload = async () => {
    const list = await api.list(taskId);
    if (list) setFiles(list);
  };

  const canRemove = (f: TaskFile) =>
    f.addedBy === actor.id ||
    actor.role === 'admin' ||
    actor.role === 'senior_pm' ||
    project?.pmId === actor.id;

  async function upload(list: FileList | File[]) {
    // One at a time keeps each piece's progress clear and the server load low.
    for (const file of Array.from(list)) {
      const key = `${file.name}-${file.size}-${Date.now()}`;
      setSending(s => [...s, { key, name: file.name, size: file.size, sent: 0 }]);
      await api.upload(taskId, file, sent =>
        setSending(s => s.map(x => (x.key === key ? { ...x, sent } : x))),
      );
      setSending(s => s.filter(x => x.key !== key));
      await reload();
    }
  }

  async function addLink(e: FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    const added = await api.addLink(taskId, url.trim(), linkName.trim());
    if (!added) return;
    setUrl('');
    setLinkName('');
    setLinking(false);
    await reload();
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length) void upload(e.dataTransfer.files);
  };

  return (
    <section
      className={`${styles.taskFiles} ${dragOver ? styles.taskFilesDrop : ''}`}
      onDragOver={e => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
      aria-label="Files and links"
    >
      <header>
        <div>
          <h3>
            <Paperclip size={16} /> Files & links
          </h3>
          <small className={styles.muted}>
            Drop files here or upload them. They&apos;re saved in the &quot;{SHARED_DRIVE_NAME}
            &quot; shared drive, in this task&apos;s folder.
          </small>
        </div>
        <div className={styles.headingActions}>
          <Button secondary onClick={() => setLinking(v => !v)}>
            <Plus size={15} /> Add link
          </Button>
          <Button onClick={() => picker.current?.click()}>
            <Upload size={15} /> Upload files
          </Button>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={e => {
              if (e.target.files?.length) void upload(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      </header>

      {linking && (
        <form className={styles.taskLinkForm} onSubmit={addLink}>
          <input
            autoFocus
            required
            value={url}
            onChange={e => setUrl(e.target.value)}
            placeholder="https://… (a live post, a Google Sheet, a report)"
            aria-label="Link address"
          />
          <input
            value={linkName}
            onChange={e => setLinkName(e.target.value)}
            placeholder="Name (optional)"
            aria-label="Link name"
          />
          <button type="submit" className={styles.btnPrimary}>
            Add
          </button>
        </form>
      )}

      <ul className={styles.taskFileList}>
        {sending.map(s => (
          <li key={s.key}>
            <Upload size={16} />
            <div>
              <strong>{s.name}</strong>
              <span className={styles.uploadBar}>
                <i style={{ width: `${Math.round((s.sent / s.size) * 100)}%` }} />
              </span>
              <small>
                Uploading… {size(s.sent)} of {size(s.size)}
              </small>
            </div>
          </li>
        ))}
        {(files ?? []).map(f => (
          <li key={f.id}>
            {icon(f)}
            <div>
              <a href={f.url} target="_blank" rel="noreferrer">
                {f.name}
              </a>
              <small>
                {[
                  f.kind === 'link' ? 'Link' : size(f.sizeBytes),
                  findMember(state, f.addedBy)?.name,
                  formatDate(f.createdAt),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </div>
            {canRemove(f) && (
              <button
                type="button"
                className={styles.iconButton}
                aria-label={`Remove ${f.name}`}
                title="Remove"
                onClick={() => {
                  if (window.confirm(`Remove ${f.name} from this task?`))
                    void api.remove(f.id, f.name).then(reload);
                }}
              >
                <X size={15} />
              </button>
            )}
          </li>
        ))}
        {files && !files.length && !sending.length && (
          <li className={styles.taskFilesEmpty}>No files or links yet.</li>
        )}
      </ul>
    </section>
  );
}

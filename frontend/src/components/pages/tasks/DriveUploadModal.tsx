import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  HardDrive,
  Image as ImageIcon,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  SHARED_DRIVE_NAME,
  UPLOAD_MAX_BYTES,
  type CRMState,
  type TaskFile,
  type UploadedFile,
} from '@dabaran/shared';
import { findClient, findProject } from '@/lib/selectors';
import type { CRMController } from '@/lib/useCRM';
import { Button, Modal } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

export const fileSize = (bytes: number | null | undefined) =>
  bytes == null
    ? ''
    : bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

interface Item {
  key: string;
  file: File;
  status: 'waiting' | 'uploading' | 'done' | 'failed';
  sent: number;
  uploaded?: UploadedFile;
  error?: string;
}

let keySeq = 0;
const toItems = (files: File[]): Item[] =>
  files.map(file => ({ key: `f${++keySeq}`, file, status: 'waiting', sent: 0 }));

/**
 * "Upload to Google Drive": pick or drop several files; each is uploaded into this task's
 * folder in the "Dabaran CRM" shared drive (one at a time, with progress). Finished files show
 * their Drive link; "Add to the task" then puts them on the task. Closing without adding
 * discards them (they go to the shared drive's bin).
 */
export function DriveUploadModal({
  state,
  taskId,
  initialFiles = [],
  files: api,
  onClose,
}: {
  state: CRMState;
  taskId: string;
  /** Files already chosen (dropped on the task, or picked while creating it). */
  initialFiles?: File[];
  files: CRMController['taskFiles'];
  /** `attached` is what was added to the task (empty when nothing was). */
  onClose: (attached: TaskFile[]) => void;
}) {
  const [items, setItemsState] = useState<Item[]>(() => toItems(initialFiles));
  const itemsRef = useRef(items);
  const setItems = (next: (current: Item[]) => Item[]) => {
    itemsRef.current = next(itemsRef.current);
    setItemsState(itemsRef.current);
  };
  const update = (key: string, change: Partial<Item>) =>
    setItems(list => list.map(i => (i.key === key ? { ...i, ...change } : i)));

  const [onTask, setOnTask] = useState<TaskFile[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [adding, setAdding] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const task = state.tasks.find(t => t.id === taskId);
  const project = task ? findProject(state, task.projectId) : undefined;
  const client = project ? findClient(state, project.clientId) : undefined;
  const path = [
    SHARED_DRIVE_NAME,
    `${client?.brandName || client?.legalName || 'Client'} · ${project?.name || 'Project'}`,
    task?.title || 'Task',
  ];

  // Upload one file at a time, in the order they were added.
  const apiRef = useRef(api);
  apiRef.current = api;
  const busy = useRef(false);
  // Closed while a file was still uploading: when it finishes, it's discarded.
  const closed = useRef(false);
  async function pump() {
    if (busy.current) return;
    busy.current = true;
    try {
      for (;;) {
        const next = itemsRef.current.find(i => i.status === 'waiting');
        if (!next || closed.current) break;
        update(next.key, { status: 'uploading', sent: 0, error: undefined });
        try {
          const uploaded = await apiRef.current.upload(taskId, next.file, sent =>
            update(next.key, { sent }),
          );
          if (closed.current) {
            await apiRef.current.discard(uploaded.uploadId);
            break;
          }
          update(next.key, { status: 'done', uploaded, sent: next.file.size });
        } catch (e) {
          update(next.key, {
            status: 'failed',
            error: e instanceof Error ? e.message : 'Upload failed',
          });
        }
      }
    } finally {
      busy.current = false;
    }
  }

  useEffect(() => {
    void pump();
    void apiRef.current.list(taskId).then(list => {
      if (list) setOnTask(list.filter(f => f.kind === 'drive'));
    });
    // Runs once: later files start the queue themselves.
  }, []);

  function add(files: FileList | File[]) {
    const list = Array.from(files);
    if (!list.length) return;
    setItems(current => [...current, ...toItems(list)]);
    void pump();
  }

  const done = items.filter(i => i.status === 'done' && i.uploaded);
  const uploading = items.some(i => i.status === 'uploading' || i.status === 'waiting');

  async function discardAll() {
    await Promise.all(done.map(i => api.discard(i.uploaded!.uploadId)));
  }

  async function close() {
    if (uploading && !window.confirm('Stop uploading? Files not finished yet are dropped.')) return;
    if (
      done.length &&
      !window.confirm(
        `Discard the ${done.length === 1 ? 'uploaded file' : `${done.length} uploaded files`}? ${
          done.length === 1 ? "It isn't" : "They aren't"
        } on the task yet and will go to the shared drive's bin.`,
      )
    )
      return;
    closed.current = true;
    await discardAll();
    onClose([]);
  }

  async function attach() {
    setAdding(true);
    const attached = await api.attach(
      taskId,
      done.map(i => i.uploaded!.uploadId),
    );
    setAdding(false);
    if (attached) onClose(attached);
  }

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(c => (c === key ? null : c)), 1500);
    } catch {
      window.prompt('Copy the link', text);
    }
  }

  async function removeItem(item: Item) {
    if (item.status === 'uploading') return;
    if (item.uploaded) await api.discard(item.uploaded.uploadId);
    setItems(list => list.filter(i => i.key !== item.key));
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    // The window sits inside the task's Files section, which takes drops too.
    e.stopPropagation();
    setDragOver(false);
    add(e.dataTransfer.files);
  };

  return (
    <Modal title="Upload to Google Drive" onClose={() => void close()} wide>
      <div className={styles.driveModal}>
        <nav className={styles.drivePath} aria-label="Saved in">
          <HardDrive size={16} />
          {path.map((part, i) => (
            <span key={i}>
              {i > 0 && <ChevronRight size={14} />}
              {part}
            </span>
          ))}
        </nav>

        <div
          className={`${styles.driveDrop} ${dragOver ? styles.driveDropOver : ''}`}
          onDragOver={e => {
            e.preventDefault();
            e.stopPropagation();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
        >
          <UploadCloud size={34} />
          <strong>Drag files here</strong>
          <span>
            or{' '}
            <button type="button" onClick={() => picker.current?.click()}>
              browse your computer
            </button>
          </span>
          <small>Several at once is fine · up to {UPLOAD_MAX_BYTES / 1024 / 1024} MB each</small>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={e => {
              if (e.target.files) add(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {items.length > 0 && (
          <ul className={styles.driveQueue}>
            {items.map(item => (
              <li key={item.key} className={item.status === 'failed' ? styles.driveFailed : ''}>
                {item.file.type.startsWith('image/') ? (
                  <ImageIcon size={18} />
                ) : (
                  <FileText size={18} />
                )}
                <div>
                  <strong>{item.file.name}</strong>
                  {item.status === 'uploading' || item.status === 'waiting' ? (
                    <>
                      <span className={styles.uploadBar}>
                        <i
                          style={{
                            width: `${Math.round((item.sent / item.file.size) * 100)}%`,
                          }}
                        />
                      </span>
                      <small>
                        {item.status === 'waiting'
                          ? `Waiting · ${fileSize(item.file.size)}`
                          : `Uploading… ${fileSize(item.sent)} of ${fileSize(item.file.size)}`}
                      </small>
                    </>
                  ) : item.status === 'failed' ? (
                    <small>
                      <AlertCircle size={12} /> {item.error}{' '}
                      <button
                        type="button"
                        onClick={() => {
                          update(item.key, { status: 'waiting', error: undefined });
                          void pump();
                        }}
                      >
                        Try again
                      </button>
                    </small>
                  ) : (
                    <small className={styles.driveLink}>
                      <Check size={12} /> Uploaded · {fileSize(item.file.size)} ·{' '}
                      <a href={item.uploaded!.url} target="_blank" rel="noreferrer">
                        Open in Drive <ExternalLink size={11} />
                      </a>
                      <button type="button" onClick={() => void copy(item.uploaded!.url, item.key)}>
                        <Copy size={11} /> {copied === item.key ? 'Copied' : 'Copy link'}
                      </button>
                    </small>
                  )}
                </div>
                {item.status !== 'uploading' && (
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label={`Remove ${item.file.name}`}
                    title={item.uploaded ? 'Discard (moves it to the bin)' : 'Remove'}
                    onClick={() => void removeItem(item)}
                  >
                    <X size={15} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {onTask.length > 0 && (
          <details className={styles.driveExisting}>
            <summary>Already on this task ({onTask.length})</summary>
            <ul>
              {onTask.map(f => (
                <li key={f.id}>
                  <a href={f.url} target="_blank" rel="noreferrer">
                    {f.name}
                  </a>
                  <small>{fileSize(f.sizeBytes)}</small>
                </li>
              ))}
            </ul>
          </details>
        )}

        <footer className={styles.driveFooter}>
          <span className={styles.muted}>
            {done.length
              ? `${done.length} uploaded${uploading ? ' · still uploading…' : ''}. Add ${
                  done.length === 1 ? 'it' : 'them'
                } to the task so everyone sees ${done.length === 1 ? 'it' : 'them'} there.`
              : uploading
                ? 'Uploading…'
                : 'Files go into this task’s folder in the shared drive.'}
          </span>
          {done.length > 1 && (
            <Button
              secondary
              onClick={() => void copy(done.map(i => i.uploaded!.url).join('\n'), 'all')}
            >
              <Copy size={15} /> {copied === 'all' ? 'Copied' : 'Copy all links'}
            </Button>
          )}
          <Button secondary onClick={() => void close()}>
            {done.length ? 'Discard' : 'Close'}
          </Button>
          <Button onClick={() => void attach()} disabled={!done.length || uploading || adding}>
            <Check size={15} />{' '}
            {adding
              ? 'Adding…'
              : done.length > 1
                ? `Add these ${done.length} files to the task`
                : 'Add to the task'}
          </Button>
        </footer>
      </div>
    </Modal>
  );
}

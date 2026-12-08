import { useRef, useState } from 'react';
import {
  OUTGOING_ATTACHMENTS_MAX_BYTES,
  OUTGOING_ATTACHMENTS_MAX_FILES,
  type OutgoingAttachment,
} from '@dabaran/shared';

/** A file as base64 (without the data: prefix). */
const readBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.readAsDataURL(file);
  });

/** Files picked for an outgoing email, with the CRM's size limits checked as they're added. */
export function useAttachments() {
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const total = files.reduce((n, f) => n + f.size, 0);

  const add = (picked: FileList | null) => {
    if (!picked?.length) return;
    const next = [...files, ...Array.from(picked)];
    const size = next.reduce((n, f) => n + f.size, 0);
    if (next.length > OUTGOING_ATTACHMENTS_MAX_FILES) {
      setProblem(`Attach at most ${OUTGOING_ATTACHMENTS_MAX_FILES} files`);
    } else if (size > OUTGOING_ATTACHMENTS_MAX_BYTES) {
      setProblem('Attachments can be up to 3 MB in total. Send bigger files as a link.');
    } else {
      setProblem('');
      setFiles(next);
    }
    if (input.current) input.current.value = '';
  };

  return {
    files,
    total,
    problem,
    input,
    open: () => input.current?.click(),
    add,
    remove: (index: number) => {
      setProblem('');
      setFiles(f => f.filter((_, i) => i !== index));
    },
    clear: () => {
      setProblem('');
      setFiles([]);
    },
    /** What the API expects. */
    toPayload: async (): Promise<OutgoingAttachment[]> =>
      Promise.all(
        files.map(async f => ({
          filename: f.name,
          mimeType: f.type || 'application/octet-stream',
          data: await readBase64(f),
        })),
      ),
  };
}

export type Attachments = ReturnType<typeof useAttachments>;

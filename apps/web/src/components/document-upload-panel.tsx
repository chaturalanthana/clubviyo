import { useRef, useState } from 'react';
import { Button, feedback } from '@cluberp/ui';

export type UploadedDocument = {
  id: string;
  name: string;
  category: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  uploadedAt: string;
};

type UploadTask = {
  id: string;
  name: string;
  size: number;
  progress: number;
};

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const ACCEPT_FILES = '.pdf,image/*,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function isAllowedFile(file: File) {
  const mime = (file.type || '').toLowerCase();
  if (
    mime === 'application/pdf' ||
    mime.startsWith('image/') ||
    mime === 'application/msword' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return true;
  }
  return /\.(pdf|png|jpe?g|webp|gif|bmp|svg|doc|docx)$/i.test(file.name);
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileExt(name: string, mimeType: string) {
  const dot = name.lastIndexOf('.');
  if (dot !== -1 && dot < name.length - 1) {
    return name.slice(dot + 1).toUpperCase().slice(0, 5);
  }
  if (mimeType.includes('pdf')) return 'PDF';
  if (mimeType.startsWith('image/')) return 'IMG';
  return 'FILE';
}

function isImageDoc(doc: UploadedDocument) {
  return doc.mimeType.startsWith('image/') || doc.dataUrl.startsWith('data:image/');
}

function readFileWithProgress(file: File, onProgress: (pct: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };
    reader.onload = () => {
      onProgress(100);
      resolve(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export function DocumentUploadPanel({
  documents,
  onAdd,
  onRemove,
}: {
  documents: UploadedDocument[];
  onAdd: (added: UploadedDocument[]) => void;
  onRemove: (id: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [tasks, setTasks] = useState<UploadTask[]>([]);

  const handleFiles = async (fileList: FileList) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const valid: File[] = [];
    for (const file of files) {
      if (!isAllowedFile(file)) {
        feedback.error(`"${file.name}" is not supported. Only PDF, image, and Word files are allowed.`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        feedback.error(`"${file.name}" exceeds the 5 MB maximum file size.`);
        continue;
      }
      valid.push(file);
    }
    if (valid.length === 0) return;

    const batchTasks: UploadTask[] = valid.map((file, idx) => ({
      id: `up-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      name: file.name,
      size: file.size,
      progress: 5,
    }));
    setTasks((prev) => [...prev, ...batchTasks]);

    const uploaded: UploadedDocument[] = [];
    await Promise.all(
      valid.map(async (file, idx) => {
        const task = batchTasks[idx]!;
        try {
          const dataUrl = await readFileWithProgress(file, (pct) => {
            setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, progress: Math.max(t.progress, pct) } : t)));
          });
          if (dataUrl) {
            uploaded.push({
              id: `doc-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
              name: file.name,
              category: 'Document',
              mimeType: file.type || 'application/octet-stream',
              size: file.size,
              dataUrl,
              uploadedAt: new Date().toISOString(),
            });
          }
        } catch {
          feedback.error(`Could not upload "${file.name}".`);
        } finally {
          window.setTimeout(() => {
            setTasks((prev) => prev.filter((t) => t.id !== task.id));
          }, 250);
        }
      }),
    );

    if (uploaded.length > 0) {
      onAdd(uploaded);
    }
  };

  return (
    <div className="space-y-4">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT_FILES}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files?.length) void handleFiles(e.dataTransfer.files);
        }}
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-dashed px-4 py-4 transition-colors ${
          dragging
            ? 'border-[var(--color-ink)] bg-[var(--color-brand-tint)]'
            : 'border-[var(--color-line)] bg-[var(--color-bg)]'
        }`}
      >
        <div className="min-w-0">
          <p className="text-sm font-medium text-[var(--color-ink)]">
            Drag &amp; drop any document here, or browse from your computer
          </p>
          <p className="mt-0.5 text-xs text-[var(--color-muted)]">PDF, images, or Word files · Max 5 MB per file</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => inputRef.current?.click()}>
          Upload files
        </Button>
      </div>

      {tasks.length > 0 ? (
        <div className="space-y-2">
          {tasks.map((task) => (
            <div
              key={task.id}
              className="rounded-xl border border-[var(--color-line)] bg-white px-4 py-3 shadow-sm"
            >
              <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                <span className="truncate font-semibold text-[var(--color-ink)]">{task.name}</span>
                <span className="shrink-0 font-semibold tabular-nums text-[var(--color-brand)]">{task.progress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-bg)]">
                <div
                  className="h-full rounded-full bg-[var(--color-brand)] transition-all duration-150"
                  style={{ width: `${task.progress}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {documents.length > 0 ? (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {documents.map((doc) => {
            const img = isImageDoc(doc);
            const ext = fileExt(doc.name, doc.mimeType);
            return (
              <div
                key={doc.id}
                className="flex items-center gap-2.5 rounded-lg border border-[var(--color-line)] bg-white px-2.5 py-2"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-[var(--color-line)] bg-[var(--color-bg)]">
                  {img ? (
                    <img src={doc.dataUrl} alt={doc.name} className="h-full w-full object-cover" />
                  ) : (
                    <span className="text-[10px] font-bold tracking-tight text-[var(--color-ink)]">{ext}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-[var(--color-ink)]" title={doc.name}>
                    {doc.name}
                  </p>
                  <p className="text-[11px] text-[var(--color-muted)]">{formatBytes(doc.size)}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <a
                    href={doc.dataUrl}
                    download={doc.name}
                    title="Download"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--color-line)] text-[var(--color-muted)] hover:bg-[var(--color-bg)] hover:text-[var(--color-ink)]"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5" aria-hidden>
                      <path d="M12 4v10M8 10l4 4 4-4M5 20h14" />
                    </svg>
                  </a>
                  <button
                    type="button"
                    title="Remove document"
                    aria-label={`Remove ${doc.name}`}
                    onClick={() => onRemove(doc.id)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--color-line)] text-[var(--color-muted)] hover:border-red-200 hover:bg-red-50 hover:text-[var(--color-danger,#dc2626)]"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden>
                      <path d="M3 6h18" />
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    </svg>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] px-4 py-6 text-center text-xs text-[var(--color-muted)]">
          No documents uploaded yet.
        </p>
      )}
    </div>
  );
}

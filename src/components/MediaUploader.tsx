import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDropzone, type FileRejection } from 'react-dropzone';
import { useForm } from 'react-hook-form';
import { useMutation } from '@tanstack/react-query';
import { useUppyState } from '@uppy/react';
import { AlertCircle, RefreshCw, ShieldCheck, Upload, X } from 'lucide-react';
import {
  createUppyInstance,
  deleteUploadedMedia,
  DROPZONE_ACCEPT,
  extractAxiosErrorMessage,
  formatFileSize,
  MAX_ATTACHMENTS,
  uploadFileToServer,
  validateUploadFile,
  type UploadType,
} from '../lib/upload.ts';
import type { UnifiedAttachment } from '../lib/types.ts';
import { AttachmentList } from './MediaPreview.tsx';

interface QueueItem {
  localId: string;
  uppyFileId?: string;
  file: File;
  progress: number;
  status: 'pending' | 'compressing' | 'uploading' | 'saving' | 'error';
  error?: string;
}

interface UploadFormFields {
  files: File[];
}

export interface MediaUploaderProps {
  uploaderName: string;
  attachments: UnifiedAttachment[];
  onChange: (next: UnifiedAttachment[]) => void;
  uploadType?: UploadType;
  jobId?: string;
  creatorId?: string;
  workerId?: string;
  label?: string;
  helperText?: string;
}

export const MediaUploader: React.FC<MediaUploaderProps> = ({
  uploaderName,
  attachments,
  onChange,
  uploadType = 'requirement',
  jobId,
  creatorId,
  workerId,
  label = 'Upload files (PDF, JPG, PNG, WEBP, MP4, MOV, WEBM, MP3, WAV, M4A, AAC, OGG)',
  helperText = 'Drag & drop or tap to browse · Max 10 MB images, 15 MB PDF, 25 MB audio, 50 MB video',
}) => {
  const uppy = useMemo(() => createUppyInstance(), []);
  const uppyFileMap = useUppyState(uppy, (state) => state.files);
  const queuedCount = Object.keys(uppyFileMap).length;

  const {
    setValue,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<UploadFormFields>({
    defaultValues: { files: [] },
  });

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const attachmentsRef = useRef<UnifiedAttachment[]>(attachments);

  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  useEffect(() => {
    return () => {
      uppy.destroy();
    };
  }, [uppy]);

  const uploadMutation = useMutation({
    mutationFn: async (item: QueueItem) => {
      return uploadFileToServer(
        item.file,
        {
          uploadType,
          uploaderName,
          jobId,
          creatorId,
          workerId,
        },
        (pct, stage) => {
          setQueue((prev) =>
            prev.map((q) => (q.localId === item.localId ? { ...q, progress: pct, status: stage, error: undefined } : q)),
          );
        },
      );
    },
    onSuccess: (uploaded, item) => {
      if (item.uppyFileId) {
        try {
          uppy.removeFile(item.uppyFileId);
        } catch {
          // Ignore already removed
        }
      }
      setQueue((prev) => prev.filter((q) => q.localId !== item.localId));
      const next = [...attachmentsRef.current, uploaded];
      attachmentsRef.current = next;
      onChange(next);
    },
    onError: (err, item) => {
      const msg = extractAxiosErrorMessage(err);
      setQueue((prev) =>
        prev.map((q) => (q.localId === item.localId ? { ...q, status: 'error', error: msg } : q)),
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (att: UnifiedAttachment) => {
      if (att.fileId) {
        await deleteUploadedMedia(att.fileId);
      }
      return att.id;
    },
    onMutate: (att) => {
      setRemovingId(att.id);
    },
    onSuccess: (removedId) => {
      const next = attachmentsRef.current.filter((a) => a.id !== removedId);
      attachmentsRef.current = next;
      onChange(next);
    },
    onError: (err) => {
      setError('files', { type: 'server', message: extractAxiosErrorMessage(err) });
    },
    onSettled: () => {
      setRemovingId(null);
    },
  });

  const enqueueAndUpload = useCallback(
    (acceptedFiles: File[], rejections: FileRejection[]) => {
      clearErrors('files');
      const errorMessages: string[] = [];

      if (rejections.length > 0) {
        for (const r of rejections) {
          const reason = r.errors[0]?.message || 'Unsupported file type or size.';
          errorMessages.push(`${r.file.name}: ${reason}`);
        }
      }

      const activeCount = attachmentsRef.current.length + queue.filter((q) => q.status !== 'error').length;
      let slotsLeft = MAX_ATTACHMENTS - activeCount;

      const itemsToStart: QueueItem[] = [];
      for (const file of acceptedFiles) {
        if (slotsLeft <= 0) {
          errorMessages.push(`Maximum ${MAX_ATTACHMENTS} files allowed per submission.`);
          break;
        }
        const dupInSaved = attachmentsRef.current.some(
          (a) => a.name === file.name && a.sizeBytes === file.size,
        );
        const dupInQueue = queue.some(
          (q) => q.file.name === file.name && q.file.size === file.size && q.status !== 'error',
        );
        if (dupInSaved || dupInQueue) {
          errorMessages.push(`Skipped duplicate file: ${file.name}`);
          continue;
        }

        const validation = validateUploadFile(file);
        if (!validation.ok) {
          errorMessages.push(validation.error);
          continue;
        }

        let uppyFileId: string | undefined;
        try {
          uppyFileId = uppy.addFile({
            name: file.name,
            type: file.type || 'application/octet-stream',
            data: file,
            source: 'Local',
            isRemote: false,
          });
        } catch {
          // Non-fatal if Uppy rejects duplicate internal key
        }

        itemsToStart.push({
          localId: `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          uppyFileId,
          file,
          progress: 0,
          status: 'pending',
        });
        slotsLeft--;
      }

      if (errorMessages.length > 0) {
        setError('files', { type: 'validate', message: errorMessages.join(' ') });
      }

      if (itemsToStart.length > 0) {
        setValue('files', itemsToStart.map((i) => i.file));
        setQueue((prev) => [...prev, ...itemsToStart]);
        for (const item of itemsToStart) {
          uploadMutation.mutate(item);
        }
      }
    },
    [clearErrors, queue, setError, setValue, uploadMutation, uppy],
  );

  const retryItem = (item: QueueItem) => {
    clearErrors('files');
    setQueue((prev) =>
      prev.map((q) => (q.localId === item.localId ? { ...q, progress: 0, status: 'pending', error: undefined } : q)),
    );
    uploadMutation.mutate(item);
  };

  const dismissQueueItem = (item: QueueItem) => {
    if (item.uppyFileId) {
      try {
        uppy.removeFile(item.uppyFileId);
      } catch {
        // Ignore
      }
    }
    setQueue((prev) => prev.filter((q) => q.localId !== item.localId));
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: enqueueAndUpload,
    accept: DROPZONE_ACCEPT,
    multiple: true,
    maxSize: 50 * 1024 * 1024,
  });

  const handleRemoveUploaded = (id: string) => {
    const target = attachmentsRef.current.find((a) => a.id === id);
    if (!target) return;
    deleteMutation.mutate(target);
  };

  return (
    <div className="space-y-3">
      <div
        {...getRootProps()}
        className={`border border-dashed rounded-lg px-4 py-5 text-center cursor-pointer transition-colors ${
          isDragActive
            ? 'border-[#047857] bg-[#ECFDF5]'
            : 'border-slate-300 bg-slate-50/60 hover:bg-slate-50 active:bg-slate-100'
        }`}
      >
        <input {...getInputProps()} aria-label={label} />
        <Upload className="w-5 h-5 mx-auto text-[#047857] mb-1.5" />
        <p className="text-sm font-medium text-slate-900">{label}</p>
        <p className="text-xs text-slate-500 mt-1">{helperText}</p>
        <p className="inline-flex items-center gap-1 text-[11px] text-[#047857] mt-1.5 font-medium">
          <ShieldCheck className="w-3.5 h-3.5" />
          Malware-scanned & magic-byte verified · Mobile friendly
        </p>
      </div>

      {queuedCount > 0 && queue.some((q) => q.status !== 'error') && (
        <p className="text-xs font-mono text-slate-500">
          Active upload queue: {queuedCount} file{queuedCount === 1 ? '' : 's'}
        </p>
      )}

      {errors.files?.message && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errors.files.message}</span>
        </div>
      )}

      {queue.length > 0 && (
        <div className="space-y-2">
          {queue.map((item) => (
            <div
              key={item.localId}
              className={`rounded-lg border px-3 py-2.5 space-y-1.5 ${
                item.status === 'error' ? 'border-red-200 bg-red-50/60' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-900 truncate">{item.file.name}</p>
                  <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {formatFileSize(item.file.size)} ·{' '}
                    {item.status === 'compressing'
                      ? 'Optimizing image…'
                      : item.status === 'uploading'
                        ? `Uploading ${item.progress}%`
                        : item.status === 'saving'
                          ? 'Scanning & saving…'
                          : item.status === 'error'
                            ? 'Upload failed'
                            : 'Queued…'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {item.status === 'error' && (
                    <button
                      type="button"
                      onClick={() => retryItem(item)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#047857] border border-[#047857]/30 bg-white rounded px-2 py-1 hover:bg-[#ECFDF5] cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Retry
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => dismissQueueItem(item)}
                    className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label="Cancel upload"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {item.status !== 'error' && (
                <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#047857] transition-all duration-150"
                    style={{ width: `${Math.max(4, item.progress)}%` }}
                  />
                </div>
              )}

              {item.error && <p className="text-xs text-red-700">{item.error}</p>}
            </div>
          ))}
        </div>
      )}

      <AttachmentList
        attachments={attachments}
        onRemove={handleRemoveUploaded}
        removingId={removingId}
      />
    </div>
  );
};

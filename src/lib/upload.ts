import axios, { AxiosError } from 'axios';
import imageCompression from 'browser-image-compression';
import Uppy from '@uppy/core';
import { deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import { z } from 'zod';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import type { MediaFile, UnifiedAttachment } from './types.ts';

export type MediaKind = 'IMAGE' | 'PDF' | 'VIDEO' | 'AUDIO';
export type UploadType = 'requirement' | 'proof';

export const MAX_ATTACHMENTS = 10;

export const MEDIA_SIZE_LIMITS: Record<MediaKind, number> = {
  IMAGE: 10 * 1024 * 1024, // 10 MB
  PDF: 15 * 1024 * 1024, // 15 MB
  AUDIO: 25 * 1024 * 1024, // 25 MB
  VIDEO: 50 * 1024 * 1024, // 50 MB
};

export const ALLOWED_EXTENSIONS_MAP: Record<string, { kind: MediaKind; canonical: string }> = {
  '.pdf': { kind: 'PDF', canonical: 'pdf' },
  '.jpg': { kind: 'IMAGE', canonical: 'jpg' },
  '.jpeg': { kind: 'IMAGE', canonical: 'jpg' },
  '.png': { kind: 'IMAGE', canonical: 'png' },
  '.webp': { kind: 'IMAGE', canonical: 'webp' },
  '.mp4': { kind: 'VIDEO', canonical: 'mp4' },
  '.mov': { kind: 'VIDEO', canonical: 'mov' },
  '.webm': { kind: 'VIDEO', canonical: 'webm' },
  '.mp3': { kind: 'AUDIO', canonical: 'mp3' },
  '.wav': { kind: 'AUDIO', canonical: 'wav' },
  '.m4a': { kind: 'AUDIO', canonical: 'm4a' },
  '.aac': { kind: 'AUDIO', canonical: 'aac' },
  '.ogg': { kind: 'AUDIO', canonical: 'ogg' },
};

export const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.msi', '.bat', '.cmd', '.sh', '.bash', '.ps1', '.vbs', '.js', '.mjs', '.cjs',
  '.ts', '.php', '.py', '.rb', '.pl', '.jar', '.war', '.apk', '.ipa', '.dmg', '.pkg',
  '.deb', '.rpm', '.elf', '.so', '.dll', '.sys', '.scr', '.com', '.pif', '.hta', '.svg',
  '.html', '.htm', '.xhtml', '.xml', '.zip', '.rar', '.7z', '.tar', '.gz',
]);

export const DROPZONE_ACCEPT: Record<string, string[]> = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'video/mp4': ['.mp4'],
  'video/quicktime': ['.mov'],
  'video/webm': ['.webm'],
  'audio/mpeg': ['.mp3'],
  'audio/mp3': ['.mp3'],
  'audio/wav': ['.wav'],
  'audio/x-wav': ['.wav'],
  'audio/mp4': ['.m4a'],
  'audio/x-m4a': ['.m4a'],
  'audio/aac': ['.aac'],
  'audio/ogg': ['.ogg'],
  'audio/webm': ['.webm'],
};

export function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return '0:00';
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function isSafeMediaUrl(url?: string): boolean {
  if (!url) return false;
  return /^(\/api\/uploads\/|https?:\/\/|blob:|data:(image\/(jpeg|jpg|png|webp|gif)|audio\/|video\/|application\/pdf))/i.test(
    url.trim(),
  );
}

export const fileValidationSchema = z
  .custom<File>((val) => typeof File !== 'undefined' && val instanceof File, {
    message: 'Invalid file object.',
  })
  .superRefine((file, ctx) => {
    if (!file || !file.name) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'File name is required.' });
      return;
    }
    const ext = getFileExtension(file.name);
    if (!ext || BLOCKED_EXTENSIONS.has(ext)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `File type "${ext || 'unknown'}" is blocked for security reasons.`,
      });
      return;
    }
    const spec = ALLOWED_EXTENSIONS_MAP[ext];
    if (!spec) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Unsupported format "${ext}". Allowed: PDF, JPG, PNG, WEBP, MP4, MOV, WEBM, MP3, WAV, M4A, AAC, OGG.`,
      });
      return;
    }
    if (file.size <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `"${file.name}" is empty and cannot be uploaded.`,
      });
      return;
    }
    const resolvedKind: MediaKind =
      ext === '.webm' && file.type.startsWith('audio/') ? 'AUDIO' : spec.kind;
    const limit = MEDIA_SIZE_LIMITS[resolvedKind];
    if (file.size > limit) {
      const mb = Math.round(limit / (1024 * 1024));
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `"${file.name}" (${formatFileSize(file.size)}) exceeds the ${mb} MB limit for ${resolvedKind.toLowerCase()} files.`,
      });
    }
  });

export function validateUploadFile(file: File): { ok: true; kind: MediaKind } | { ok: false; error: string } {
  const parsed = fileValidationSchema.safeParse(file);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message || 'Invalid file.' };
  }
  const ext = getFileExtension(file.name);
  const spec = ALLOWED_EXTENSIONS_MAP[ext];
  const kind: MediaKind = ext === '.webm' && file.type.startsWith('audio/') ? 'AUDIO' : spec.kind;
  return { ok: true, kind };
}

export function fallbackWaveform(seed: string, bars = 48): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const out: number[] = [];
  for (let i = 0; i < bars; i++) {
    h ^= i + 7;
    h = Math.imul(h, 16777619);
    const val = ((h >>> 0) % 100) / 100;
    out.push(Number((0.2 + val * 0.78).toFixed(2)));
  }
  return out;
}

export async function extractAudioWaveform(file: File): Promise<{
  durationSec?: number;
  sampleRateHz?: number;
  bitrateKbps?: number;
  waveform: number[];
}> {
  if (file.size > 15 * 1024 * 1024) {
    return { waveform: fallbackWaveform(file.name) };
  }
  try {
    const arr = await file.arrayBuffer();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return { waveform: fallbackWaveform(file.name) };
    const ctx = new AudioCtx();
    const decoded = await ctx.decodeAudioData(arr.slice(0));
    const raw = decoded.getChannelData(0);
    const bars = 48;
    const block = Math.max(1, Math.floor(raw.length / bars));
    const peaks: number[] = [];
    const stride = Math.max(1, Math.floor(block / 40));
    for (let i = 0; i < bars; i++) {
      let max = 0;
      const start = i * block;
      for (let j = 0; j < block && start + j < raw.length; j += stride) {
        const amp = Math.abs(raw[start + j]);
        if (amp > max) max = amp;
      }
      peaks.push(Number(Math.max(0.12, max).toFixed(2)));
    }
    const maxPeak = Math.max(...peaks, 0.01);
    const normalized = peaks.map((p) => Number((p / maxPeak).toFixed(2)));
    const durationSec = decoded.duration;
    const bitrateKbps = durationSec > 0 ? Math.round((file.size * 8) / durationSec / 1000) : undefined;
    await ctx.close();
    return {
      durationSec,
      sampleRateHz: decoded.sampleRate,
      bitrateKbps,
      waveform: normalized,
    };
  } catch {
    return { waveform: fallbackWaveform(file.name) };
  }
}

export async function compressImageIfNeeded(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= 350 * 1024) {
    return file;
  }
  try {
    const compressed = await imageCompression(file, {
      maxSizeMB: 2,
      maxWidthOrHeight: 1920,
      useWebWorker: true,
      preserveExif: false,
      initialQuality: 0.85,
    });
    if (compressed.size >= file.size) return file;
    return new File([compressed], file.name, {
      type: compressed.type || file.type,
      lastModified: Date.now(),
    });
  } catch {
    return file;
  }
}

async function getAuthHeader(): Promise<{ Authorization: string }> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to upload or manage files.');
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

export function createUppyInstance(): Uppy {
  return new Uppy({
    id: 'kazisphere-media-uploader',
    autoProceed: false,
    allowMultipleUploadBatches: true,
    restrictions: {
      maxNumberOfFiles: MAX_ATTACHMENTS,
      maxFileSize: MEDIA_SIZE_LIMITS.VIDEO,
      allowedFileTypes: Object.keys(ALLOWED_EXTENSIONS_MAP),
    },
  });
}

export interface UploadRequestContext {
  uploadType: UploadType;
  uploaderName: string;
  jobId?: string;
  creatorId?: string;
  workerId?: string;
}

interface ServerUploadResponse {
  id: string;
  user_id: string;
  job_id: string;
  creator_id: string;
  worker_id: string;
  upload_type: UploadType;
  access_scope: 'PUBLIC_JOB' | 'PRIVATE_SUBMISSION';
  file_name: string;
  file_url: string;
  thumbnail_url?: string;
  file_format: string;
  mime_type: string;
  kind: MediaKind;
  file_size: number;
  duration_sec?: number;
  bitrate_kbps?: number;
  sample_rate_hz?: number;
  width?: number;
  height?: number;
  scan_status: 'CLEAN';
  storage_provider?: 's3' | 'local';
  created_at: string;
}

export function extractAxiosErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const axErr = err as AxiosError<{ error?: string }>;
    if (axErr.response?.data?.error) return axErr.response.data.error;
    if (axErr.code === 'ECONNABORTED') return 'Upload timed out. Please check your connection and retry.';
    if (axErr.response?.status === 413) return 'File is too large for the allowed limit.';
    if (axErr.response?.status === 401) return 'Session expired. Please sign in again.';
    if (axErr.message) return axErr.message;
  }
  return err instanceof Error ? err.message : 'Upload failed. Please retry.';
}

export async function uploadFileToServer(
  rawFile: File,
  ctx: UploadRequestContext,
  onProgress?: (pct: number, stage: 'compressing' | 'uploading' | 'saving') => void,
): Promise<UnifiedAttachment> {
  const check = validateUploadFile(rawFile);
  if (!check.ok) throw new Error(check.error);

  let fileToSend = rawFile;
  if (check.kind === 'IMAGE' && rawFile.size > 350 * 1024) {
    onProgress?.(5, 'compressing');
    fileToSend = await compressImageIfNeeded(rawFile);
  }

  const audioPromise =
    check.kind === 'AUDIO' ? extractAudioWaveform(rawFile) : Promise.resolve(undefined);

  const headers = await getAuthHeader();
  const formData = new FormData();
  formData.append('file', fileToSend, fileToSend.name);
  formData.append('uploadType', ctx.uploadType);
  if (ctx.jobId) formData.append('jobId', ctx.jobId);
  if (ctx.creatorId) formData.append('creatorId', ctx.creatorId);
  if (ctx.workerId) formData.append('workerId', ctx.workerId);

  onProgress?.(12, 'uploading');
  const { data } = await axios.post<ServerUploadResponse>('/api/uploads', formData, {
    headers: {
      ...headers,
    },
    timeout: 180_000,
    onUploadProgress: (evt) => {
      if (evt.total && evt.total > 0) {
        const pct = Math.min(92, Math.max(12, Math.round((evt.loaded / evt.total) * 90)));
        onProgress?.(pct, 'uploading');
      }
    },
  });

  onProgress?.(95, 'saving');
  const audioMeta = await audioPromise;

  // Persist record metadata in Firestore `media_files` collection
  const mediaDoc: MediaFile = {
    id: data.id,
    user_id: data.user_id,
    job_id: data.job_id || '',
    creator_id: data.creator_id || '',
    worker_id: data.worker_id || '',
    upload_type: data.upload_type,
    access_scope: data.access_scope,
    file_name: data.file_name,
    file_url: data.file_url,
    file_format: data.file_format,
    mime_type: data.mime_type,
    kind: data.kind,
    file_size: data.file_size,
    scan_status: 'CLEAN',
    created_at: data.created_at,
  };
  if (data.thumbnail_url) mediaDoc.thumbnail_url = data.thumbnail_url;
  if (data.storage_provider) mediaDoc.storage_provider = data.storage_provider;
  const dur = data.duration_sec ?? audioMeta?.durationSec;
  const br = data.bitrate_kbps ?? audioMeta?.bitrateKbps;
  const sr = data.sample_rate_hz ?? audioMeta?.sampleRateHz;
  if (dur !== undefined && Number.isFinite(dur)) mediaDoc.duration_sec = dur;
  if (br !== undefined && Number.isFinite(br)) mediaDoc.bitrate_kbps = br;
  if (sr !== undefined && Number.isFinite(sr)) mediaDoc.sample_rate_hz = sr;
  if (data.width !== undefined && Number.isFinite(data.width)) mediaDoc.width = data.width;
  if (data.height !== undefined && Number.isFinite(data.height)) mediaDoc.height = data.height;

  try {
    await setDoc(doc(db, 'media_files', data.id), mediaDoc);
  } catch (err) {
    // Non-fatal: keep uploaded server record clean if metadata write fails
    await axios.delete(`/api/uploads/${encodeURIComponent(data.id)}`, { headers }).catch(() => {});
    handleFirestoreError(err, OperationType.WRITE, `media_files/${data.id}`);
  }

  onProgress?.(100, 'saving');

  const attachment: UnifiedAttachment = {
    id: data.id,
    fileId: data.id,
    name: data.file_name,
    kind: data.kind,
    mimeType: data.mime_type,
    sizeBytes: data.file_size,
    format: data.file_format,
    uploadedBy: ctx.uploaderName,
    uploadedAt: data.created_at,
    fileUrl: data.file_url,
    uploadType: data.upload_type,
    scanStatus: 'CLEAN',
  };
  if (data.thumbnail_url) attachment.thumbnailUrl = data.thumbnail_url;
  if (data.job_id) attachment.jobId = data.job_id;
  if (dur !== undefined && Number.isFinite(dur)) attachment.durationSec = dur;
  if (br !== undefined && Number.isFinite(br)) attachment.bitrateKbps = br;
  if (sr !== undefined && Number.isFinite(sr)) attachment.sampleRateHz = sr;
  if (data.width !== undefined && Number.isFinite(data.width)) attachment.width = data.width;
  if (data.height !== undefined && Number.isFinite(data.height)) attachment.height = data.height;
  if (audioMeta?.waveform) attachment.waveform = audioMeta.waveform;

  return attachment;
}

export async function deleteUploadedMedia(fileId: string): Promise<void> {
  if (!fileId) return;
  const headers = await getAuthHeader();
  try {
    await axios.delete(`/api/uploads/${encodeURIComponent(fileId)}`, { headers });
  } catch (err) {
    // If file already gone on server (404), proceed to delete metadata doc
    if (!(axios.isAxiosError(err) && err.response?.status === 404)) {
      throw new Error(extractAxiosErrorMessage(err));
    }
  }
  try {
    await deleteDoc(doc(db, 'media_files', fileId));
  } catch (err) {
    // Ignore missing doc on cleanup
    if (err instanceof Error && !err.message.toLowerCase().includes('not found')) {
      console.warn('Could not delete media_files metadata:', err.message);
    }
  }
}

export interface BindMediaContext {
  jobId: string;
  applicationId?: string;
  deliverableId?: string;
  creatorId?: string;
  workerId?: string;
  accessScope: 'PUBLIC_JOB' | 'PRIVATE_SUBMISSION';
}

export async function bindMediaFiles(
  attachments: UnifiedAttachment[],
  ctx: BindMediaContext,
): Promise<void> {
  const fileIds = attachments
    .map((a) => a.fileId || (a.fileUrl ? a.id : ''))
    .filter((id) => Boolean(id));
  if (fileIds.length === 0) return;

  try {
    const headers = await getAuthHeader();
    await axios.post(
      '/api/uploads/bind',
      {
        fileIds,
        jobId: ctx.jobId,
        applicationId: ctx.applicationId || '',
        deliverableId: ctx.deliverableId || '',
        creatorId: ctx.creatorId || '',
        workerId: ctx.workerId || '',
        accessScope: ctx.accessScope,
      },
      { headers },
    );
  } catch (err) {
    console.warn('Server bind media warning:', extractAxiosErrorMessage(err));
  }

  await Promise.all(
    fileIds.map(async (id) => {
      try {
        const patch: Record<string, string> = {
          job_id: ctx.jobId,
          access_scope: ctx.accessScope,
        };
        if (ctx.applicationId) patch.application_id = ctx.applicationId;
        if (ctx.deliverableId) patch.deliverable_id = ctx.deliverableId;
        if (ctx.creatorId) patch.creator_id = ctx.creatorId;
        if (ctx.workerId) patch.worker_id = ctx.workerId;
        await updateDoc(doc(db, 'media_files', id), patch);
      } catch (err) {
        console.warn(`Firestore media_files bind failed for ${id}:`, err);
      }
    }),
  );
}

export async function refreshSignedMediaUrls(
  fileIds: string[],
): Promise<Record<string, { fileUrl: string; thumbnailUrl?: string }>> {
  const unique = Array.from(new Set(fileIds.filter(Boolean))).slice(0, 30);
  if (unique.length === 0) return {};
  try {
    const headers = await getAuthHeader();
    const { data } = await axios.post<{
      urls: Record<string, { fileUrl: string; thumbnailUrl?: string }>;
    }>('/api/uploads/sign', { fileIds: unique }, { headers });
    return data.urls || {};
  } catch {
    return {};
  }
}

import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Pause,
  Play,
  RotateCcw,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SUPPORTED_AUDIO_EXTENSIONS } from '../lib/constants.ts';
import type { UnifiedAttachment } from '../lib/types.ts';

function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return '0:00';
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fallbackWaveform(seed: string, bars = 48): number[] {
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

async function extractAudioMetadataAndWaveform(file: File): Promise<{
  durationSec?: number;
  sampleRateHz?: number;
  bitrateKbps?: number;
  waveform: number[];
}> {
  try {
    const arr = await file.arrayBuffer();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return { waveform: fallbackWaveform(file.name) };
    const ctx = new AudioCtx();
    const decoded = await ctx.decodeAudioData(arr.slice(0));
    const raw = decoded.getChannelData(0);
    const bars = 48;
    const block = Math.max(1, Math.floor(raw.length / bars));
    const peaks: number[] = [];
    for (let i = 0; i < bars; i++) {
      let max = 0;
      const start = i * block;
      for (let j = 0; j < block && start + j < raw.length; j += Math.max(1, Math.floor(block / 40))) {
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

export const AudioWaveformPlayer: React.FC<{ attachment: UnifiedAttachment }> = ({ attachment }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(attachment.durationSec || 0);
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const waveform = attachment.waveform?.length ? attachment.waveform : fallbackWaveform(attachment.name);
  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = rate;
  }, [rate]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.volume = muted ? 0 : volume;
  }, [volume, muted]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !attachment.dataUrl) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  };

  const stop = () => {
    const el = audioRef.current;
    if (!el) return;
    el.pause();
    el.currentTime = 0;
    setCurrentTime(0);
    setPlaying(false);
  };

  const seekToRatio = (ratio: number) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    const target = Math.max(0, Math.min(duration, duration * ratio));
    el.currentTime = target;
    setCurrentTime(target);
  };

  return (
    <div className="border border-slate-200 bg-white rounded-lg p-3.5 space-y-2.5">
      {attachment.dataUrl && (
        <audio
          ref={audioRef}
          src={attachment.dataUrl}
          preload="metadata"
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || attachment.durationSec || 0)}
          onEnded={() => setPlaying(false)}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FileAudio className="w-4 h-4 text-[#047857] shrink-0" />
          <span className="text-sm font-medium text-slate-900 truncate">{attachment.name}</span>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
          <span>{attachment.format.toUpperCase()}</span>
          <span aria-hidden="true">·</span>
          <span>{formatFileSize(attachment.sizeBytes)}</span>
          {attachment.bitrateKbps ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{attachment.bitrateKbps} kbps</span>
            </>
          ) : null}
          {attachment.sampleRateHz ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{(attachment.sampleRateHz / 1000).toFixed(1)} kHz</span>
            </>
          ) : null}
        </div>
      </div>

      {/* Clickable Waveform */}
      <div
        role="slider"
        aria-label="Audio waveform seek bar"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(currentTime)}
        tabIndex={0}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          seekToRatio((e.clientX - rect.left) / rect.width);
        }}
        className="flex items-end gap-[3px] h-11 cursor-pointer select-none px-1"
      >
        {waveform.map((amp, i) => {
          const barRatio = i / waveform.length;
          const active = barRatio <= progress;
          return (
            <div
              key={i}
              className={`flex-1 rounded-sm transition-colors ${active ? 'bg-[#047857]' : 'bg-slate-200 hover:bg-slate-300'}`}
              style={{ height: `${Math.max(16, Math.round(amp * 100))}%` }}
            />
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!attachment.dataUrl}
            onClick={togglePlay}
            className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-[#047857] text-white hover:bg-[#065F46] disabled:opacity-40 cursor-pointer"
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={stop}
            className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
            aria-label="Stop"
          >
            <Square className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => seekToRatio(0)}
            className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
            aria-label="Replay"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <span className="ml-1.5 text-xs font-mono tabular-nums text-slate-600">
            {formatDuration(currentTime)} / {formatDuration(duration)}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <select
            aria-label="Playback speed"
            value={rate}
            onChange={(e) => setRate(Number(e.target.value))}
            className="text-xs font-mono border border-slate-200 rounded px-1.5 py-1 bg-white text-slate-700"
          >
            <option value={0.5}>0.5x</option>
            <option value={0.75}>0.75x</option>
            <option value={1}>1.0x</option>
            <option value={1.25}>1.25x</option>
            <option value={1.5}>1.5x</option>
            <option value={2}>2.0x</option>
          </select>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="text-slate-600 hover:text-slate-900 cursor-pointer"
            aria-label={muted ? 'Unmute' : 'Mute'}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            onChange={(e) => {
              setMuted(false);
              setVolume(Number(e.target.value));
            }}
            className="w-16 accent-[#047857]"
            aria-label="Volume"
          />
          {attachment.dataUrl && (
            <a
              href={attachment.dataUrl}
              download={attachment.name}
              className="text-slate-600 hover:text-[#047857]"
              aria-label="Download audio"
            >
              <Download className="w-4 h-4" />
            </a>
          )}
        </div>
      </div>

      {!attachment.dataUrl && (
        <p className="text-[11px] text-amber-700">
          Metadata stored only (audio exceeded inline browser preview limit of 300 KB).
        </p>
      )}
    </div>
  );
};

export const AttachmentList: React.FC<{
  attachments: UnifiedAttachment[];
  onRemove?: (id: string) => void;
}> = ({ attachments, onRemove }) => {
  if (!attachments || attachments.length === 0) return null;
  return (
    <div className="space-y-2.5">
      {attachments.map((att) =>
        att.kind === 'AUDIO' ? (
          <div key={att.id} className="relative">
            <AudioWaveformPlayer attachment={att} />
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(att.id)}
                className="absolute top-2.5 right-2.5 text-slate-400 hover:text-red-600 cursor-pointer"
                aria-label="Remove attachment"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        ) : (
          <div
            key={att.id}
            className="flex items-center justify-between gap-3 border border-slate-200 bg-white rounded-lg px-3 py-2.5"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {att.kind === 'IMAGE' ? (
                <FileImage className="w-4 h-4 text-[#047857] shrink-0" />
              ) : att.kind === 'VIDEO' ? (
                <FileVideo className="w-4 h-4 text-[#047857] shrink-0" />
              ) : (
                <FileText className="w-4 h-4 text-slate-500 shrink-0" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 truncate">{att.name}</p>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  {att.format.toUpperCase()} · {formatFileSize(att.sizeBytes)} · by {att.uploadedBy}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {att.dataUrl && (
                <a
                  href={att.dataUrl}
                  download={att.name}
                  className="text-xs text-[#047857] hover:underline whitespace-nowrap"
                >
                  Download
                </a>
              )}
              {onRemove && (
                <button
                  type="button"
                  onClick={() => onRemove(att.id)}
                  className="text-slate-400 hover:text-red-600 cursor-pointer"
                  aria-label="Remove file"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        ),
      )}
    </div>
  );
};

export const UnifiedAttachmentUploader: React.FC<{
  uploaderName: string;
  attachments: UnifiedAttachment[];
  onChange: (next: UnifiedAttachment[]) => void;
  label?: string;
}> = ({ uploaderName, attachments, onChange, label = 'Attach files or audio (MP3, WAV, M4A, PDF, images, video)' }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError('');
    const next = [...attachments];
    const files = Array.from(fileList);

    for (let idx = 0; idx < files.length; idx++) {
      const file = files[idx];
      if (next.length >= 10) {
        setError('Maximum 10 attachments allowed per record.');
        break;
      }
      // Duplicate check
      if (next.some((x) => x.name === file.name && x.sizeBytes === file.size)) {
        setError(`Duplicate file skipped: ${file.name}`);
        continue;
      }
      setProgress(Math.round(((idx + 0.3) / files.length) * 100));
      const ext = '.' + (file.name.split('.').pop() || '').toLowerCase();
      const isAudio = file.type.startsWith('audio/') || SUPPORTED_AUDIO_EXTENSIONS.includes(ext);
      const isImage = file.type.startsWith('image/');
      const isVideo = file.type.startsWith('video/');
      const isPdf = file.type === 'application/pdf' || ext === '.pdf';
      const kind: UnifiedAttachment['kind'] = isAudio
        ? 'AUDIO'
        : isImage
          ? 'IMAGE'
          : isVideo
            ? 'VIDEO'
            : isPdf
              ? 'PDF'
              : 'DOCUMENT';

      let dataUrl: string | undefined;
      if (file.size <= 300 * 1024) {
        dataUrl = await new Promise<string | undefined>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
          reader.onerror = () => resolve(undefined);
          reader.readAsDataURL(file);
        });
      }

      const audioMeta = isAudio ? await extractAudioMetadataAndWaveform(file) : undefined;

      const attachment: UnifiedAttachment = {
        id: `att_${Date.now().toString(36)}_${idx}`,
        name: file.name,
        kind,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        format: ext.replace('.', '') || 'file',
        uploadedBy: uploaderName,
        uploadedAt: new Date().toISOString(),
      };
      if (audioMeta?.durationSec !== undefined && Number.isFinite(audioMeta.durationSec)) {
        attachment.durationSec = audioMeta.durationSec;
      }
      if (audioMeta?.bitrateKbps !== undefined && Number.isFinite(audioMeta.bitrateKbps)) {
        attachment.bitrateKbps = audioMeta.bitrateKbps;
      }
      if (audioMeta?.sampleRateHz !== undefined && Number.isFinite(audioMeta.sampleRateHz)) {
        attachment.sampleRateHz = audioMeta.sampleRateHz;
      }
      if (audioMeta?.waveform) {
        attachment.waveform = audioMeta.waveform;
      }
      if (dataUrl !== undefined) {
        attachment.dataUrl = dataUrl;
      }

      next.push(attachment);
      setProgress(Math.round(((idx + 1) / files.length) * 100));
    }

    onChange(next);
    setTimeout(() => setProgress(null), 400);
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handleFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        className={`border border-dashed rounded-lg px-4 py-5 text-center cursor-pointer transition-colors ${
          dragging ? 'border-[#047857] bg-[#ECFDF5]' : 'border-slate-300 bg-slate-50/60 hover:bg-slate-50'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="audio/*,image/*,video/*,.pdf,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac,.webm,.aiff"
          className="hidden"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <Upload className="w-5 h-5 mx-auto text-slate-500 mb-1.5" />
        <p className="text-sm font-medium text-slate-800">{label}</p>
        <p className="text-xs text-slate-500 mt-0.5">
          Drag & drop or tap to browse · Files under 300 KB stream directly in-app with waveform preview
        </p>
      </div>

      {progress !== null && (
        <div className="space-y-1">
          <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#047857] transition-all duration-150"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="text-xs text-slate-500 font-mono tabular-nums">Processing upload {progress}%</p>
        </div>
      )}

      {error && <p className="text-xs text-red-700">{error}</p>}

      <AttachmentList
        attachments={attachments}
        onRemove={(id) => onChange(attachments.filter((a) => a.id !== id))}
      />
    </div>
  );
};

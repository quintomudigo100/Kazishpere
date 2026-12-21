import React, { useEffect, useRef, useState } from 'react';
import ReactPlayer from 'react-player';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  fallbackWaveform,
  formatDuration,
  formatFileSize,
  isSafeMediaUrl,
  refreshSignedMediaUrls,
} from '../lib/upload.ts';
import type { UnifiedAttachment } from '../lib/types.ts';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function resolveInitialUrl(att: UnifiedAttachment): string {
  if (att.fileUrl && isSafeMediaUrl(att.fileUrl)) return att.fileUrl;
  if (att.dataUrl && isSafeMediaUrl(att.dataUrl)) return att.dataUrl;
  return '';
}

function resolveInitialThumb(att: UnifiedAttachment): string {
  if (att.thumbnailUrl && isSafeMediaUrl(att.thumbnailUrl)) return att.thumbnailUrl;
  if (att.kind === 'IMAGE') return resolveInitialUrl(att);
  return '';
}

export const PdfCanvasViewer: React.FC<{ url: string; fileName: string; onError?: () => void }> = ({
  url,
  fileName,
  onError,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setPageNum(1);
    setNumPages(0);

    const task = pdfjsLib.getDocument({ url });
    task.promise
      .then((pdf) => {
        if (cancelled) {
          void pdf.cleanup();
          return;
        }
        pdfDocRef.current = pdf;
        setNumPages(pdf.numPages);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setError('Unable to render PDF preview. Try downloading the file.');
          setLoading(false);
          onError?.();
        }
      });

    return () => {
      cancelled = true;
      void task.destroy();
      if (pdfDocRef.current) {
        void pdfDocRef.current.cleanup();
        pdfDocRef.current = null;
      }
    };
  }, [url]);

  useEffect(() => {
    const pdf = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!pdf || !canvas || numPages === 0) return;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    pdf.getPage(pageNum).then((page) => {
      if (cancelled || !canvasRef.current) return;
      const baseViewport = page.getViewport({ scale: 1 });
      const targetWidth = Math.min(760, Math.max(280, canvas.parentElement?.clientWidth || 640));
      const scale = targetWidth / baseViewport.width;
      const viewport = page.getViewport({ scale });
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      renderTask = page.render({ canvasContext: ctx, canvas, viewport });
      renderTask.promise.catch(() => {});
    });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pageNum, numPages]);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
        <span className="text-xs font-mono text-slate-600 truncate max-w-[260px] sm:max-w-md">{fileName}</span>
        <div className="flex items-center gap-2">
          {numPages > 1 && (
            <div className="flex items-center gap-1 text-xs font-mono tabular-nums text-slate-700">
              <button
                type="button"
                disabled={pageNum <= 1}
                onClick={() => setPageNum((p) => Math.max(1, p - 1))}
                className="p-1 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-1.5">
                {pageNum} / {numPages}
              </span>
              <button
                type="button"
                disabled={pageNum >= numPages}
                onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
                className="p-1 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                aria-label="Next page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <a
            href={url}
            download={fileName}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#047857] hover:underline"
          >
            <Download className="w-3.5 h-3.5" />
            Download
          </a>
        </div>
      </div>

      {loading && <p className="text-xs text-slate-500 py-8 text-center">Rendering PDF document…</p>}
      {error && <p className="text-xs text-amber-700 py-6 text-center">{error}</p>}
      <div className={`flex justify-center bg-slate-100 rounded-lg p-2 overflow-auto max-h-[65vh] ${loading || error ? 'hidden' : ''}`}>
        <canvas ref={canvasRef} className="max-w-full h-auto shadow-sm bg-white rounded" />
      </div>
    </div>
  );
};

export const AudioWaveformPlayer: React.FC<{
  attachment: UnifiedAttachment;
  srcOverride?: string;
  onMediaError?: () => void;
}> = ({ attachment, srcOverride, onMediaError }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(attachment.durationSec || 0);
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const src = srcOverride && isSafeMediaUrl(srcOverride) ? srcOverride : resolveInitialUrl(attachment);
  const waveform = attachment.waveform?.length ? attachment.waveform : fallbackWaveform(attachment.name);
  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  useEffect(() => {
    const el = audioRef.current;
    if (el) el.playbackRate = rate;
  }, [rate]);

  useEffect(() => {
    const el = audioRef.current;
    if (el) el.volume = muted ? 0 : volume;
  }, [volume, muted]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !src) return;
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
      {src && (
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || attachment.durationSec || 0)}
          onEnded={() => setPlaying(false)}
          onError={() => onMediaError?.()}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
        <div className="flex items-center gap-2 min-w-0">
          <FileAudio className="w-4 h-4 text-[#047857] shrink-0" />
          <span className="text-sm font-medium text-slate-900 truncate">{attachment.name}</span>
          {attachment.scanStatus === 'CLEAN' && (
            <ShieldCheck className="w-3.5 h-3.5 text-[#047857] shrink-0" aria-label="Security verified" />
          )}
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
          const active = i / waveform.length <= progress;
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
            disabled={!src}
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
          {src && (
            <a
              href={src}
              download={attachment.name}
              className="text-slate-600 hover:text-[#047857]"
              aria-label="Download audio"
            >
              <Download className="w-4 h-4" />
            </a>
          )}
        </div>
      </div>

      {!src && (
        <p className="text-[11px] text-amber-700">
          Preview unavailable for this legacy file. New uploads stream reliably via secure storage.
        </p>
      )}
    </div>
  );
};

export const MediaPreviewModal: React.FC<{
  attachment: UnifiedAttachment | null;
  url?: string;
  thumbUrl?: string;
  onClose: () => void;
  onRefreshUrl?: (fileId: string) => void;
}> = ({ attachment, url, thumbUrl, onClose, onRefreshUrl }) => {
  const [useNativeVideo, setUseNativeVideo] = useState(false);

  useEffect(() => {
    setUseNativeVideo(false);
  }, [attachment?.id]);

  if (!attachment) return null;
  const mediaUrl = url && isSafeMediaUrl(url) ? url : resolveInitialUrl(attachment);
  const poster = thumbUrl && isSafeMediaUrl(thumbUrl) ? thumbUrl : resolveInitialThumb(attachment);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${attachment.name}`}
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 truncate">{attachment.name}</p>
            <p className="text-xs text-slate-500 font-mono tabular-nums">
              {attachment.format.toUpperCase()} · {formatFileSize(attachment.sizeBytes)}
              {attachment.width && attachment.height ? ` · ${attachment.width}×${attachment.height}` : ''}
              {attachment.durationSec ? ` · ${formatDuration(attachment.durationSec)}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {mediaUrl && (
              <a
                href={mediaUrl}
                download={attachment.name}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#047857] hover:underline px-2 py-1"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
              aria-label="Close preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 overflow-auto flex-1 bg-slate-50">
          {!mediaUrl ? (
            <p className="text-sm text-slate-500 py-10 text-center">No preview URL available for this file.</p>
          ) : attachment.kind === 'IMAGE' ? (
            <div className="flex justify-center">
              <img
                src={mediaUrl}
                alt={attachment.name}
                className="max-h-[72vh] w-auto max-w-full rounded-lg object-contain bg-white border border-slate-200"
                onError={() => attachment.fileId && onRefreshUrl?.(attachment.fileId)}
              />
            </div>
          ) : attachment.kind === 'PDF' ? (
            <PdfCanvasViewer
              url={mediaUrl}
              fileName={attachment.name}
              onError={() => attachment.fileId && onRefreshUrl?.(attachment.fileId)}
            />
          ) : attachment.kind === 'VIDEO' ? (
            <div className="aspect-video w-full bg-black rounded-lg overflow-hidden">
              {!useNativeVideo ? (
                <ReactPlayer
                  src={mediaUrl}
                  controls
                  playsInline
                  poster={poster || undefined}
                  width="100%"
                  height="100%"
                  onError={() => {
                    setUseNativeVideo(true);
                    if (attachment.fileId) onRefreshUrl?.(attachment.fileId);
                  }}
                />
              ) : (
                <video
                  src={mediaUrl}
                  controls
                  playsInline
                  poster={poster || undefined}
                  className="w-full h-full object-contain"
                />
              )}
            </div>
          ) : (
            <AudioWaveformPlayer
              attachment={attachment}
              srcOverride={mediaUrl}
              onMediaError={() => attachment.fileId && onRefreshUrl?.(attachment.fileId)}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export const AttachmentList: React.FC<{
  attachments: UnifiedAttachment[];
  onRemove?: (id: string) => void;
  removingId?: string | null;
}> = ({ attachments, onRemove, removingId }) => {
  const [urlOverrides, setUrlOverrides] = useState<
    Record<string, { fileUrl: string; thumbnailUrl?: string }>
  >({});
  const [refreshedIds, setRefreshedIds] = useState<Set<string>>(new Set());
  const [previewTarget, setPreviewTarget] = useState<UnifiedAttachment | null>(null);

  const handleRefreshUrl = async (fileId: string) => {
    if (!fileId || refreshedIds.has(fileId)) return;
    setRefreshedIds((prev) => new Set(prev).add(fileId));
    const map = await refreshSignedMediaUrls([fileId]);
    if (map[fileId]) {
      setUrlOverrides((prev) => ({ ...prev, [fileId]: map[fileId] }));
    }
  };

  if (!attachments || attachments.length === 0) return null;

  return (
    <>
      <div className="space-y-2.5">
        {attachments.map((att) => {
          const override = att.fileId ? urlOverrides[att.fileId] : undefined;
          const mediaUrl = override?.fileUrl || resolveInitialUrl(att);
          const thumbUrl = override?.thumbnailUrl || resolveInitialThumb(att);

          if (att.kind === 'AUDIO') {
            return (
              <div key={att.id} className="relative">
                <AudioWaveformPlayer
                  attachment={att}
                  srcOverride={mediaUrl}
                  onMediaError={() => att.fileId && void handleRefreshUrl(att.fileId)}
                />
                {onRemove && (
                  <button
                    type="button"
                    disabled={removingId === att.id}
                    onClick={() => onRemove(att.id)}
                    className="absolute top-2.5 right-2.5 text-slate-400 hover:text-red-600 disabled:opacity-40 cursor-pointer"
                    aria-label="Remove audio attachment"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          }

          return (
            <div
              key={att.id}
              className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 border border-slate-200 bg-white rounded-lg p-2.5 sm:px-3"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                {att.kind === 'IMAGE' && thumbUrl ? (
                  <button
                    type="button"
                    onClick={() => setPreviewTarget(att)}
                    className="w-12 h-12 rounded-md overflow-hidden border border-slate-200 bg-slate-100 shrink-0 cursor-pointer"
                    aria-label={`Zoom ${att.name}`}
                  >
                    <img
                      src={thumbUrl}
                      alt={att.name}
                      className="w-full h-full object-cover"
                      onError={() => att.fileId && void handleRefreshUrl(att.fileId)}
                    />
                  </button>
                ) : att.kind === 'VIDEO' && thumbUrl ? (
                  <button
                    type="button"
                    onClick={() => setPreviewTarget(att)}
                    className="relative w-14 h-12 rounded-md overflow-hidden border border-slate-200 bg-slate-900 shrink-0 cursor-pointer"
                    aria-label={`Play ${att.name}`}
                  >
                    <img
                      src={thumbUrl}
                      alt={att.name}
                      className="w-full h-full object-cover opacity-85"
                      onError={() => att.fileId && void handleRefreshUrl(att.fileId)}
                    />
                    <span className="absolute inset-0 flex items-center justify-center">
                      <Play className="w-4 h-4 text-white fill-white drop-shadow" />
                    </span>
                  </button>
                ) : (
                  <div className="w-10 h-10 rounded-md bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                    {att.kind === 'IMAGE' ? (
                      <FileImage className="w-4 h-4 text-[#047857]" />
                    ) : att.kind === 'VIDEO' ? (
                      <FileVideo className="w-4 h-4 text-[#047857]" />
                    ) : (
                      <FileText className="w-4 h-4 text-slate-600" />
                    )}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{att.name}</p>
                    {att.scanStatus === 'CLEAN' && (
                      <ShieldCheck
                        className="w-3.5 h-3.5 text-[#047857] shrink-0"
                        aria-label="Security verified"
                      />
                    )}
                  </div>
                  <p className="text-xs text-slate-500 font-mono tabular-nums truncate">
                    {att.format.toUpperCase()} · {formatFileSize(att.sizeBytes)}
                    {att.durationSec ? ` · ${formatDuration(att.durationSec)}` : ''}
                    {att.uploadedBy ? ` · ${att.uploadedBy}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 ml-auto">
                {mediaUrl && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPreviewTarget(att)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-[#047857] border border-slate-200 rounded-md px-2 py-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Preview
                    </button>
                    <a
                      href={mediaUrl}
                      download={att.name}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#047857] hover:underline px-1.5 py-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Download</span>
                    </a>
                  </>
                )}
                {onRemove && (
                  <button
                    type="button"
                    disabled={removingId === att.id}
                    onClick={() => onRemove(att.id)}
                    className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-40 cursor-pointer"
                    aria-label="Remove file"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <MediaPreviewModal
        attachment={previewTarget}
        url={previewTarget?.fileId ? urlOverrides[previewTarget.fileId]?.fileUrl : undefined}
        thumbUrl={previewTarget?.fileId ? urlOverrides[previewTarget.fileId]?.thumbnailUrl : undefined}
        onClose={() => setPreviewTarget(null)}
        onRefreshUrl={(fileId) => void handleRefreshUrl(fileId)}
      />
    </>
  );
};

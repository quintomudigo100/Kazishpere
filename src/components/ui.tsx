import React, { useState } from 'react';
import { Briefcase, X } from 'lucide-react';

export const SafeImage: React.FC<{
  src?: string;
  alt: string;
  className?: string;
}> = ({ src, alt, className = '' }) => {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className={`flex flex-col items-center justify-center bg-slate-100 text-slate-400 ${className}`}>
        <Briefcase className="w-7 h-7 mb-1.5 opacity-60" />
        <span className="text-xs font-medium text-slate-500 px-3 text-center line-clamp-1">{alt}</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};

export const SectionHeader: React.FC<{
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-200">
    <div>
      <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">{title}</h1>
      {description && <p className="text-sm text-slate-600 mt-1 max-w-2xl">{description}</p>}
    </div>
    {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
  </div>
);

export const StatCell: React.FC<{
  label: string;
  value: string;
  detail?: string;
  tone?: 'default' | 'brand' | 'amber' | 'crimson';
}> = ({ label, value, detail, tone = 'default' }) => {
  const toneClass =
    tone === 'brand'
      ? 'text-[#047857]'
      : tone === 'amber'
        ? 'text-[#B45309]'
        : tone === 'crimson'
          ? 'text-[#B91C1C]'
          : 'text-slate-900';
  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={`text-xl font-semibold font-mono tabular-nums tracking-tight mt-1.5 ${toneClass}`}>
        {value}
      </p>
      {detail && <p className="text-xs text-slate-500 mt-1">{detail}</p>}
    </div>
  );
};

// Zero-pill semantic status text (always text, never hue alone)
export const StatusText: React.FC<{ status: string }> = ({ status }) => {
  const s = status.toUpperCase();
  let color = 'text-slate-600';
  if (['APPROVED', 'COMPLETED', 'RELEASED', 'PUBLISHED', 'ACTIVE', 'FUNDED', 'RESOLVED', 'AVAILABLE'].includes(s)) {
    color = 'text-[#047857]';
  } else if (['PENDING', 'PENDING_REVIEW', 'WAITING_PROVIDER', 'AWAITING_APPROVAL', 'SUBMITTED', 'PARTIAL', 'LOCKED', 'PAUSED'].includes(s)) {
    color = 'text-[#B45309]';
  } else if (['DISPUTED', 'REJECTED', 'CANCELLED', 'REFUNDED', 'EXPIRED', 'FAILED'].includes(s)) {
    color = 'text-[#B91C1C]';
  }
  const label = s.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  return <span className={`text-xs font-medium whitespace-nowrap ${color}`}>{label}</span>;
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="border border-slate-200 bg-white rounded-lg py-12 px-6 text-center">
    <p className="text-base font-semibold text-slate-900">{title}</p>
    <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">{description}</p>
    {action && <div className="mt-5 flex justify-center">{action}</div>}
  </div>
);

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, children }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1 rounded cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
};

export const InlineNotice: React.FC<{
  kind: 'error' | 'success' | 'info';
  message: string;
  onDismiss?: () => void;
}> = ({ kind, message, onDismiss }) => {
  if (!message) return null;
  const styles =
    kind === 'error'
      ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
      : kind === 'success'
        ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
        : 'bg-slate-50 border-slate-200 text-slate-700';
  return (
    <div className={`border rounded-lg px-4 py-3 text-sm flex items-start justify-between gap-3 ${styles}`}>
      <span>{message}</span>
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="opacity-70 hover:opacity-100 cursor-pointer shrink-0">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#F8F9FB]">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <h2 className="text-lg font-semibold text-slate-900">Something went wrong</h2>
            <p className="text-sm text-slate-600">{this.state.error.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer"
            >
              Reload page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

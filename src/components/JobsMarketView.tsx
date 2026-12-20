import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  CREDIT_VALUE_KSH,
  formatDateShort,
  formatKsh,
  getCategoryImage,
  KENYAN_LOCATIONS,
} from '../lib/constants.ts';
import { db } from '../lib/firebase.ts';
import { applyToJobAtomic, isLaunchDemoJob, recordAdEngagement } from '../lib/ledger.ts';
import type { AdCampaign, AppRoute, Job } from '../lib/types.ts';
import { AttachmentList } from './AudioModule.tsx';
import { EmptyState, InlineNotice, Modal, SafeImage, SectionHeader } from './ui.tsx';

export const JobsMarketView: React.FC<{
  promotedOnly?: boolean;
  initialSearch?: string;
  onNavigate: (route: AppRoute) => void;
}> = ({ promotedOnly = false, initialSearch = '', onNavigate }) => {
  const { firebaseUser, creditWallet, loginWithGoogle } = useAuth();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [campaigns, setCampaigns] = useState<Record<string, AdCampaign>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(initialSearch);
  const [modeFilter, setModeFilter] = useState<'ALL' | 'ONLINE' | 'OFFLINE' | 'SOCIAL_MEDIA'>('ALL');
  const [locationFilter, setLocationFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState<'RELEVANT' | 'HIGHEST_PAY' | 'NEWEST'>('RELEVANT');
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [coverNote, setCoverNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success' | 'info'; text: string } | null>(null);

  useEffect(() => {
    setSearch(initialSearch);
  }, [initialSearch]);

  const loadJobs = async () => {
    setLoading(true);
    try {
      const q = query(
        collection(db, 'jobs'),
        where('status', '==', 'PUBLISHED'),
        limit(80),
      );
      const snap = await getDocs(q);
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as Job)
        .filter((job) => !isLaunchDemoJob(job))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setJobs(rows);

      if (firebaseUser) {
        const cq = query(collection(db, 'ad_campaigns'), where('status', '==', 'ACTIVE'), limit(30));
        const cSnap = await getDocs(cq);
        const cmap: Record<string, AdCampaign> = {};
        cSnap.docs.forEach((d) => {
          const c = { id: d.id, ...d.data() } as AdCampaign;
          cmap[c.jobId] = c;
        });
        setCampaigns(cmap);
      }
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to load jobs.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadJobs();
  }, [firebaseUser?.uid]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = jobs.filter((job) => {
      if (promotedOnly && !job.isPromoted) return false;
      if (modeFilter !== 'ALL' && job.workMode !== modeFilter) return false;
      if (locationFilter !== 'ALL' && job.location !== locationFilter) return false;
      if (q) {
        const hay = `${job.title} ${job.category} ${job.description} ${job.location} ${(job.requiredSkills || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Fair rotation: promoted jobs rank above normal; among promoted, fewer impressions get priority
    return [...list].sort((a, b) => {
      if (a.isPromoted !== b.isPromoted) return Number(b.isPromoted) - Number(a.isPromoted);
      if (a.isPromoted && b.isPromoted) {
        const impA = campaigns[a.id]?.impressionsReceived ?? 0;
        const impB = campaigns[b.id]?.impressionsReceived ?? 0;
        if (impA !== impB) return impA - impB;
      }
      if (sortBy === 'HIGHEST_PAY') return b.paymentPerWorker - a.paymentPerWorker;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [jobs, promotedOnly, modeFilter, locationFilter, search, sortBy, campaigns]);

  const handleOpenJob = (job: Job) => {
    setSelectedJob(job);
    setCoverNote('');
    const camp = campaigns[job.id];
    if (camp && camp.status === 'ACTIVE') {
      void recordAdEngagement(camp, 1, true);
    }
  };

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJob) return;
    if (!firebaseUser) {
      await loginWithGoogle();
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await applyToJobAtomic(firebaseUser.uid, selectedJob, coverNote);
      setNotice({ kind: 'success', text: `Application submitted for "${selectedJob.title}". 1 credit deducted.` });
      setSelectedJob(null);
      await loadJobs();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Could not submit application.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={promotedOnly ? 'Promoted Jobs' : 'Jobs Market'}
        description={
          promotedOnly
            ? 'Paid job advertisements billed at KSh 200 (40 credits) per 1,000 impressions with fair rotation.'
            : 'Every published job is fully funded upfront in KSH escrow. Applying uses 1 credit (KSh 5).'
        }
        action={
          <button
            type="button"
            onClick={() => onNavigate('create-job')}
            className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] whitespace-nowrap cursor-pointer"
          >
            Post a Job
          </button>
        }
      />

      {notice && <InlineNotice kind={notice.kind} message={notice.text} onDismiss={() => setNotice(null)} />}

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search job title, skill, category, or city..."
            className="w-full h-10 pl-9 pr-3 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-[#047857]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-1 bg-slate-100 rounded-lg text-xs font-medium">
            {(['ALL', 'ONLINE', 'OFFLINE', 'SOCIAL_MEDIA'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setModeFilter(m)}
                className={`px-2.5 py-1.5 rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                  modeFilter === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m === 'ALL' ? 'All' : m === 'SOCIAL_MEDIA' ? 'Social' : m.charAt(0) + m.slice(1).toLowerCase()}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by location"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className="h-10 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
          >
            <option value="ALL">All Locations</option>
            {KENYAN_LOCATIONS.map((loc) => (
              <option key={loc} value={loc}>{loc}</option>
            ))}
          </select>

          <select
            aria-label="Sort jobs"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'RELEVANT' | 'HIGHEST_PAY' | 'NEWEST')}
            className="h-10 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
          >
            <option value="RELEVANT">Promoted First</option>
            <option value="HIGHEST_PAY">Highest Pay</option>
            <option value="NEWEST">Newest</option>
          </select>
        </div>
      </div>

      {/* Job Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          title={promotedOnly ? 'No active promoted jobs yet' : 'No matching jobs found'}
          description={
            promotedOnly
              ? 'Launch a campaign inside the Ad Manager to promote any published job here.'
              : 'Adjust your search filters or publish the first job on KaziSphere.'
          }
          action={
            <button
              type="button"
              onClick={() => onNavigate(promotedOnly ? 'ads' : 'create-job')}
              className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer"
            >
              {promotedOnly ? 'Open Ad Manager' : 'Post a Job'}
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((job) => {
            const camp = campaigns[job.id];
            return (
              <article
                key={job.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between hover:border-slate-300 transition-colors"
              >
                <div>
                  <div className="aspect-[16/9] bg-slate-100 overflow-hidden">
                    <SafeImage
                      src={job.imageUrl || getCategoryImage(job.category, job.workMode)}
                      alt={job.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      {job.isPromoted && <span className="font-semibold text-[#B45309]">Promoted</span>}
                      {job.isPromoted && <span aria-hidden="true">·</span>}
                      <span>{job.workMode === 'SOCIAL_MEDIA' ? 'Social Media' : job.workMode === 'OFFLINE' ? 'Offline' : 'Online'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{job.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{job.location}</span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 leading-snug">{job.title}</h3>
                    <p className="text-xs text-slate-600 line-clamp-2">{job.description}</p>
                    <div className="text-xs text-slate-500 pt-1">
                      By {job.creatorName || 'Creator'} · Deadline {formatDateShort(job.deadline)}
                      {job.attachments?.some((a) => a.kind === 'AUDIO') && ' · Includes audio brief'}
                    </div>
                  </div>
                </div>

                <div className="px-4 py-3.5 bg-slate-50/70 border-t border-slate-100 space-y-3">
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs font-mono tabular-nums">
                    <div className="text-slate-500">Pay / worker</div>
                    <div className="text-right font-semibold text-[#047857]">{formatKsh(job.paymentPerWorker)}</div>
                    <div className="text-slate-500">Positions</div>
                    <div className="text-right text-slate-800">
                      {job.acceptedCount}/{job.workersRequired} acc · {job.completedCount} done · {job.remainingPositions} left
                    </div>
                    <div className="text-slate-500">Escrow left</div>
                    <div className="text-right text-slate-800">
                      {formatKsh(job.remainingEscrow)} / {formatKsh(job.totalEscrow)}
                    </div>
                  </div>
                  {camp && promotedOnly && (
                    <p className="text-[11px] font-mono tabular-nums text-slate-500">
                      Expires {formatDateShort(camp.expiryDate)} · {camp.impressionsReceived.toLocaleString()} impressions
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={job.remainingPositions <= 0}
                    onClick={() => handleOpenJob(job)}
                    className="w-full h-9 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:bg-slate-300 cursor-pointer"
                  >
                    {job.remainingPositions > 0 ? 'View Details & Apply (1 credit)' : 'Positions Filled'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Job Details + Apply Modal */}
      <Modal
        open={Boolean(selectedJob)}
        onClose={() => setSelectedJob(null)}
        title={selectedJob?.title || 'Job Details'}
      >
        {selectedJob && (
          <form onSubmit={handleApply} className="space-y-4">
            <div className="text-xs text-slate-500 flex flex-wrap gap-1.5">
              {selectedJob.isPromoted && <span className="font-semibold text-[#B45309]">Promoted</span>}
              {selectedJob.isPromoted && <span>·</span>}
              <span>{selectedJob.category}</span>
              <span>·</span>
              <span>{selectedJob.location}</span>
              <span>·</span>
              <span>Deadline {formatDateShort(selectedJob.deadline)}</span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center border border-slate-200 rounded-lg p-3 bg-slate-50">
              <div>
                <p className="text-[11px] text-slate-500">Gross / Worker</p>
                <p className="text-sm font-mono tabular-nums font-semibold text-slate-900">
                  {formatKsh(selectedJob.paymentPerWorker)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">5% Completion Fee</p>
                <p className="text-sm font-mono tabular-nums font-medium text-slate-700">
                  {formatKsh(selectedJob.paymentPerWorker * 0.05)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Net You Earn</p>
                <p className="text-sm font-mono tabular-nums font-semibold text-[#047857]">
                  {formatKsh(selectedJob.paymentPerWorker * 0.95)}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-800">Description</p>
              <p className="text-sm text-slate-600 whitespace-pre-line">{selectedJob.description}</p>
            </div>

            {selectedJob.instructions && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-slate-800">Instructions</p>
                <p className="text-sm text-slate-600 whitespace-pre-line">{selectedJob.instructions}</p>
              </div>
            )}

            {selectedJob.attachments && selectedJob.attachments.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-800">Attachments & Audio Briefs</p>
                <AttachmentList attachments={selectedJob.attachments} />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-800">Application Note</label>
              <textarea
                rows={3}
                value={coverNote}
                onChange={(e) => setCoverNote(e.target.value)}
                placeholder="Briefly describe your relevant experience or turnaround time..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-[#047857]"
              />
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
              <span>Application cost: 1 credit (KSh {CREDIT_VALUE_KSH})</span>
              <span className="font-mono tabular-nums">
                Your credits: {creditWallet?.availableCredits ?? 0}
              </span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setSelectedJob(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Submitting...' : firebaseUser ? 'Apply (1 credit)' : 'Sign in to Apply'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { Search, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { AI_CATEGORY_NAME, AI_PROJECT_TYPES } from '../lib/aiCatalog.ts';
import {
  CATEGORY_NAMES,
  COMPLETION_DURATIONS,
  computeSmartMatch,
  EXPERIENCE_LEVELS,
  getSubcategoriesForCategory,
  matchesCategoryFilter,
  matchesLocationTypeFilter,
  URGENCY_OPTIONS,
} from '../lib/categories.ts';
import {
  CREDIT_VALUE_KSH,
  formatDateShort,
  formatKsh,
  getCategoryImage,
  KENYAN_LOCATIONS,
} from '../lib/constants.ts';
import { db } from '../lib/firebase.ts';
import { applyToJobAtomic, isLaunchDemoJob, recordAdEngagement } from '../lib/ledger.ts';
import type {
  AdCampaign,
  AppRoute,
  Job,
  JobEscrowAllocation,
} from '../lib/types.ts';
import { AttachmentList } from './AudioModule.tsx';
import { EmptyState, InlineNotice, Modal, SafeImage, SectionHeader } from './ui.tsx';

type LocationTypeFilter = 'ALL' | 'REMOTE' | 'PHYSICAL' | 'HYBRID' | 'SOCIAL_MEDIA';
type PayRangeFilter = 'ALL' | 'UNDER_1000' | '1000_5000' | '5000_20000' | 'OVER_20000';
type SortMode = 'RELEVANT' | 'SMART_MATCH' | 'HIGHEST_PAY' | 'NEWEST';

function formatWorkArrangement(job: Job): string {
  if (job.locationType === 'HYBRID' || job.workMode === 'HYBRID') return 'Hybrid';
  if (job.workMode === 'SOCIAL_MEDIA') return 'Social Media';
  if (job.locationType === 'PHYSICAL' || job.workMode === 'OFFLINE') return 'Physical';
  return 'Remote';
}

function formatExperienceLabel(level?: string): string {
  if (!level || level === 'ANY') return 'Any level';
  const found = EXPERIENCE_LEVELS.find((e) => e.value === level);
  return found ? found.label : level;
}

export const JobsMarketView: React.FC<{
  promotedOnly?: boolean;
  initialSearch?: string;
  initialCategory?: string;
  onNavigate: (route: AppRoute) => void;
}> = ({ promotedOnly = false, initialSearch = '', initialCategory = 'ALL', onNavigate }) => {
  const { firebaseUser, account, creditWallet, loginWithGoogle } = useAuth();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [campaigns, setCampaigns] = useState<Record<string, AdCampaign>>({});
  const [completedCategories, setCompletedCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState(initialSearch);
  const [categoryFilter, setCategoryFilter] = useState(initialCategory || 'ALL');
  const [subcategoryFilter, setSubcategoryFilter] = useState('ALL');
  const [locationTypeFilter, setLocationTypeFilter] = useState<LocationTypeFilter>('ALL');
  const [locationFilter, setLocationFilter] = useState('ALL');
  const [payRangeFilter, setPayRangeFilter] = useState<PayRangeFilter>('ALL');
  const [skillFilter, setSkillFilter] = useState('');
  const [durationFilter, setDurationFilter] = useState('ALL');
  const [urgencyFilter, setUrgencyFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState<SortMode>('RELEVANT');
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  const [aiMatching, setAiMatching] = useState(false);
  const [aiMatchSource, setAiMatchSource] = useState<'none' | 'gemini' | 'heuristic'>('none');
  const [aiMatches, setAiMatches] = useState<
    Record<string, { aiBoostScore: number; summary: string }>
  >({});

  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [coverNote, setCoverNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success' | 'info'; text: string } | null>(null);

  useEffect(() => {
    setSearch(initialSearch);
  }, [initialSearch]);

  useEffect(() => {
    setCategoryFilter(initialCategory || 'ALL');
    setSubcategoryFilter('ALL');
  }, [initialCategory]);

  const loadJobs = async () => {
    setLoading(true);
    try {
      const q = query(
        collection(db, 'jobs'),
        where('status', '==', 'PUBLISHED'),
        limit(120),
      );
      const snap = await getDocs(q);
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as Job)
        .filter((job) => !isLaunchDemoJob(job))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setJobs(rows);

      if (firebaseUser) {
        const [cSnap, allocSnap] = await Promise.all([
          getDocs(query(collection(db, 'ad_campaigns'), where('status', '==', 'ACTIVE'), limit(30))),
          getDocs(query(collection(db, 'job_escrow_allocations'), where('workerId', '==', firebaseUser.uid), limit(40))),
        ]);
        const cmap: Record<string, AdCampaign> = {};
        cSnap.docs.forEach((d) => {
          const c = { id: d.id, ...d.data() } as AdCampaign;
          cmap[c.jobId] = c;
        });
        setCampaigns(cmap);

        const jobById = new Map(rows.map((j) => [j.id, j]));
        const doneCats = new Set<string>();
        allocSnap.docs.forEach((d) => {
          const alloc = d.data() as JobEscrowAllocation;
          if (alloc.status === 'RELEASED' || alloc.status === 'APPROVED') {
            const matched = jobById.get(alloc.jobId);
            if (matched?.category) doneCats.add(matched.category);
            if (matched?.subcategory) doneCats.add(matched.subcategory);
          }
        });
        setCompletedCategories(Array.from(doneCats));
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

  const subcategoriesForSelected = useMemo(() => {
    if (categoryFilter === 'ALL') return [];
    return getSubcategoriesForCategory(categoryFilter);
  }, [categoryFilter]);

  const availableLocations = useMemo(() => {
    const set = new Set<string>(KENYAN_LOCATIONS);
    jobs.forEach((j) => {
      if (j.location && j.location.trim()) set.add(j.location.trim());
    });
    return Array.from(set);
  }, [jobs]);

  const smartMatchByJobId = useMemo(() => {
    const map: Record<
      string,
      { score: number; reasons: string[]; matchedSkills: string[]; aiSummary?: string }
    > = {};
    if (!account) return map;
    for (const job of jobs) {
      const base = computeSmartMatch(job, account, completedCategories);
      const ai = aiMatches[job.id];
      if (ai) {
        const blendedScore = Math.min(99, Math.max(10, Math.round(base.score * 0.45 + ai.aiBoostScore * 0.55)));
        map[job.id] = {
          score: blendedScore,
          reasons: base.reasons,
          matchedSkills: base.matchedSkills,
          aiSummary: ai.summary,
        };
      } else {
        map[job.id] = base;
      }
    }
    return map;
  }, [jobs, account, completedCategories, aiMatches]);

  const hasActiveFilters = Boolean(
    search.trim() ||
      categoryFilter !== 'ALL' ||
      subcategoryFilter !== 'ALL' ||
      locationTypeFilter !== 'ALL' ||
      locationFilter !== 'ALL' ||
      payRangeFilter !== 'ALL' ||
      skillFilter.trim() ||
      durationFilter !== 'ALL' ||
      urgencyFilter !== 'ALL',
  );

  const clearAllFilters = () => {
    setSearch('');
    setCategoryFilter('ALL');
    setSubcategoryFilter('ALL');
    setLocationTypeFilter('ALL');
    setLocationFilter('ALL');
    setPayRangeFilter('ALL');
    setSkillFilter('');
    setDurationFilter('ALL');
    setUrgencyFilter('ALL');
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sk = skillFilter.trim().toLowerCase();
    const list = jobs.filter((job) => {
      if (promotedOnly && !job.isPromoted) return false;
      if (!matchesCategoryFilter(job, categoryFilter, subcategoryFilter)) return false;
      if (!matchesLocationTypeFilter(job, locationTypeFilter)) return false;
      if (locationFilter !== 'ALL' && job.location.toLowerCase() !== locationFilter.toLowerCase()) {
        return false;
      }
      if (payRangeFilter === 'UNDER_1000' && job.paymentPerWorker >= 1000) return false;
      if (payRangeFilter === '1000_5000' && (job.paymentPerWorker < 1000 || job.paymentPerWorker > 5000)) {
        return false;
      }
      if (payRangeFilter === '5000_20000' && (job.paymentPerWorker <= 5000 || job.paymentPerWorker > 20000)) {
        return false;
      }
      if (payRangeFilter === 'OVER_20000' && job.paymentPerWorker <= 20000) return false;
      if (durationFilter !== 'ALL' && (job.expectedCompletionTime || '') !== durationFilter) {
        return false;
      }
      if (urgencyFilter !== 'ALL' && (job.urgency || 'STANDARD') !== urgencyFilter) {
        return false;
      }
      if (sk) {
        const skillHay = `${(job.requiredSkills || []).join(' ')} ${job.subcategory || ''} ${job.title}`.toLowerCase();
        if (!skillHay.includes(sk)) return false;
      }
      if (q) {
        const hay = `${job.title} ${job.category} ${job.subcategory || ''} ${job.jobType || ''} ${job.description} ${job.location} ${job.requiredTools || ''} ${(job.requiredSkills || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'SMART_MATCH' && account) {
        const scoreA = smartMatchByJobId[a.id]?.score ?? 0;
        const scoreB = smartMatchByJobId[b.id]?.score ?? 0;
        if (scoreA !== scoreB) return scoreB - scoreA;
      }
      if (sortBy === 'RELEVANT') {
        if (a.isPromoted !== b.isPromoted) return Number(b.isPromoted) - Number(a.isPromoted);
        if (a.isPromoted && b.isPromoted) {
          const impA = campaigns[a.id]?.impressionsReceived ?? 0;
          const impB = campaigns[b.id]?.impressionsReceived ?? 0;
          if (impA !== impB) return impA - impB;
        }
      }
      if (sortBy === 'HIGHEST_PAY') return b.paymentPerWorker - a.paymentPerWorker;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [
    jobs,
    promotedOnly,
    categoryFilter,
    subcategoryFilter,
    locationTypeFilter,
    locationFilter,
    payRangeFilter,
    durationFilter,
    urgencyFilter,
    skillFilter,
    search,
    sortBy,
    campaigns,
    account,
    smartMatchByJobId,
  ]);

  const handleRunSmartMatch = async () => {
    if (!firebaseUser || !account) {
      await loginWithGoogle();
      return;
    }
    if (jobs.length === 0) return;

    setAiMatching(true);
    setSortBy('SMART_MATCH');
    try {
      const token = await firebaseUser.getIdToken();
      const candidateJobs = jobs.slice(0, 25).map((j) => ({
        id: j.id,
        title: j.title,
        category: j.category,
        subcategory: j.subcategory,
        workMode: j.workMode,
        locationType: j.locationType,
        location: j.location,
        requiredSkills: j.requiredSkills,
        experienceLevel: j.experienceLevel,
        urgency: j.urgency,
        paymentPerWorker: j.paymentPerWorker,
        expectedCompletionTime: j.expectedCompletionTime,
      }));
      const resp = await fetch('/api/jobs/smart-match', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          profile: {
            skills: account.skills || [],
            bio: account.bio || '',
            experience: account.experience || '',
            location: account.location || '',
            jobsCompleted: account.jobsCompleted || 0,
            rating: account.rating ?? 5,
            completedCategories,
          },
          jobs: candidateJobs,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          source?: 'gemini' | 'heuristic';
          matches?: { jobId: string; aiBoostScore: number; summary: string }[];
        };
        const nextMap: Record<string, { aiBoostScore: number; summary: string }> = {};
        (data.matches || []).forEach((m) => {
          nextMap[m.jobId] = { aiBoostScore: m.aiBoostScore, summary: m.summary };
        });
        setAiMatches(nextMap);
        setAiMatchSource(data.source === 'gemini' && Object.keys(nextMap).length > 0 ? 'gemini' : 'heuristic');
      } else {
        setAiMatchSource('heuristic');
      }
    } catch {
      setAiMatchSource('heuristic');
    } finally {
      setAiMatching(false);
    }
  };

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
            : `Explore ${CATEGORY_NAMES.length} categories including AI & Automation, Online, Offline, Hybrid, and Social Media work with upfront escrow protection.`
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={aiMatching || jobs.length === 0}
              onClick={() => void handleRunSmartMatch()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-[#047857] bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4" />
              {aiMatching ? 'Matching...' : 'Smart Match Jobs'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('create-job')}
              className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] whitespace-nowrap cursor-pointer"
            >
              Post a Job
            </button>
          </div>
        }
      />

      {notice && <InlineNotice kind={notice.kind} message={notice.text} onDismiss={() => setNotice(null)} />}

      {sortBy === 'SMART_MATCH' && account && (
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg px-4 py-2.5 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Smart Matching active</strong>
            {aiMatchSource === 'gemini' ? ' (AI + Profile Scoring)' : ' (Skills, Completed History, Ratings & Location)'}
            {account.skills?.length ? ` · Skills: ${account.skills.slice(0, 4).join(', ')}` : ' · Add skills & location in Profile for sharper matches'}
          </span>
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="font-medium text-[#047857] hover:underline cursor-pointer"
          >
            Update Profile Skills
          </button>
        </div>
      )}

      {/* Search & Multi-Facet Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search job title, skill, category, tools, or city..."
              className="w-full h-10 pl-9 pr-3 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-[#047857]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center p-1 bg-slate-100 rounded-lg text-xs font-medium">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'REMOTE', label: 'Remote' },
                  { id: 'PHYSICAL', label: 'Physical' },
                  { id: 'HYBRID', label: 'Hybrid' },
                  { id: 'SOCIAL_MEDIA', label: 'Social' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLocationTypeFilter(tab.id)}
                  className={`px-2.5 py-1.5 rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                    locationTypeFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Sort jobs"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortMode)}
              className="h-10 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
            >
              <option value="RELEVANT">Promoted First</option>
              <option value="SMART_MATCH">Best Smart Match</option>
              <option value="HIGHEST_PAY">Highest Pay</option>
              <option value="NEWEST">Newest</option>
            </select>

            <button
              type="button"
              onClick={() => setShowMoreFilters((v) => !v)}
              className="inline-flex items-center gap-1.5 h-10 px-3 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {showMoreFilters ? 'Hide Filters' : 'More Filters'}
            </button>
          </div>
        </div>

        {/* Category, Subcategory, Location & Pay Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setSubcategoryFilter('ALL');
            }}
            className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
          >
            <option value="ALL">All Categories ({CATEGORY_NAMES.length} Sectors)</option>
            {CATEGORY_NAMES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by subcategory"
            value={subcategoryFilter}
            disabled={categoryFilter === 'ALL'}
            onChange={(e) => setSubcategoryFilter(e.target.value)}
            className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700 disabled:bg-slate-50 disabled:text-slate-400"
          >
            <option value="ALL">
              {categoryFilter === 'ALL' ? 'Select category for subcategories' : 'All Subcategories'}
            </option>
            {subcategoriesForSelected.map((sub) => (
              <option key={sub.name} value={sub.name}>
                {sub.group ? `${sub.group} — ${sub.name}` : sub.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by location"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
          >
            <option value="ALL">All Locations</option>
            {availableLocations.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by payment amount"
            value={payRangeFilter}
            onChange={(e) => setPayRangeFilter(e.target.value as PayRangeFilter)}
            className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
          >
            <option value="ALL">Any Pay Amount</option>
            <option value="UNDER_1000">Under KSh 1,000</option>
            <option value="1000_5000">KSh 1,000 – 5,000</option>
            <option value="5000_20000">KSh 5,001 – 20,000</option>
            <option value="OVER_20000">Above KSh 20,000</option>
          </select>
        </div>

        {/* Extended Filters Row: Skills Required, Duration, Urgency */}
        {showMoreFilters && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 border-t border-slate-100">
            <input
              type="text"
              value={skillFilter}
              onChange={(e) => setSkillFilter(e.target.value)}
              placeholder="Filter by required skill (e.g. React, Welding)"
              className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
            />
            <select
              aria-label="Filter by duration"
              value={durationFilter}
              onChange={(e) => setDurationFilter(e.target.value)}
              className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
            >
              <option value="ALL">Any Duration</option>
              {COMPLETION_DURATIONS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by urgency"
              value={urgencyFilter}
              onChange={(e) => setUrgencyFilter(e.target.value)}
              className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
            >
              <option value="ALL">Any Urgency</option>
              {URGENCY_OPTIONS.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>
            Showing <strong className="text-slate-800">{filtered.length}</strong> open listing{filtered.length === 1 ? '' : 's'}
            {categoryFilter !== 'ALL' ? ` in ${categoryFilter}` : ''}
            {subcategoryFilter !== 'ALL' ? ` · ${subcategoryFilter}` : ''}
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="font-medium text-[#047857] hover:underline cursor-pointer"
            >
              Clear all filters
            </button>
          )}
        </div>

        {categoryFilter === AI_CATEGORY_NAME && (
          <div className="bg-emerald-50/60 border border-emerald-200 rounded-lg px-3.5 py-2 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2">
            <span>Looking for verified AI builders, AI skill assessments, or AI training courses?</span>
            <button
              type="button"
              onClick={() => onNavigate('ai-marketplace')}
              className="font-semibold text-[#047857] hover:underline cursor-pointer"
            >
              Open AI &amp; Automation Hub →
            </button>
          </div>
        )}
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
              : 'Adjust your category, location, skill, or pay filters or publish the first job in this sector.'
          }
          action={
            hasActiveFilters ? (
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Reset Filters
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate(promotedOnly ? 'ads' : 'create-job')}
                className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer"
              >
                {promotedOnly ? 'Open Ad Manager' : 'Post a Job'}
              </button>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((job) => {
            const camp = campaigns[job.id];
            const match = account ? smartMatchByJobId[job.id] : undefined;
            return (
              <article
                key={job.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between hover:border-slate-300 transition-colors"
              >
                <div>
                  <div className="aspect-[16/9] bg-slate-100 overflow-hidden">
                    <SafeImage
                      src={job.imageUrl || getCategoryImage(job.category, job.workMode, job.subcategory)}
                      alt={job.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-4 space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      {job.isPromoted && <span className="font-semibold text-[#B45309]">Promoted</span>}
                      {job.isPromoted && <span aria-hidden="true">·</span>}
                      {job.urgency && job.urgency !== 'STANDARD' && (
                        <>
                          <span className="font-semibold text-[#B91C1C]">
                            {job.urgency === 'IMMEDIATE' ? 'Immediate' : 'Urgent'}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>{formatWorkArrangement(job)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{job.category}</span>
                      {job.subcategory && job.subcategory !== job.category && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{job.subcategory}</span>
                        </>
                      )}
                    </div>

                    <h3 className="text-base font-semibold text-slate-900 leading-snug">{job.title}</h3>
                    <p className="text-xs text-slate-600 line-clamp-2">{job.description}</p>

                    {match && match.score > 0 && (
                      <div className="text-xs text-[#047857] font-medium pt-0.5">
                        {match.score}% Match
                        {match.aiSummary
                          ? ` · ${match.aiSummary}`
                          : match.reasons.length > 0
                            ? ` · ${match.reasons[0]}`
                            : ''}
                      </div>
                    )}

                    {job.requiredSkills && job.requiredSkills.length > 0 && (
                      <p className="text-[11px] text-slate-500 truncate">
                        Skills: {job.requiredSkills.slice(0, 4).join(' · ')}
                        {job.requiredSkills.length > 4 ? ` +${job.requiredSkills.length - 4}` : ''}
                      </p>
                    )}

                    {job.aiToolsRequired && job.aiToolsRequired.length > 0 && (
                      <p className="text-[11px] text-slate-500 truncate">
                        AI Tools: {job.aiToolsRequired.slice(0, 4).join(' · ')}
                        {job.aiProjectType ? ` · ${AI_PROJECT_TYPES.find((p) => p.value === job.aiProjectType)?.label || job.aiProjectType}` : ''}
                      </p>
                    )}

                    <div className="text-xs text-slate-500 pt-0.5">
                      {job.location}
                      {job.expectedCompletionTime ? ` · ${job.expectedCompletionTime}` : ''}
                      {` · Deadline ${formatDateShort(job.deadline)}`}
                      {job.attachments?.some((a) => a.kind === 'AUDIO') && ' · Audio brief'}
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
              {selectedJob.subcategory && selectedJob.subcategory !== selectedJob.category && (
                <>
                  <span>·</span>
                  <span>{selectedJob.subcategory}</span>
                </>
              )}
              <span>·</span>
              <span>{formatWorkArrangement(selectedJob)}</span>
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

            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs border border-slate-200 rounded-lg p-3">
              <div>
                <span className="text-slate-500">Experience:</span>{' '}
                <strong className="text-slate-800">{formatExperienceLabel(selectedJob.experienceLevel)}</strong>
              </div>
              <div>
                <span className="text-slate-500">Duration:</span>{' '}
                <strong className="text-slate-800">{selectedJob.expectedCompletionTime || 'Flexible'}</strong>
              </div>
              <div>
                <span className="text-slate-500">Payment Method:</span>{' '}
                <strong className="text-slate-800">{selectedJob.paymentType || 'Fixed Escrow (Per Worker)'}</strong>
              </div>
              <div>
                <span className="text-slate-500">Urgency:</span>{' '}
                <strong className="text-slate-800">{selectedJob.urgency || 'STANDARD'}</strong>
              </div>
              {selectedJob.requiredSkills && selectedJob.requiredSkills.length > 0 && (
                <div className="col-span-2">
                  <span className="text-slate-500">Required Skills:</span>{' '}
                  <span className="text-slate-800 font-medium">{selectedJob.requiredSkills.join(', ')}</span>
                </div>
              )}
              {selectedJob.requiredTools && (
                <div className="col-span-2">
                  <span className="text-slate-500">Tools / Equipment:</span>{' '}
                  <span className="text-slate-800">{selectedJob.requiredTools}</span>
                </div>
              )}
              {selectedJob.aiToolsRequired && selectedJob.aiToolsRequired.length > 0 && (
                <div className="col-span-2">
                  <span className="text-slate-500">AI Tools Required:</span>{' '}
                  <span className="text-slate-800 font-medium">{selectedJob.aiToolsRequired.join(', ')}</span>
                </div>
              )}
              {selectedJob.aiProjectType && (
                <div>
                  <span className="text-slate-500">AI Project Type:</span>{' '}
                  <strong className="text-slate-800">
                    {AI_PROJECT_TYPES.find((p) => p.value === selectedJob.aiProjectType)?.label || selectedJob.aiProjectType}
                  </strong>
                </div>
              )}
              {selectedJob.aiDifficultyLevel && (
                <div>
                  <span className="text-slate-500">AI Level:</span>{' '}
                  <strong className="text-slate-800">{selectedJob.aiDifficultyLevel}</strong>
                </div>
              )}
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

            {selectedJob.evidenceRequirements && (
              <div className="space-y-1">
                <p className="text-xs font-semibold text-slate-800">Expected Proof / Deliverables</p>
                <p className="text-xs text-slate-600">{selectedJob.evidenceRequirements}</p>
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

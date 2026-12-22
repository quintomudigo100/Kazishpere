import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import {
  Award,
  Bot,
  Briefcase,
  CheckCircle2,
  ExternalLink,
  GraduationCap,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  AI_ASSESSMENT_TRACKS,
  AI_CATEGORY_DESCRIPTION,
  AI_CATEGORY_NAME,
  AI_EXPERIENCE_LEVELS,
  AI_PROJECT_TYPES,
  AI_REVENUE_PRICING,
  AI_SUBCATEGORIES,
  AI_TOOLS_CATALOG,
  AI_VERIFICATION_BADGES,
  AI_WORKER_SKILLS,
} from '../lib/aiCatalog.ts';
import {
  CREDIT_VALUE_KSH,
  formatDateShort,
  formatKsh,
  getCategoryImage,
  KENYAN_LOCATIONS,
  PLATFORM_IMAGES,
} from '../lib/constants.ts';
import { db } from '../lib/firebase.ts';
import {
  addAiPortfolioItem,
  applyToJobAtomic,
  createAiTrainingCourse,
  deleteAiPortfolioItem,
  enrollAiTrainingCourseAtomic,
  isLaunchDemoJob,
  purchaseAiBusinessSubscriptionAtomic,
  purchaseFeaturedAiProAtomic,
  saveAiWorkerProfileAtomic,
  sendPrivateMessage,
  submitAiVerificationAtomic,
  syncAiCatalogToFirestore,
} from '../lib/ledger.ts';
import type {
  AiBadgeLevel,
  AiDifficultyLevel,
  AiPortfolioItem,
  AiTrainingCourse,
  AiWorkerProfile,
  AppRoute,
  Job,
  UnifiedAttachment,
} from '../lib/types.ts';
import { AttachmentList, UnifiedAttachmentUploader } from './AudioModule.tsx';
import { EmptyState, InlineNotice, Modal, SafeImage, SectionHeader } from './ui.tsx';

type AiTab = 'jobs' | 'talent' | 'profile' | 'training';
type PayRange = 'ALL' | 'UNDER_2000' | '2000_10000' | '10000_50000' | 'OVER_50000';

const BADGE_STYLE: Record<AiBadgeLevel, string> = {
  NONE: 'text-slate-500 border-slate-200 bg-slate-50',
  BEGINNER_VERIFIED: 'text-emerald-800 border-emerald-200 bg-emerald-50',
  PROFESSIONAL_VERIFIED: 'text-blue-800 border-blue-200 bg-blue-50',
  EXPERT_VERIFIED: 'text-purple-800 border-purple-200 bg-purple-50',
  AGENT_BUILDER_VERIFIED: 'text-amber-800 border-amber-300 bg-amber-50',
};

const aiProfileSchema = z.object({
  headline: z.string().trim().min(4, 'Headline must be at least 4 characters').max(160),
  bio: z.string().trim().min(10, 'Add a concise bio (at least 10 characters)').max(1000),
  ai_experience_level: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'EXPERT']),
  location: z.string().trim().min(2, 'Location is required').max(100),
  availability: z.enum(['AVAILABLE', 'BUSY', 'UNAVAILABLE']),
  hourly_rate_ksh: z.coerce.number().min(100, 'Minimum rate is KSH 100').max(500_000),
});

type AiProfileFormValues = z.infer<typeof aiProfileSchema>;

const portfolioSchema = z.object({
  title: z.string().trim().min(3, 'Project title is required').max(140),
  description: z.string().trim().min(10, 'Describe what you built and achieved').max(2000),
  category: z.string().trim().min(2).max(80),
  completion_date: z.string().trim().min(4).max(40),
  file_type: z.enum(['IMAGE', 'VIDEO', 'AUDIO', 'PDF', 'DOCUMENT', 'CODE_REPO', 'AI_DEMO']),
  external_url: z.string().trim().max(1000).optional(),
});

type PortfolioFormValues = z.infer<typeof portfolioSchema>;

const courseSchema = z.object({
  title: z.string().trim().min(4, 'Course title is required').max(140),
  description: z.string().trim().min(15, 'Add a clear course outline').max(1500),
  category: z.string().trim().min(2).max(80),
  format: z.enum(['LIVE_WORKSHOP', 'COHORT', 'SELF_PACED']),
  price_ksh: z.coerce.number().min(0).max(500_000),
});

type CourseFormValues = z.infer<typeof courseSchema>;

function getProjectTypeLabel(pt?: string): string {
  const match = AI_PROJECT_TYPES.find((p) => p.value === pt);
  return match ? match.label : 'One-time project';
}

function getDifficultyLabel(lvl?: string): string {
  const match = AI_EXPERIENCE_LEVELS.find((l) => l.value === lvl);
  return match ? match.label : 'Intermediate';
}

export const AiMarketplaceView: React.FC<{
  onNavigate: (route: AppRoute, search?: string, category?: string) => void;
}> = ({ onNavigate }) => {
  const { firebaseUser, account, creditWallet, isAdmin, loginWithGoogle } = useAuth();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<AiTab>('jobs');
  const [notice, setNotice] = useState<{ kind: 'error' | 'success' | 'info'; text: string } | null>(null);

  // Browse AI Jobs Filters
  const [jobSearch, setJobSearch] = useState('');
  const [subFilter, setSubFilter] = useState('ALL');
  const [skillFilter, setSkillFilter] = useState('ALL');
  const [toolFilter, setToolFilter] = useState('ALL');
  const [difficultyFilter, setDifficultyFilter] = useState('ALL');
  const [projectTypeFilter, setProjectTypeFilter] = useState('ALL');
  const [locationTypeFilter, setLocationTypeFilter] = useState<'ALL' | 'REMOTE' | 'PHYSICAL' | 'HYBRID'>('ALL');
  const [payRange, setPayRange] = useState<PayRange>('ALL');
  const [minRatingFilter, setMinRatingFilter] = useState<number>(0);

  // AI Job Recommendation State
  const [jobRecs, setJobRecs] = useState<
    Record<string, { score: number; reasons: string[] }>
  >({});
  const [jobRecSource, setJobRecSource] = useState<'none' | 'gemini' | 'heuristic'>('none');

  // Job Apply Modal State
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [coverNote, setCoverNote] = useState('');
  const [applying, setApplying] = useState(false);

  // Talent Discovery & Matching State
  const [talentSearch, setTalentSearch] = useState('');
  const [talentSkillFilter, setTalentSkillFilter] = useState('ALL');
  const [talentToolFilter, setTalentToolFilter] = useState('ALL');
  const [talentExpFilter, setTalentExpFilter] = useState('ALL');
  const [talentBadgeFilter, setTalentBadgeFilter] = useState('ALL');
  const [talentMinRating, setTalentMinRating] = useState(0);
  const [matchJobId, setMatchJobId] = useState('CUSTOM');
  const [customSpecTitle, setCustomSpecTitle] = useState('');
  const [customSpecSubcategory, setCustomSpecSubcategory] = useState<string>(AI_SUBCATEGORIES[0].name);
  const [customSpecTools, setCustomSpecTools] = useState<string[]>(['OpenAI API', 'LangChain']);
  const [workerMatchMap, setWorkerMatchMap] = useState<
    Record<string, { score: number; reasons: string[] }>
  >({});
  const [workerMatchSource, setWorkerMatchSource] = useState<'none' | 'gemini' | 'heuristic'>('none');

  // Worker Portfolio Viewer & Direct Message Modal
  const [viewingWorker, setViewingWorker] = useState<AiWorkerProfile | null>(null);
  const [inviteMessage, setInviteMessage] = useState('');
  const [sendingInvite, setSendingInvite] = useState(false);

  // Worker AI Profile & Portfolio Editor State
  const [selectedSkills, setSelectedSkills] = useState<string[]>(['ChatGPT', 'OpenAI API']);
  const [selectedTools, setSelectedTools] = useState<string[]>(['ChatGPT', 'Make']);
  const [portfolioTools, setPortfolioTools] = useState<string[]>(['OpenAI API', 'Python AI']);
  const [portfolioAttachments, setPortfolioAttachments] = useState<UnifiedAttachment[]>([]);
  const [profileInitializedUid, setProfileInitializedUid] = useState<string>('');

  // AI Assessment Modal State
  const [activeTrackBadge, setActiveTrackBadge] = useState<AiBadgeLevel | null>(null);
  const [assessmentAnswers, setAssessmentAnswers] = useState<Record<string, number>>({});
  const [verifyingTrack, setVerifyingTrack] = useState(false);

  // AI Training Course Tools
  const [courseTools, setCourseTools] = useState<string[]>(['ChatGPT', 'n8n']);
  const [courseModalOpen, setCourseModalOpen] = useState(false);

  // ---- Queries (TanStack React Query) ----
  const aiJobsQuery = useQuery({
    queryKey: ['ai_jobs'],
    queryFn: async () => {
      const snap = await getDocs(
        query(collection(db, 'jobs'), where('category', '==', AI_CATEGORY_NAME), limit(120)),
      );
      return snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as Job)
        .filter((j) => j.status === 'PUBLISHED' && !isLaunchDemoJob(j))
        .sort((a, b) => {
          if (Boolean(a.isPremiumAiListing) !== Boolean(b.isPremiumAiListing)) {
            return Number(Boolean(b.isPremiumAiListing)) - Number(Boolean(a.isPremiumAiListing));
          }
          if (a.isPromoted !== b.isPromoted) return Number(b.isPromoted) - Number(a.isPromoted);
          return (b.createdAt || '').localeCompare(a.createdAt || '');
        });
    },
  });

  const aiWorkersQuery = useQuery({
    queryKey: ['ai_worker_profiles'],
    queryFn: async () => {
      const snap = await getDocs(query(collection(db, 'ai_worker_profiles'), limit(100)));
      return snap.docs
        .map((d) => d.data() as AiWorkerProfile)
        .sort((a, b) => {
          if (Boolean(a.is_featured) !== Boolean(b.is_featured)) {
            return Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured));
          }
          return (b.rating || 0) - (a.rating || 0);
        });
    },
  });

  const myAiProfileQuery = useQuery({
    queryKey: ['my_ai_profile', account?.uid],
    enabled: Boolean(account?.uid),
    queryFn: async () => {
      if (!account?.uid) return null;
      const [profSnap, portSnap] = await Promise.all([
        getDoc(doc(db, 'ai_worker_profiles', account.uid)),
        getDocs(query(collection(db, 'ai_portfolios'), where('worker_id', '==', account.uid), limit(40))),
      ]);
      const prof = profSnap.exists() ? (profSnap.data() as AiWorkerProfile) : null;
      const portfolios = portSnap.docs
        .map((d) => d.data() as AiPortfolioItem)
        .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
      return { prof, portfolios };
    },
  });

  const viewingWorkerPortfoliosQuery = useQuery({
    queryKey: ['worker_portfolios', viewingWorker?.worker_id],
    enabled: Boolean(viewingWorker?.worker_id),
    queryFn: async () => {
      if (!viewingWorker?.worker_id) return [];
      const snap = await getDocs(
        query(collection(db, 'ai_portfolios'), where('worker_id', '==', viewingWorker.worker_id), limit(30)),
      );
      return snap.docs
        .map((d) => d.data() as AiPortfolioItem)
        .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    },
  });

  const aiCoursesQuery = useQuery({
    queryKey: ['ai_training_courses'],
    queryFn: async () => {
      const snap = await getDocs(query(collection(db, 'ai_training_courses'), limit(50)));
      return snap.docs
        .map((d) => d.data() as AiTrainingCourse)
        .sort((a, b) => (b.enrolled_count || 0) - (a.enrolled_count || 0));
    },
  });

  // ---- Forms (React Hook Form + Zod v4) ----
  const profileForm = useForm<AiProfileFormValues>({
    defaultValues: {
      headline: account?.bio ? account.bio.slice(0, 80) : 'AI & Automation Specialist',
      bio: account?.bio || '',
      ai_experience_level: account?.aiExperienceLevel || 'INTERMEDIATE',
      location: account?.location || 'Remote (Kenya)',
      availability: 'AVAILABLE',
      hourly_rate_ksh: 1500,
    },
  });

  // Hydrate profile form once when account & myAiProfileQuery load
  React.useEffect(() => {
    if (!account) return;
    if (profileInitializedUid === account.uid && !myAiProfileQuery.data?.prof) return;
    const prof = myAiProfileQuery.data?.prof;
    if (prof) {
      profileForm.reset({
        headline: prof.headline || 'AI & Automation Specialist',
        bio: prof.bio || '',
        ai_experience_level: prof.ai_experience_level || 'INTERMEDIATE',
        location: prof.location || 'Remote (Kenya)',
        availability: prof.availability || 'AVAILABLE',
        hourly_rate_ksh: prof.hourly_rate_ksh || 1500,
      });
      setSelectedSkills(prof.ai_skills || []);
      setSelectedTools(prof.ai_tools || []);
      setProfileInitializedUid(account.uid);
    } else if (profileInitializedUid !== account.uid) {
      profileForm.reset({
        headline: 'AI & Automation Specialist',
        bio: account.bio || '',
        ai_experience_level: account.aiExperienceLevel || 'INTERMEDIATE',
        location: account.location || 'Remote (Kenya)',
        availability: 'AVAILABLE',
        hourly_rate_ksh: 1500,
      });
      setProfileInitializedUid(account.uid);
    }
  }, [account?.uid, myAiProfileQuery.data?.prof]);

  const portfolioForm = useForm<PortfolioFormValues>({
    defaultValues: {
      title: '',
      description: '',
      category: AI_SUBCATEGORIES[0].name,
      completion_date: new Date().toISOString().slice(0, 10),
      file_type: 'AI_DEMO',
      external_url: '',
    },
  });

  const courseForm = useForm<CourseFormValues>({
    defaultValues: {
      title: '',
      description: '',
      category: AI_SUBCATEGORIES[4].name,
      format: 'LIVE_WORKSHOP',
      price_ksh: 1500,
    },
  });

  // ---- Filtered AI Jobs ----
  const aiJobs = aiJobsQuery.data || [];
  const filteredJobs = useMemo(() => {
    const q = jobSearch.trim().toLowerCase();
    const list = aiJobs.filter((job) => {
      if (subFilter !== 'ALL' && (job.subcategory || '').toLowerCase() !== subFilter.toLowerCase()) {
        return false;
      }
      if (skillFilter !== 'ALL') {
        const hay = `${(job.requiredSkills || []).join(' ')} ${job.description} ${job.title}`.toLowerCase();
        if (!hay.includes(skillFilter.toLowerCase())) return false;
      }
      if (toolFilter !== 'ALL') {
        const hay = `${(job.aiToolsRequired || []).join(' ')} ${job.requiredTools || ''} ${job.description}`.toLowerCase();
        if (!hay.includes(toolFilter.toLowerCase())) return false;
      }
      if (difficultyFilter !== 'ALL' && (job.aiDifficultyLevel || 'INTERMEDIATE') !== difficultyFilter) {
        return false;
      }
      if (projectTypeFilter !== 'ALL' && (job.aiProjectType || 'ONE_TIME') !== projectTypeFilter) {
        return false;
      }
      if (locationTypeFilter === 'REMOTE' && job.locationType !== 'REMOTE' && job.workMode !== 'ONLINE') {
        return false;
      }
      if (locationTypeFilter === 'PHYSICAL' && job.locationType !== 'PHYSICAL' && job.workMode !== 'OFFLINE') {
        return false;
      }
      if (locationTypeFilter === 'HYBRID' && job.locationType !== 'HYBRID' && job.workMode !== 'HYBRID') {
        return false;
      }
      if (payRange === 'UNDER_2000' && job.paymentPerWorker >= 2000) return false;
      if (payRange === '2000_10000' && (job.paymentPerWorker < 2000 || job.paymentPerWorker > 10000)) return false;
      if (payRange === '10000_50000' && (job.paymentPerWorker <= 10000 || job.paymentPerWorker > 50000)) return false;
      if (payRange === 'OVER_50000' && job.paymentPerWorker <= 50000) return false;
      if (minRatingFilter > 0 && (jobRecs[job.id]?.score ?? 0) < minRatingFilter * 15) {
        // When user filters by minimum score/rating threshold and AI recs are loaded
        return false;
      }
      if (q) {
        const hay = `${job.title} ${job.subcategory || ''} ${job.description} ${(job.requiredSkills || []).join(' ')} ${(job.aiToolsRequired || []).join(' ')} ${job.location}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (jobRecSource !== 'none') {
      return [...list].sort((a, b) => (jobRecs[b.id]?.score ?? 0) - (jobRecs[a.id]?.score ?? 0));
    }
    return list;
  }, [
    aiJobs,
    jobSearch,
    subFilter,
    skillFilter,
    toolFilter,
    difficultyFilter,
    projectTypeFilter,
    locationTypeFilter,
    payRange,
    minRatingFilter,
    jobRecs,
    jobRecSource,
  ]);

  // ---- Filtered AI Workers ----
  const aiWorkers = aiWorkersQuery.data || [];
  const filteredWorkers = useMemo(() => {
    const q = talentSearch.trim().toLowerCase();
    const list = aiWorkers.filter((w) => {
      if (talentSkillFilter !== 'ALL' && !w.ai_skills.some((s) => s.toLowerCase() === talentSkillFilter.toLowerCase())) {
        return false;
      }
      if (talentToolFilter !== 'ALL' && !(w.ai_tools || []).some((t) => t.toLowerCase() === talentToolFilter.toLowerCase())) {
        return false;
      }
      if (talentExpFilter !== 'ALL' && w.ai_experience_level !== talentExpFilter) {
        return false;
      }
      if (talentBadgeFilter !== 'ALL' && w.badge_level !== talentBadgeFilter) {
        return false;
      }
      if (talentMinRating > 0 && (w.rating || 5) < talentMinRating) {
        return false;
      }
      if (q) {
        const hay = `${w.display_name} ${w.username} ${w.headline || ''} ${w.bio || ''} ${w.ai_skills.join(' ')} ${(w.ai_tools || []).join(' ')} ${w.location || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (workerMatchSource !== 'none') {
      return [...list].sort(
        (a, b) => (workerMatchMap[b.worker_id]?.score ?? 0) - (workerMatchMap[a.worker_id]?.score ?? 0),
      );
    }
    return list;
  }, [
    aiWorkers,
    talentSearch,
    talentSkillFilter,
    talentToolFilter,
    talentExpFilter,
    talentBadgeFilter,
    talentMinRating,
    workerMatchMap,
    workerMatchSource,
  ]);

  const myCreatorAiJobs = useMemo(
    () => (account ? aiJobs.filter((j) => j.creatorId === account.uid) : []),
    [aiJobs, account?.uid],
  );

  // ---- Mutations ----
  const recommendJobsMutation = useMutation({
    mutationFn: async () => {
      if (!firebaseUser || !account) {
        await loginWithGoogle();
        return null;
      }
      const token = await firebaseUser.getIdToken();
      const workerProfile: Partial<AiWorkerProfile> = myAiProfileQuery.data?.prof || {
        worker_id: account.uid,
        ai_skills: selectedSkills.length > 0 ? selectedSkills : account.skills || [],
        ai_tools: selectedTools,
        ai_experience_level: account.aiExperienceLevel || 'INTERMEDIATE',
        badge_level: account.aiBadgeLevel || 'NONE',
        location: account.location || 'Remote (Kenya)',
      };
      const resp = await fetch('/api/ai/recommend-jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ worker: workerProfile, jobs: aiJobs.slice(0, 25) }),
      });
      if (!resp.ok) throw new Error('Unable to run AI job recommendation.');
      return (await resp.json()) as {
        source: 'gemini' | 'heuristic';
        recommendations: { jobId: string; score: number; reasons: string[] }[];
      };
    },
    onSuccess: (data) => {
      if (!data) return;
      const map: Record<string, { score: number; reasons: string[] }> = {};
      data.recommendations.forEach((r) => {
        map[r.jobId] = { score: r.score, reasons: r.reasons };
      });
      setJobRecs(map);
      setJobRecSource(data.source);
      setNotice({
        kind: 'success',
        text: `Jobs ranked for your AI profile (${data.source === 'gemini' ? 'Gemini + Skill Match' : 'Skill & Tool Scoring'}).`,
      });
    },
    onError: (err) => {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Matching failed.' });
    },
  });

  const matchWorkersMutation = useMutation({
    mutationFn: async () => {
      if (!firebaseUser) {
        await loginWithGoogle();
        return null;
      }
      const selectedCreatorJob = myCreatorAiJobs.find((j) => j.id === matchJobId);
      const jobPayload: Partial<Job> = selectedCreatorJob
        ? selectedCreatorJob
        : {
            title: customSpecTitle || `${customSpecSubcategory} Specialist`,
            subcategory: customSpecSubcategory,
            requiredSkills: customSpecTools,
            aiToolsRequired: customSpecTools,
            aiDifficultyLevel: 'INTERMEDIATE',
            location: 'Remote (Kenya)',
            paymentPerWorker: 5000,
          };

      const token = await firebaseUser.getIdToken();
      const resp = await fetch('/api/ai/match-workers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ job: jobPayload, workers: aiWorkers.slice(0, 25) }),
      });
      if (!resp.ok) throw new Error('Failed to rank AI professionals.');
      return (await resp.json()) as {
        source: 'gemini' | 'heuristic';
        matches: { worker_id: string; score: number; reasons: string[] }[];
      };
    },
    onSuccess: (data) => {
      if (!data) return;
      const map: Record<string, { score: number; reasons: string[] }> = {};
      data.matches.forEach((m) => {
        map[m.worker_id] = { score: m.score, reasons: m.reasons };
      });
      setWorkerMatchMap(map);
      setWorkerMatchSource(data.source);
      setNotice({
        kind: 'success',
        text: `Ranked ${data.matches.length} AI specialist${data.matches.length === 1 ? '' : 's'} by skills, portfolio, badge & budget fit.`,
      });
    },
    onError: (err) => {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Worker matching failed.' });
    },
  });

  const handleSaveAiProfile = profileForm.handleSubmit(async (raw) => {
    if (!account) {
      await loginWithGoogle();
      return;
    }
    const parsed = aiProfileSchema.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof AiProfileFormValues;
        if (field) profileForm.setError(field, { message: issue.message });
      }
      return;
    }
    if (selectedSkills.length === 0) {
      setNotice({ kind: 'error', text: 'Select at least 1 AI skill before saving your AI profile.' });
      return;
    }
    try {
      await saveAiWorkerProfileAtomic(account, {
        ...parsed.data,
        ai_skills: selectedSkills,
        ai_tools: selectedTools,
      });
      await queryClient.invalidateQueries({ queryKey: ['my_ai_profile', account.uid] });
      await queryClient.invalidateQueries({ queryKey: ['ai_worker_profiles'] });
      setNotice({
        kind: 'success',
        text: 'AI Worker Profile saved! You are now discoverable by clients and enrolled in AI job match alerts.',
      });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Could not save AI profile.' });
    }
  });

  const handleAddPortfolio = portfolioForm.handleSubmit(async (raw) => {
    if (!account) {
      await loginWithGoogle();
      return;
    }
    const parsed = portfolioSchema.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof PortfolioFormValues;
        if (field) portfolioForm.setError(field, { message: issue.message });
      }
      return;
    }
    const primaryAttachment = portfolioAttachments[0];
    const resolvedUrl = primaryAttachment?.fileUrl || parsed.data.external_url || '';
    if (!resolvedUrl) {
      setNotice({ kind: 'error', text: 'Please upload a file (image, video, audio, PDF) or enter a demo/GitHub link.' });
      return;
    }
    try {
      await addAiPortfolioItem(account, {
        title: parsed.data.title,
        description: parsed.data.description,
        category: parsed.data.category,
        completion_date: parsed.data.completion_date,
        file_url: resolvedUrl,
        file_type: parsed.data.file_type,
        tools_used: portfolioTools,
        external_url: parsed.data.external_url,
        attachment: primaryAttachment,
      });
      portfolioForm.reset({
        title: '',
        description: '',
        category: AI_SUBCATEGORIES[0].name,
        completion_date: new Date().toISOString().slice(0, 10),
        file_type: 'AI_DEMO',
        external_url: '',
      });
      setPortfolioAttachments([]);
      await queryClient.invalidateQueries({ queryKey: ['my_ai_profile', account.uid] });
      await queryClient.invalidateQueries({ queryKey: ['ai_worker_profiles'] });
      setNotice({ kind: 'success', text: 'AI portfolio project added to your showcase.' });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to save portfolio project.' });
    }
  });

  const handleSubmitAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !account || !activeTrackBadge) return;
    setVerifyingTrack(true);
    try {
      const token = await firebaseUser.getIdToken();
      const resp = await fetch('/api/ai/verify-assessment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ badgeLevel: activeTrackBadge, answers: assessmentAnswers }),
      });
      const result = (await resp.json()) as {
        score: number;
        passingScore: number;
        passed: boolean;
        correct: number;
        total: number;
        error?: string;
      };
      if (!resp.ok) throw new Error(result.error || 'Verification check failed.');

      if (!result.passed) {
        setNotice({
          kind: 'error',
          text: `You scored ${result.score}% (${result.correct}/${result.total}). ${result.passingScore}% is required to unlock ${AI_VERIFICATION_BADGES[activeTrackBadge].label}. Review and try again.`,
        });
        return;
      }

      await submitAiVerificationAtomic(account, activeTrackBadge, result.score);
      await queryClient.invalidateQueries({ queryKey: ['my_ai_profile', account.uid] });
      await queryClient.invalidateQueries({ queryKey: ['ai_worker_profiles'] });
      setActiveTrackBadge(null);
      setAssessmentAnswers({});
      setNotice({
        kind: 'success',
        text: `Passed (${result.score}%)! ${AI_VERIFICATION_BADGES[activeTrackBadge].label} badge awarded to your profile.`,
      });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Verification failed.' });
    } finally {
      setVerifyingTrack(false);
    }
  };

  const handleApplyToJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJob) return;
    if (!firebaseUser) {
      await loginWithGoogle();
      return;
    }
    setApplying(true);
    try {
      await applyToJobAtomic(firebaseUser.uid, selectedJob, coverNote);
      setSelectedJob(null);
      setCoverNote('');
      await queryClient.invalidateQueries({ queryKey: ['ai_jobs'] });
      setNotice({ kind: 'success', text: `Application submitted for "${selectedJob.title}". 1 credit deducted.` });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Could not apply.' });
    } finally {
      setApplying(false);
    }
  };

  const handleSendWorkerInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account || !viewingWorker || !inviteMessage.trim()) return;
    setSendingInvite(true);
    try {
      await sendPrivateMessage(account, viewingWorker.worker_id, inviteMessage);
      setInviteMessage('');
      setNotice({ kind: 'success', text: `Message sent to ${viewingWorker.display_name}.` });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to send message.' });
    } finally {
      setSendingInvite(false);
    }
  };

  const handleCreateCourse = courseForm.handleSubmit(async (raw) => {
    if (!account) {
      await loginWithGoogle();
      return;
    }
    const parsed = courseSchema.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof CourseFormValues;
        if (field) courseForm.setError(field, { message: issue.message });
      }
      return;
    }
    try {
      await createAiTrainingCourse(account, {
        ...parsed.data,
        tools_covered: courseTools,
      });
      courseForm.reset();
      setCourseModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['ai_training_courses'] });
      setNotice({ kind: 'success', text: 'AI training course published to the KaziSphere Training Marketplace.' });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Could not create course.' });
    }
  });

  const toggleItem = (list: string[], setList: React.Dispatch<React.SetStateAction<string[]>>, value: string) => {
    setList((prev) =>
      prev.some((x) => x.toLowerCase() === value.toLowerCase())
        ? prev.filter((x) => x.toLowerCase() !== value.toLowerCase())
        : [...prev, value].slice(0, 21),
    );
  };

  const activeTrack = AI_ASSESSMENT_TRACKS.find((t) => t.badgeLevel === activeTrackBadge) || null;
  const myPortfolios = myAiProfileQuery.data?.portfolios || [];
  const currentBadge = (account?.aiBadgeLevel || myAiProfileQuery.data?.prof?.badge_level || 'NONE') as AiBadgeLevel;

  return (
    <div className="space-y-6">
      <SectionHeader
        title="AI & Automation Marketplace"
        description={AI_CATEGORY_DESCRIPTION}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={async () => {
                  const res = await syncAiCatalogToFirestore();
                  setNotice({
                    kind: 'success',
                    text: `Synced ${res.categoriesSynced} AI subcategories and ${res.skillsSynced} AI skills to Firestore.`,
                  });
                }}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Sync AI Catalog
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className="px-3.5 py-2 text-sm font-medium text-[#047857] bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer"
            >
              My AI Profile & Badges
            </button>
            <button
              type="button"
              onClick={() => onNavigate(firebaseUser ? 'create-job' : 'jobs')}
              className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer"
            >
              Post AI Job
            </button>
          </div>
        }
      />

      {notice && <InlineNotice kind={notice.kind} message={notice.text} onDismiss={() => setNotice(null)} />}

      {/* Compact Editorial AI Hero Strip + 14-Subcategory Selector */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="lg:col-span-5 aspect-[16/9] lg:aspect-auto lg:min-h-[240px] bg-slate-100 overflow-hidden">
          <SafeImage
            src={PLATFORM_IMAGES.aiAutomation}
            alt="AI and Automation specialists collaborating on KaziSphere"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="lg:col-span-7 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-[#047857]">14 AI Subcategories</span>
              <span aria-hidden="true">·</span>
              <span>21 Verified AI Skills</span>
              <span aria-hidden="true">·</span>
              <span>Escrow-Protected KSH Payouts</span>
            </div>
            <h2 className="text-lg font-semibold text-slate-900">
              Hire verified AI builders, automation engineers, and AI creators across Kenya & remote
            </h2>
            <p className="text-xs text-slate-600">
              Select a specialization below to filter live AI & Automation opportunities immediately:
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5">
            {AI_SUBCATEGORIES.map((sub) => {
              const selected = activeTab === 'jobs' && subFilter === sub.name;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => {
                    setActiveTab('jobs');
                    setSubFilter((cur) => (cur === sub.name ? 'ALL' : sub.name));
                  }}
                  className={`text-left px-2.5 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#047857] text-white border-[#047857]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#047857]'
                  }`}
                >
                  <div className="font-medium truncate">
                    {sub.code}. {sub.name.replace(/^AI\s+/, '')}
                  </div>
                  <div className={`text-[10px] truncate ${selected ? 'text-emerald-100' : 'text-slate-500'}`}>
                    {sub.jobs.length} roles · {sub.tools[0]}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Primary Workspace Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
        {(
          [
            { id: 'jobs', label: `Browse AI Jobs (${aiJobs.length})`, icon: Briefcase },
            { id: 'talent', label: `AI Talent & Matching (${aiWorkers.length})`, icon: Users },
            { id: 'profile', label: 'My AI Profile, Badges & Portfolio', icon: Award },
            { id: 'training', label: 'AI Training & Pro Upgrades', icon: GraduationCap },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: BROWSE AI JOBS */}
      {activeTab === 'jobs' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-col lg:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={jobSearch}
                  onChange={(e) => setJobSearch(e.target.value)}
                  placeholder="Search LangGraph agents, Zapier AI, ElevenLabs, Midjourney, ChatGPT prompts..."
                  className="w-full h-10 pl-9 pr-3 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-[#047857]"
                />
              </div>
              <button
                type="button"
                disabled={recommendJobsMutation.isPending || aiJobs.length === 0}
                onClick={() => recommendJobsMutation.mutate()}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-medium text-[#047857] bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {recommendJobsMutation.isPending ? 'Analyzing Fit...' : 'AI Recommend For Me'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <select
                value={subFilter}
                onChange={(e) => setSubFilter(e.target.value)}
                aria-label="Filter by AI subcategory"
                className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
              >
                <option value="ALL">All 14 AI Subcategories</option>
                {AI_SUBCATEGORIES.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.code}. {s.name}
                  </option>
                ))}
              </select>

              <select
                value={skillFilter}
                onChange={(e) => setSkillFilter(e.target.value)}
                aria-label="Filter by AI skill"
                className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
              >
                <option value="ALL">All 21 AI Skills</option>
                {AI_WORKER_SKILLS.map((sk) => (
                  <option key={sk} value={sk}>
                    {sk}
                  </option>
                ))}
              </select>

              <select
                value={toolFilter}
                onChange={(e) => setToolFilter(e.target.value)}
                aria-label="Filter by AI tool"
                className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
              >
                <option value="ALL">All AI Tools</option>
                {AI_TOOLS_CATALOG.map((tl) => (
                  <option key={tl} value={tl}>
                    {tl}
                  </option>
                ))}
              </select>

              <select
                value={difficultyFilter}
                onChange={(e) => setDifficultyFilter(e.target.value)}
                aria-label="Filter by difficulty level"
                className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
              >
                <option value="ALL">All Difficulty Levels</option>
                {AI_EXPERIENCE_LEVELS.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </select>

              <select
                value={projectTypeFilter}
                onChange={(e) => setProjectTypeFilter(e.target.value)}
                aria-label="Filter by AI project type"
                className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
              >
                <option value="ALL">All Contract / Project Types</option>
                {AI_PROJECT_TYPES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>

              <select
                value={payRange}
                onChange={(e) => setPayRange(e.target.value as PayRange)}
                aria-label="Filter by AI job budget"
                className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
              >
                <option value="ALL">Any Budget</option>
                <option value="UNDER_2000">Under KSh 2,000</option>
                <option value="2000_10000">KSh 2,000 – 10,000</option>
                <option value="10000_50000">KSh 10,001 – 50,000</option>
                <option value="OVER_50000">Above KSh 50,000</option>
              </select>

              <select
                value={locationTypeFilter}
                onChange={(e) => setLocationTypeFilter(e.target.value as typeof locationTypeFilter)}
                aria-label="Filter by location arrangement"
                className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
              >
                <option value="ALL">Remote, Hybrid & Physical</option>
                <option value="REMOTE">Remote Only</option>
                <option value="HYBRID">Hybrid</option>
                <option value="PHYSICAL">On-Site / Physical</option>
              </select>

              <select
                value={minRatingFilter}
                onChange={(e) => setMinRatingFilter(Number(e.target.value))}
                aria-label="Filter by match threshold"
                className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
              >
                <option value={0}>Any Match Rating</option>
                <option value={4}>High Relevance (60%+ match)</option>
                <option value={5}>Top Picks (75%+ match)</option>
              </select>
            </div>
          </div>

          {aiJobsQuery.isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : filteredJobs.length === 0 ? (
            <EmptyState
              title="No AI & Automation jobs match these filters"
              description="Publish an AI project or clear filters to explore opportunities across all 14 AI specializations."
              action={
                <button
                  type="button"
                  onClick={() => onNavigate(firebaseUser ? 'create-job' : 'jobs')}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer"
                >
                  Post an AI Job
                </button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {filteredJobs.map((job) => {
                const rec = jobRecs[job.id];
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
                          {job.isPremiumAiListing && (
                            <>
                              <span className="font-semibold text-[#B45309]">Premium AI</span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span>{job.subcategory || 'AI & Automation'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{getDifficultyLabel(job.aiDifficultyLevel)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{getProjectTypeLabel(job.aiProjectType)}</span>
                        </div>

                        <h3 className="text-base font-semibold text-slate-900 leading-snug">{job.title}</h3>
                        <p className="text-xs text-slate-600 line-clamp-2">{job.description}</p>

                        {rec && (
                          <p className="text-xs font-medium text-[#047857]">
                            {rec.score}% AI Match{rec.reasons[0] ? ` · ${rec.reasons[0]}` : ''}
                          </p>
                        )}

                        {(job.aiToolsRequired?.length || job.requiredSkills?.length) ? (
                          <p className="text-[11px] text-slate-500 truncate">
                            Stack: {[...(job.aiToolsRequired || []), ...(job.requiredSkills || [])].slice(0, 4).join(' · ')}
                          </p>
                        ) : null}

                        <p className="text-xs text-slate-500">
                          {job.location} · Deadline {formatDateShort(job.deadline)}
                        </p>
                      </div>
                    </div>

                    <div className="px-4 py-3.5 bg-slate-50/70 border-t border-slate-100 space-y-2.5">
                      <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                        <span className="font-semibold text-[#047857]">{formatKsh(job.paymentPerWorker)} / worker</span>
                        <span className="text-slate-600">
                          {job.remainingPositions} of {job.workersRequired} open
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={job.remainingPositions <= 0}
                        onClick={() => {
                          setSelectedJob(job);
                          setCoverNote('');
                        }}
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
        </div>
      )}

      {/* TAB 2: AI TALENT & MATCHING */}
      {activeTab === 'talent' && (
        <div className="space-y-5">
          {/* Client Matching Control Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">AI Talent Matching Engine</h3>
                <p className="text-xs text-slate-500">
                  Match your AI job or custom specification against verified AI professionals by skills, tools, portfolio, ratings, and availability.
                </p>
              </div>
              <button
                type="button"
                disabled={matchWorkersMutation.isPending || aiWorkers.length === 0}
                onClick={() => matchWorkersMutation.mutate()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer disabled:opacity-60"
              >
                <Bot className="w-3.5 h-3.5" />
                {matchWorkersMutation.isPending ? 'Ranking Talent...' : 'Recommend Best AI Workers'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Match Against Job</label>
                <select
                  value={matchJobId}
                  onChange={(e) => setMatchJobId(e.target.value)}
                  className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white"
                >
                  <option value="CUSTOM">Custom AI Requirement Below</option>
                  {myCreatorAiJobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.title} ({j.subcategory})
                    </option>
                  ))}
                </select>
              </div>
              {matchJobId === 'CUSTOM' && (
                <>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Project Goal</label>
                    <input
                      type="text"
                      value={customSpecTitle}
                      onChange={(e) => setCustomSpecTitle(e.target.value)}
                      placeholder="e.g. Build WhatsApp RAG Support Agent"
                      className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">AI Subcategory</label>
                    <select
                      value={customSpecSubcategory}
                      onChange={(e) => setCustomSpecSubcategory(e.target.value)}
                      className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white"
                    >
                      {AI_SUBCATEGORIES.map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
            </div>

            {matchJobId === 'CUSTOM' && (
              <div className="flex flex-wrap gap-1.5">
                {AI_TOOLS_CATALOG.slice(0, 12).map((tl) => {
                  const active = customSpecTools.includes(tl);
                  return (
                    <button
                      key={tl}
                      type="button"
                      onClick={() => toggleItem(customSpecTools, setCustomSpecTools, tl)}
                      className={`px-2 py-1 text-[11px] rounded border cursor-pointer ${
                        active ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {tl}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Talent Filters */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <input
              type="text"
              value={talentSearch}
              onChange={(e) => setTalentSearch(e.target.value)}
              placeholder="Search name, headline, city..."
              className="h-9 px-3 border border-slate-200 rounded-lg text-xs lg:col-span-2"
            />
            <select
              value={talentSkillFilter}
              onChange={(e) => setTalentSkillFilter(e.target.value)}
              className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white"
            >
              <option value="ALL">Any AI Skill</option>
              {AI_WORKER_SKILLS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={talentToolFilter}
              onChange={(e) => setTalentToolFilter(e.target.value)}
              className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white"
            >
              <option value="ALL">Any AI Tool</option>
              {AI_TOOLS_CATALOG.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select
              value={talentExpFilter}
              onChange={(e) => setTalentExpFilter(e.target.value)}
              className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white"
            >
              <option value="ALL">Any Experience</option>
              {AI_EXPERIENCE_LEVELS.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
            <select
              value={talentBadgeFilter}
              onChange={(e) => setTalentBadgeFilter(e.target.value)}
              className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white"
            >
              <option value="ALL">Any Badge</option>
              {(['BEGINNER_VERIFIED', 'PROFESSIONAL_VERIFIED', 'EXPERT_VERIFIED', 'AGENT_BUILDER_VERIFIED'] as AiBadgeLevel[]).map((b) => (
                <option key={b} value={b}>
                  {AI_VERIFICATION_BADGES[b].label}
                </option>
              ))}
            </select>
          </div>

          {/* Talent Cards */}
          {aiWorkersQuery.isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-48 bg-white border border-slate-200 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : filteredWorkers.length === 0 ? (
            <EmptyState
              title="No matching AI professionals yet"
              description="Complete your AI Worker Profile & Verification in the next tab to appear in the KaziSphere AI talent directory."
              action={
                <button
                  type="button"
                  onClick={() => setActiveTab('profile')}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer"
                >
                  Create My AI Profile
                </button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredWorkers.map((worker) => {
                const match = workerMatchMap[worker.worker_id];
                const badge = AI_VERIFICATION_BADGES[worker.badge_level || 'NONE'];
                return (
                  <div
                    key={worker.worker_id}
                    className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                            {worker.is_featured && (
                              <>
                                <span className="font-semibold text-[#B45309]">Featured AI Pro</span>
                                <span aria-hidden="true">·</span>
                              </>
                            )}
                            <span>@{worker.username}</span>
                            <span aria-hidden="true">·</span>
                            <span>{worker.availability}</span>
                          </div>
                          <h4 className="text-base font-semibold text-slate-900 mt-0.5">{worker.display_name}</h4>
                          <p className="text-xs text-slate-600">{worker.headline || 'AI & Automation Specialist'}</p>
                        </div>
                        {match && (
                          <span className="font-mono text-xs font-semibold text-[#047857] shrink-0">
                            {match.score}% fit
                          </span>
                        )}
                      </div>

                      {worker.badge_level && worker.badge_level !== 'NONE' && (
                        <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium border rounded-md ${BADGE_STYLE[worker.badge_level]}`}>
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {badge.label}
                        </div>
                      )}

                      {match && match.reasons.length > 0 && (
                        <p className="text-[11px] text-[#047857] font-medium">{match.reasons[0]}</p>
                      )}

                      <p className="text-xs text-slate-600 line-clamp-2">{worker.bio}</p>

                      <div className="text-[11px] text-slate-500 space-y-1">
                        <p className="truncate">
                          <strong className="text-slate-700">Skills:</strong> {worker.ai_skills.slice(0, 5).join(' · ')}
                        </p>
                        {(worker.ai_tools || []).length > 0 && (
                          <p className="truncate">
                            <strong className="text-slate-700">Tools:</strong> {(worker.ai_tools || []).slice(0, 4).join(' · ')}
                          </p>
                        )}
                        <p>
                          {worker.ai_experience_level} · {worker.rating?.toFixed(1) || '5.0'}★ · {worker.portfolio_count || 0} portfolio items · {worker.location || 'Remote'}
                        </p>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {worker.hourly_rate_ksh ? `${formatKsh(worker.hourly_rate_ksh)}/hr` : 'Project quote'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setViewingWorker(worker);
                          setInviteMessage('');
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                      >
                        View Portfolio & Contact
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: MY AI PROFILE, VERIFICATION BADGES & PORTFOLIO */}
      {activeTab === 'profile' && (
        <div className="space-y-6">
          {!firebaseUser || !account ? (
            <EmptyState
              title="Sign in to build your AI Professional Profile"
              description="Showcase your AI skills, earn verified AI certification badges, and upload AI demos to win escrow-funded contracts."
              action={
                <button
                  type="button"
                  onClick={() => void loginWithGoogle()}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer"
                >
                  Sign in with Google
                </button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Column: AI Skills Profile Form */}
              <form
                onSubmit={handleSaveAiProfile}
                className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">AI Worker Profile & Skills</h3>
                    <p className="text-xs text-slate-500">
                      Choose your AI skills, tools, experience level, and availability for client matching.
                    </p>
                  </div>
                  <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border rounded-md ${BADGE_STYLE[currentBadge]}`}>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {AI_VERIFICATION_BADGES[currentBadge].label}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-800 mb-1">Professional Headline</label>
                    <input
                      type="text"
                      {...profileForm.register('headline')}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                    />
                    {profileForm.formState.errors.headline && (
                      <p className="text-xs text-red-600 mt-1">{profileForm.formState.errors.headline.message}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1">AI Experience Level</label>
                    <select
                      {...profileForm.register('ai_experience_level')}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
                    >
                      {AI_EXPERIENCE_LEVELS.map((lvl) => (
                        <option key={lvl.value} value={lvl.value}>
                          {lvl.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1">Availability</label>
                    <select
                      {...profileForm.register('availability')}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
                    >
                      <option value="AVAILABLE">Available Now</option>
                      <option value="BUSY">Booked / Partial Availability</option>
                      <option value="UNAVAILABLE">Unavailable</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1">Hourly Rate (KSH)</label>
                    <input
                      type="number"
                      min={100}
                      step={50}
                      {...profileForm.register('hourly_rate_ksh')}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-800 mb-1">Location</label>
                    <input
                      type="text"
                      list="ai-prof-locations"
                      {...profileForm.register('location')}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                    />
                    <datalist id="ai-prof-locations">
                      {KENYAN_LOCATIONS.map((loc) => (
                        <option key={loc} value={loc} />
                      ))}
                    </datalist>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-800 mb-1">AI Experience & Bio</label>
                    <textarea
                      rows={3}
                      {...profileForm.register('bio')}
                      placeholder="Summarize automation workflows, AI agents, models, or creative pipelines you build..."
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    />
                    {profileForm.formState.errors.bio && (
                      <p className="text-xs text-red-600 mt-1">{profileForm.formState.errors.bio.message}</p>
                    )}
                  </div>
                </div>

                {/* All 21 Selectable AI Skills */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-800">
                    Selectable AI Skills ({selectedSkills.length}/21)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {AI_WORKER_SKILLS.map((skill) => {
                      const active = selectedSkills.some((s) => s.toLowerCase() === skill.toLowerCase());
                      return (
                        <button
                          key={skill}
                          type="button"
                          onClick={() => toggleItem(selectedSkills, setSelectedSkills, skill)}
                          className={`px-2.5 py-1 text-xs rounded-md border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#047857] text-white border-[#047857]'
                              : 'bg-white text-slate-700 border-slate-300 hover:border-[#047857]'
                          }`}
                        >
                          {skill}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selectable AI Tools */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-800">
                    Primary AI Tools & Frameworks ({selectedTools.length})
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {AI_TOOLS_CATALOG.map((tool) => {
                      const active = selectedTools.some((t) => t.toLowerCase() === tool.toLowerCase());
                      return (
                        <button
                          key={tool}
                          type="button"
                          onClick={() => toggleItem(selectedTools, setSelectedTools, tool)}
                          className={`px-2 py-1 text-[11px] rounded border transition-colors cursor-pointer ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-400'
                          }`}
                        >
                          {tool}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={profileForm.formState.isSubmitting}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer disabled:opacity-60"
                >
                  {profileForm.formState.isSubmitting ? 'Saving AI Profile...' : 'Save AI Worker Profile'}
                </button>
              </form>

              {/* Right Column: AI Verification Badges */}
              <div className="lg:col-span-5 space-y-5">
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">AI Verification Badges</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Pass KaziSphere&apos;s skill assessments to earn official verification badges and boost match priority.
                    </p>
                  </div>

                  <div className="space-y-3">
                    {AI_ASSESSMENT_TRACKS.map((track) => {
                      const badge = AI_VERIFICATION_BADGES[track.badgeLevel];
                      const earned = currentBadge === track.badgeLevel;
                      return (
                        <div
                          key={track.badgeLevel}
                          className="border border-slate-200 rounded-lg p-3.5 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className={`inline-block px-2 py-0.5 text-[11px] font-semibold border rounded ${BADGE_STYLE[track.badgeLevel]}`}>
                                {badge.label}
                              </span>
                              <p className="text-xs text-slate-600 mt-1.5">{badge.description}</p>
                            </div>
                            <span className="font-mono text-xs font-semibold text-slate-900 shrink-0">
                              {badge.feeKsh === 0 ? 'Free' : formatKsh(badge.feeKsh)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span>Pass mark: 66% ({track.questions.length} questions)</span>
                            {earned ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-[#047857]">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Earned
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTrackBadge(track.badgeLevel);
                                  setAssessmentAnswers({});
                                }}
                                className="font-semibold text-[#047857] hover:underline cursor-pointer"
                              >
                                Take Assessment →
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Full-Width Portfolio Builder & Showcase */}
              <div className="lg:col-span-12 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">AI Portfolio Showcase</h3>
                  <p className="text-xs text-slate-500">
                    Upload AI demos, videos, voice tracks, PDF reports, or attach GitHub / live AI repository URLs.
                  </p>
                </div>

                <form onSubmit={handleAddPortfolio} className="grid grid-cols-1 md:grid-cols-12 gap-4 border border-slate-200 rounded-lg p-4 bg-slate-50/60">
                  <div className="md:col-span-4">
                    <label className="block text-xs font-semibold text-slate-800 mb-1">Project Title</label>
                    <input
                      type="text"
                      {...portfolioForm.register('title')}
                      placeholder="e.g. LangGraph Customer Triage Bot"
                      className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-xs font-semibold text-slate-800 mb-1">AI Category</label>
                    <select
                      {...portfolioForm.register('category')}
                      className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-xs"
                    >
                      {AI_SUBCATEGORIES.map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-xs font-semibold text-slate-800 mb-1">Deliverable Type</label>
                    <select
                      {...portfolioForm.register('file_type')}
                      className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-xs"
                    >
                      <option value="AI_DEMO">AI Demonstration</option>
                      <option value="CODE_REPO">Code Repository</option>
                      <option value="IMAGE">Image / Design</option>
                      <option value="VIDEO">Video Production</option>
                      <option value="AUDIO">Voice / Audio</option>
                      <option value="PDF">PDF Case Study</option>
                      <option value="DOCUMENT">Document</option>
                    </select>
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-slate-800 mb-1">Completion Date</label>
                    <input
                      type="date"
                      {...portfolioForm.register('completion_date')}
                      className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-xs"
                    />
                  </div>

                  <div className="md:col-span-6">
                    <label className="block text-xs font-semibold text-slate-800 mb-1">Description</label>
                    <textarea
                      rows={2}
                      {...portfolioForm.register('description')}
                      placeholder="Explain the problem solved, prompts/architecture used, and measurable results."
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                    />
                  </div>

                  <div className="md:col-span-6">
                    <label className="block text-xs font-semibold text-slate-800 mb-1">Code Repo or Live Demo URL</label>
                    <input
                      type="url"
                      {...portfolioForm.register('external_url')}
                      placeholder="https://github.com/... or https://demo.example.com"
                      className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-xs"
                    />
                    <div className="flex flex-wrap gap-1 mt-2">
                      {AI_TOOLS_CATALOG.slice(0, 10).map((tool) => {
                        const active = portfolioTools.includes(tool);
                        return (
                          <button
                            key={tool}
                            type="button"
                            onClick={() => toggleItem(portfolioTools, setPortfolioTools, tool)}
                            className={`px-2 py-0.5 text-[11px] rounded border cursor-pointer ${
                              active ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                            }`}
                          >
                            {tool}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="md:col-span-12">
                    <UnifiedAttachmentUploader
                      uploaderName={account.fullName}
                      uploadType="requirement"
                      creatorId={account.uid}
                      attachments={portfolioAttachments}
                      onChange={setPortfolioAttachments}
                      label="Optional Media Proof (Images, Videos, Audio, PDFs)"
                      helperText="Upload a screenshot, demo reel, audio clip, or PDF report (optional if demo/repo URL is provided)"
                    />
                  </div>

                  <div className="md:col-span-12 flex justify-end">
                    <button
                      type="submit"
                      disabled={portfolioForm.formState.isSubmitting}
                      className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                    >
                      {portfolioForm.formState.isSubmitting ? 'Adding...' : 'Add to AI Portfolio'}
                    </button>
                  </div>
                </form>

                {myPortfolios.length === 0 ? (
                  <p className="text-xs text-slate-500">No AI portfolio items added yet.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {myPortfolios.map((item) => (
                      <div key={item.id} className="border border-slate-200 rounded-lg p-4 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[11px] text-slate-500">
                              {item.category} · {item.file_type} · {item.completion_date}
                            </p>
                            <h4 className="text-sm font-semibold text-slate-900">{item.title}</h4>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteAiPortfolioItem(account.uid, item.id);
                              await queryClient.invalidateQueries({ queryKey: ['my_ai_profile', account.uid] });
                            }}
                            className="text-slate-400 hover:text-red-600 p-1 cursor-pointer"
                            title="Delete portfolio item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-xs text-slate-600 line-clamp-3">{item.description}</p>
                        {item.tools_used.length > 0 && (
                          <p className="text-[11px] text-slate-500">Tools: {item.tools_used.join(' · ')}</p>
                        )}
                        {item.attachment && <AttachmentList attachments={[item.attachment]} />}
                        {(item.external_url || (!item.attachment && item.file_url)) && (
                          <a
                            href={item.external_url || item.file_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#047857] hover:underline"
                          >
                            Open Demo / Link <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: AI TRAINING & PRO UPGRADES */}
      {activeTab === 'training' && (
        <div className="space-y-6">
          {/* Monetization & Pro Upgrades */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[#B45309]">AI Worker Promotion</p>
                <h3 className="text-base font-semibold text-slate-900">Featured AI Professional Spotlight</h3>
                <p className="text-xs text-slate-600">
                  Pin your AI worker profile at the top of KaziSphere&apos;s AI Talent Directory for 30 days and attract direct enterprise invites.
                </p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <span className="font-mono text-sm font-semibold text-slate-900">
                  {formatKsh(AI_REVENUE_PRICING.featuredProFeeKsh)} / 30 days
                </span>
                {account?.isFeaturedAiPro ? (
                  <span className="text-xs font-semibold text-[#047857]">Active Spotlight</span>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      if (!account) {
                        await loginWithGoogle();
                        return;
                      }
                      try {
                        await purchaseFeaturedAiProAtomic(account);
                        await queryClient.invalidateQueries({ queryKey: ['ai_worker_profiles'] });
                        setNotice({ kind: 'success', text: 'Featured AI Professional spotlight activated for 30 days!' });
                      } catch (err) {
                        setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Upgrade failed.' });
                      }
                    }}
                    className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    Promote My Profile
                  </button>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[#047857]">AI Business Subscription</p>
                <h3 className="text-base font-semibold text-slate-900">KaziSphere AI Business Pro</h3>
                <p className="text-xs text-slate-600">
                  Unlock priority Gemini AI talent matching, instant alerts to top-badged AI engineers, and enterprise shortlist exports.
                </p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <span className="font-mono text-sm font-semibold text-slate-900">
                  {formatKsh(AI_REVENUE_PRICING.businessProSubKsh)} / month
                </span>
                {account?.aiSubscriptionTier === 'PRO_BUSINESS' ? (
                  <span className="text-xs font-semibold text-[#047857]">Business Pro Active</span>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      if (!account) {
                        await loginWithGoogle();
                        return;
                      }
                      try {
                        await purchaseAiBusinessSubscriptionAtomic(account);
                        setNotice({ kind: 'success', text: 'AI Business Pro subscription activated!' });
                      } catch (err) {
                        setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Subscription failed.' });
                      }
                    }}
                    className="px-4 py-2 text-xs font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer"
                  >
                    Activate Business Pro
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* AI Training Marketplace */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">AI Training & Workshops Marketplace</h3>
                <p className="text-xs text-slate-500">
                  Learn practical AI workflows from verified Kenyan builders or host your own workshop (90% instructor payout, 10% platform fee).
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!firebaseUser) {
                    void loginWithGoogle();
                    return;
                  }
                  setCourseModalOpen(true);
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Host AI Course / Workshop
              </button>
            </div>

            {aiCoursesQuery.isLoading ? (
              <div className="h-32 bg-slate-50 rounded-lg animate-pulse" />
            ) : (aiCoursesQuery.data || []).length === 0 ? (
              <EmptyState
                title="No AI training cohorts listed yet"
                description="Verified AI specialists can publish live workshops, cohorts, or self-paced AI courses to teach Kenyan businesses and learners."
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {(aiCoursesQuery.data || []).map((course) => (
                  <div key={course.id} className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <p className="text-[11px] text-slate-500">
                        {course.category} · {course.format.replace('_', ' ')} · {course.enrolled_count} enrolled
                      </p>
                      <h4 className="text-sm font-semibold text-slate-900">{course.title}</h4>
                      <p className="text-xs text-slate-600 line-clamp-2">{course.description}</p>
                      <p className="text-[11px] text-slate-500">Instructor: {course.instructor_name}</p>
                    </div>
                    <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                      <span className="font-mono text-xs font-semibold text-[#047857]">
                        {course.price_ksh === 0 ? 'Free' : formatKsh(course.price_ksh)}
                      </span>
                      <button
                        type="button"
                        disabled={course.instructor_id === account?.uid}
                        onClick={async () => {
                          if (!account) {
                            await loginWithGoogle();
                            return;
                          }
                          try {
                            await enrollAiTrainingCourseAtomic(account, course);
                            await queryClient.invalidateQueries({ queryKey: ['ai_training_courses'] });
                            setNotice({ kind: 'success', text: `Enrolled in "${course.title}"!` });
                          } catch (err) {
                            setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Enrollment failed.' });
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] disabled:bg-slate-300 cursor-pointer"
                      >
                        {course.instructor_id === account?.uid ? 'Your Course' : 'Enroll Now'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: JOB DETAILS & APPLY */}
      <Modal
        open={Boolean(selectedJob)}
        onClose={() => setSelectedJob(null)}
        title={selectedJob?.title || 'AI Job Details'}
      >
        {selectedJob && (
          <form onSubmit={handleApplyToJob} className="space-y-4">
            <div className="text-xs text-slate-500 flex flex-wrap gap-1.5">
              <span>{selectedJob.subcategory}</span>
              <span>·</span>
              <span>{getProjectTypeLabel(selectedJob.aiProjectType)}</span>
              <span>·</span>
              <span>{getDifficultyLabel(selectedJob.aiDifficultyLevel)}</span>
              <span>·</span>
              <span>{selectedJob.location}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center border border-slate-200 rounded-lg p-3 bg-slate-50">
              <div>
                <p className="text-[11px] text-slate-500">Pay / Worker</p>
                <p className="text-sm font-mono font-semibold text-slate-900">{formatKsh(selectedJob.paymentPerWorker)}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">5% Fee</p>
                <p className="text-sm font-mono text-slate-700">{formatKsh(selectedJob.paymentPerWorker * 0.05)}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Net Payout</p>
                <p className="text-sm font-mono font-semibold text-[#047857]">{formatKsh(selectedJob.paymentPerWorker * 0.95)}</p>
              </div>
            </div>
            <p className="text-sm text-slate-700 whitespace-pre-line">{selectedJob.description}</p>
            {(selectedJob.aiToolsRequired?.length || 0) > 0 && (
              <p className="text-xs text-slate-600">
                <strong>AI Tools Required:</strong> {selectedJob.aiToolsRequired?.join(', ')}
              </p>
            )}
            {selectedJob.attachments && selectedJob.attachments.length > 0 && (
              <AttachmentList attachments={selectedJob.attachments} />
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">Proposal & AI Approach</label>
              <textarea
                rows={3}
                value={coverNote}
                onChange={(e) => setCoverNote(e.target.value)}
                placeholder="Explain your AI workflow, tools you will use, and estimated delivery time..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Application cost: 1 credit (KSh {CREDIT_VALUE_KSH})</span>
              <span className="font-mono">Your credits: {creditWallet?.availableCredits ?? 0}</span>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setSelectedJob(null)}
                className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={applying}
                className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer"
              >
                {applying ? 'Submitting...' : firebaseUser ? 'Apply (1 credit)' : 'Sign in to Apply'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL: VIEW WORKER PORTFOLIO & CONTACT */}
      <Modal
        open={Boolean(viewingWorker)}
        onClose={() => setViewingWorker(null)}
        title={viewingWorker ? `${viewingWorker.display_name} — AI Portfolio` : 'AI Specialist'}
      >
        {viewingWorker && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                @{viewingWorker.username} · {viewingWorker.ai_experience_level} · {viewingWorker.rating?.toFixed(1) || '5.0'}★
              </span>
              {viewingWorker.badge_level && viewingWorker.badge_level !== 'NONE' && (
                <span className={`px-2 py-0.5 text-[11px] font-medium border rounded ${BADGE_STYLE[viewingWorker.badge_level]}`}>
                  {AI_VERIFICATION_BADGES[viewingWorker.badge_level].label}
                </span>
              )}
            </div>
            <p className="text-sm text-slate-700">{viewingWorker.bio}</p>
            <p className="text-xs text-slate-600">
              <strong>AI Skills:</strong> {viewingWorker.ai_skills.join(', ')}
            </p>
            {(viewingWorker.ai_tools || []).length > 0 && (
              <p className="text-xs text-slate-600">
                <strong>AI Tools:</strong> {viewingWorker.ai_tools?.join(', ')}
              </p>
            )}

            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-900">Portfolio & AI Demonstrations</h4>
              {viewingWorkerPortfoliosQuery.isLoading ? (
                <p className="text-xs text-slate-500">Loading portfolio...</p>
              ) : (viewingWorkerPortfoliosQuery.data || []).length === 0 ? (
                <p className="text-xs text-slate-500">No portfolio samples uploaded yet.</p>
              ) : (
                <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                  {(viewingWorkerPortfoliosQuery.data || []).map((p) => (
                    <div key={p.id} className="border border-slate-200 rounded-lg p-3 space-y-1">
                      <div className="text-xs font-semibold text-slate-900">{p.title}</div>
                      <div className="text-[11px] text-slate-500">
                        {p.category} · {p.file_type} · {p.completion_date}
                      </div>
                      <p className="text-xs text-slate-600">{p.description}</p>
                      {(p.external_url || p.file_url) && (
                        <a
                          href={p.external_url || p.file_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#047857] hover:underline"
                        >
                          View Project <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {account && account.uid !== viewingWorker.worker_id && (
              <form onSubmit={handleSendWorkerInvite} className="pt-3 border-t border-slate-200 space-y-2">
                <label className="block text-xs font-semibold text-slate-800">Direct Message / Invite to Job</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={inviteMessage}
                    onChange={(e) => setInviteMessage(e.target.value)}
                    placeholder="Send project details or invite to apply..."
                    className="flex-1 h-9 px-3 border border-slate-300 rounded-lg text-xs"
                  />
                  <button
                    type="submit"
                    disabled={sendingInvite || !inviteMessage.trim()}
                    className="inline-flex items-center gap-1 px-3 h-9 text-xs font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer disabled:opacity-60"
                  >
                    <Send className="w-3.5 h-3.5" /> Send
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </Modal>

      {/* MODAL: AI SKILL ASSESSMENT */}
      <Modal
        open={Boolean(activeTrack)}
        onClose={() => setActiveTrackBadge(null)}
        title={activeTrack?.title || 'AI Verification Assessment'}
      >
        {activeTrack && (
          <form onSubmit={handleSubmitAssessment} className="space-y-4">
            <p className="text-xs text-slate-600">
              Passing score: <strong>66%</strong> · Fee upon passing:{' '}
              <strong>
                {AI_VERIFICATION_BADGES[activeTrack.badgeLevel].feeKsh === 0
                  ? 'Free'
                  : formatKsh(AI_VERIFICATION_BADGES[activeTrack.badgeLevel].feeKsh)}
              </strong>
            </p>
            <div className="space-y-4">
              {activeTrack.questions.map((q, idx) => (
                <div key={q.id} className="border border-slate-200 rounded-lg p-3.5 space-y-2">
                  <p className="text-xs font-semibold text-slate-900">
                    {idx + 1}. {q.question}
                  </p>
                  <div className="space-y-1.5">
                    {q.options.map((opt, oIdx) => (
                      <label key={opt} className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="radio"
                          name={q.id}
                          checked={assessmentAnswers[q.id] === oIdx}
                          onChange={() => setAssessmentAnswers((prev) => ({ ...prev, [q.id]: oIdx }))}
                          className="mt-0.5 accent-[#047857]"
                        />
                        <span>{opt}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setActiveTrackBadge(null)}
                className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={verifyingTrack || Object.keys(assessmentAnswers).length < activeTrack.questions.length}
                className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] disabled:bg-slate-300 cursor-pointer"
              >
                {verifyingTrack ? 'Grading...' : 'Submit & Claim Badge'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL: CREATE AI TRAINING COURSE */}
      <Modal
        open={courseModalOpen}
        onClose={() => setCourseModalOpen(false)}
        title="Publish AI Course or Workshop"
      >
        <form onSubmit={handleCreateCourse} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1">Course Title</label>
            <input
              type="text"
              {...courseForm.register('title')}
              placeholder="e.g. Build Production n8n & WhatsApp AI Workflows"
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs"
            />
            {courseForm.formState.errors.title && (
              <p className="text-xs text-red-600 mt-1">{courseForm.formState.errors.title.message}</p>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">Category</label>
              <select {...courseForm.register('category')} className="w-full h-9 px-2 border border-slate-300 rounded-lg text-xs bg-white">
                {AI_SUBCATEGORIES.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">Format</label>
              <select {...courseForm.register('format')} className="w-full h-9 px-2 border border-slate-300 rounded-lg text-xs bg-white">
                <option value="LIVE_WORKSHOP">Live Workshop</option>
                <option value="COHORT">Cohort</option>
                <option value="SELF_PACED">Self-Paced</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">Price (KSH)</label>
              <input
                type="number"
                min={0}
                step={100}
                {...courseForm.register('price_ksh')}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-xs font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1">Curriculum Summary</label>
            <textarea
              rows={3}
              {...courseForm.register('description')}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
            />
            {courseForm.formState.errors.description && (
              <p className="text-xs text-red-600 mt-1">{courseForm.formState.errors.description.message}</p>
            )}
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-800">Tools Covered</label>
            <div className="flex flex-wrap gap-1.5">
              {AI_TOOLS_CATALOG.slice(0, 10).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => toggleItem(courseTools, setCourseTools, t)}
                  className={`px-2 py-0.5 text-[11px] rounded border cursor-pointer ${
                    courseTools.includes(t) ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setCourseModalOpen(false)}
              className="px-4 py-2 text-xs text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={courseForm.formState.isSubmitting}
              className="px-4 py-2 text-xs font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer"
            >
              Publish Course
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

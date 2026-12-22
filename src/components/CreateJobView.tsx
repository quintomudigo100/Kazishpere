import React, { useMemo, useState } from 'react';
import { Bot, Plus, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  AI_CATEGORY_NAME,
  AI_EXPERIENCE_LEVELS,
  AI_PROJECT_TYPES,
  AI_REVENUE_PRICING,
  AI_TOOLS_CATALOG,
} from '../lib/aiCatalog.ts';
import {
  CATEGORY_NAMES,
  COMPLETION_DURATIONS,
  EXPERIENCE_LEVELS,
  getCategorySpec,
  getJobTypeBlueprint,
  getSubcategoriesForCategory,
  PAYMENT_TYPES,
  URGENCY_OPTIONS,
} from '../lib/categories.ts';
import { formatKsh, getCategoryImage, KENYAN_LOCATIONS } from '../lib/constants.ts';
import { calculateJobEconomics, publishJobAtomic } from '../lib/ledger.ts';
import { bindMediaFiles } from '../lib/upload.ts';
import type {
  AiDifficultyLevel,
  AiProjectType,
  AppRoute,
  ExperienceLevel,
  JobUrgency,
  LocationType,
  UnifiedAttachment,
  WorkMode,
} from '../lib/types.ts';
import { UnifiedAttachmentUploader } from './AudioModule.tsx';
import { InlineNotice, Modal, SectionHeader } from './ui.tsx';

function workModeToLocationType(mode: WorkMode): LocationType {
  if (mode === 'OFFLINE') return 'PHYSICAL';
  if (mode === 'HYBRID') return 'HYBRID';
  return 'REMOTE';
}

export const CreateJobView: React.FC<{ onNavigate: (route: AppRoute) => void }> = ({ onNavigate }) => {
  const { account, creditWallet } = useAuth();
  const initialCategory = CATEGORY_NAMES[0];
  const initialSubs = getSubcategoriesForCategory(initialCategory);
  const initialNode = initialSubs[0];

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(initialCategory);
  const [subcategory, setSubcategory] = useState(initialNode?.name || 'Software Development');
  const [workMode, setWorkMode] = useState<WorkMode>(initialNode?.defaultWorkMode || 'ONLINE');
  const [locationType, setLocationType] = useState<LocationType>(initialNode?.locationType || 'REMOTE');
  const [location, setLocation] = useState('Remote (Kenya)');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [requiredSkills, setRequiredSkills] = useState<string[]>(initialNode?.skillsRequired.slice(0, 3) || []);
  const [skillDraft, setSkillDraft] = useState('');
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel>(
    initialNode?.defaultExperienceLevel || 'INTERMEDIATE',
  );
  const [requiredTools, setRequiredTools] = useState(initialNode?.defaultTools || '');
  const [toolsTouched, setToolsTouched] = useState(false);
  const [expectedCompletionTime, setExpectedCompletionTime] = useState<string>(
    initialNode?.defaultDuration || COMPLETION_DURATIONS[2],
  );
  const [urgency, setUrgency] = useState<JobUrgency>('STANDARD');
  const [paymentType, setPaymentType] = useState<string>(initialNode?.paymentType || PAYMENT_TYPES[0]);
  const [requirements, setRequirements] = useState('');
  const [evidenceRequirements, setEvidenceRequirements] = useState(
    initialNode?.requiredAttachments || '',
  );
  const [evidenceTouched, setEvidenceTouched] = useState(false);
  const [paymentPerWorker, setPaymentPerWorker] = useState(500);
  const [workersRequired, setWorkersRequired] = useState(5);
  const [deadline, setDeadline] = useState(
    new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10),
  );
  const [attachments, setAttachments] = useState<UnifiedAttachment[]>([]);
  const [aiProjectType, setAiProjectType] = useState<AiProjectType>('ONE_TIME');
  const [aiDifficultyLevel, setAiDifficultyLevel] = useState<AiDifficultyLevel>('INTERMEDIATE');
  const [aiToolsRequired, setAiToolsRequired] = useState<string[]>(
    initialCategory === AI_CATEGORY_NAME ? ['ChatGPT', 'OpenAI API'] : [],
  );
  const [aiToolDraft, setAiToolDraft] = useState('');
  const [isPremiumAiListing, setIsPremiumAiListing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const isAiCategory = category === AI_CATEGORY_NAME;

  const subcategories = useMemo(() => getSubcategoriesForCategory(category), [category]);
  const activeBlueprint = useMemo(
    () => getJobTypeBlueprint(category, subcategory),
    [category, subcategory],
  );

  const groupedSubcategories = useMemo(() => {
    const hasGroups = subcategories.some((s) => Boolean(s.group));
    if (!hasGroups) return { grouped: false as const, flat: subcategories };
    const map = new Map<string, typeof subcategories>();
    for (const sub of subcategories) {
      const key = sub.group || 'General';
      const arr = map.get(key) || [];
      arr.push(sub);
      map.set(key, arr);
    }
    return { grouped: true as const, groups: Array.from(map.entries()) };
  }, [subcategories]);

  const applyBlueprintDefaults = (nextCategory: string, nextSubcategory: string) => {
    const spec = getCategorySpec(nextCategory);
    const bp = getJobTypeBlueprint(nextCategory, nextSubcategory);
    const nextMode = bp?.defaultWorkMode || spec?.defaultWorkMode || 'ONLINE';
    const nextLocType = bp?.locationType || spec?.defaultLocationType || workModeToLocationType(nextMode);
    setWorkMode(nextMode);
    setLocationType(nextLocType);
    if (nextLocType === 'REMOTE') {
      setLocation('Remote (Kenya)');
    } else if (nextLocType === 'HYBRID') {
      setLocation('Hybrid (Kenya)');
    } else if (location === 'Remote (Kenya)' || location === 'Hybrid (Kenya)') {
      setLocation('Nairobi');
    }
    if (bp) {
      setExperienceLevel(bp.defaultExperienceLevel);
      setPaymentType(bp.paymentType);
      setExpectedCompletionTime(bp.defaultDuration);
      if (!toolsTouched) setRequiredTools(bp.defaultTools);
      if (!evidenceTouched) setEvidenceRequirements(bp.requiredAttachments);
      setRequiredSkills(bp.skillsRequired.slice(0, 4));
    }
  };

  const handleCategoryChange = (nextCategory: string) => {
    setCategory(nextCategory);
    const subs = getSubcategoriesForCategory(nextCategory);
    const firstSub = subs[0]?.name || nextCategory;
    setSubcategory(firstSub);
    applyBlueprintDefaults(nextCategory, firstSub);
  };

  const handleSubcategoryChange = (nextSubcategory: string) => {
    setSubcategory(nextSubcategory);
    applyBlueprintDefaults(category, nextSubcategory);
  };

  const handleWorkModeChange = (nextMode: WorkMode) => {
    setWorkMode(nextMode);
    const nextLocType = workModeToLocationType(nextMode);
    setLocationType(nextLocType);
    if (nextLocType === 'REMOTE') {
      setLocation('Remote (Kenya)');
    } else if (nextLocType === 'HYBRID') {
      setLocation('Hybrid (Kenya)');
    } else if (location === 'Remote (Kenya)' || location === 'Hybrid (Kenya)') {
      setLocation('Nairobi');
    }
  };

  const addSkillTag = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    setRequiredSkills((prev) => {
      if (prev.length >= 15) return prev;
      if (prev.some((s) => s.toLowerCase() === clean.toLowerCase())) return prev;
      return [...prev, clean];
    });
  };

  const handleAddSkillFromDraft = () => {
    if (!skillDraft.trim()) return;
    for (const part of skillDraft.split(',')) {
      addSkillTag(part);
    }
    setSkillDraft('');
  };

  const removeSkillTag = (skill: string) => {
    setRequiredSkills((prev) => prev.filter((s) => s !== skill));
  };

  const toggleAiTool = (tool: string) => {
    const clean = tool.trim();
    if (!clean) return;
    setAiToolsRequired((prev) => {
      if (prev.some((t) => t.toLowerCase() === clean.toLowerCase())) {
        return prev.filter((t) => t.toLowerCase() !== clean.toLowerCase());
      }
      if (prev.length >= 15) return prev;
      return [...prev, clean];
    });
  };

  const handleAddCustomAiTool = () => {
    if (!aiToolDraft.trim()) return;
    for (const part of aiToolDraft.split(',')) {
      const clean = part.trim();
      if (clean && !aiToolsRequired.some((t) => t.toLowerCase() === clean.toLowerCase())) {
        setAiToolsRequired((prev) => (prev.length < 15 ? [...prev, clean] : prev));
      }
    }
    setAiToolDraft('');
  };

  const econ = useMemo(
    () => calculateJobEconomics(Number(paymentPerWorker), Number(workersRequired)),
    [paymentPerWorker, workersRequired],
  );

  const premiumAiFee = isAiCategory && isPremiumAiListing ? AI_REVENUE_PRICING.premiumAiListingFeeKsh : 0;
  const totalWalletDebitWithAi = econ.totalWalletDebit + premiumAiFee;

  const availableKsh = account?.kshBalance ?? 0;
  const availableCredits = creditWallet?.availableCredits ?? 0;
  const remainingAfter = availableKsh - totalWalletDebitWithAi;
  const insufficientKsh = remainingAfter < 0;
  const insufficientCredits = availableCredits < 1;

  const handlePublish = async (asDraft: boolean) => {
    if (!account) return;
    if (!title.trim() || !description.trim()) {
      setNotice({ kind: 'error', text: 'Please fill in both the job title and description.' });
      setConfirmOpen(false);
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const pendingSkills = skillDraft
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const mergedSkills = Array.from(new Set([...requiredSkills, ...pendingSkills])).slice(0, 15);

      const mergedAiTools = Array.from(
        new Set([
          ...aiToolsRequired,
          ...aiToolDraft
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        ]),
      ).slice(0, 15);

      const jobId = await publishJobAtomic(account.uid, {
        title,
        category,
        subcategory,
        jobType: activeBlueprint?.jobType || `${subcategory} Assignment`,
        workMode,
        locationType,
        description,
        instructions,
        requiredSkills: mergedSkills,
        experienceLevel,
        requiredTools: requiredTools.trim(),
        location: location.trim() || 'Remote (Kenya)',
        expectedCompletionTime,
        paymentType,
        urgency,
        ...(isAiCategory
          ? {
              aiProjectType,
              aiDifficultyLevel,
              aiToolsRequired: mergedAiTools,
              isPremiumAiListing,
            }
          : {}),
        paymentPerWorker: Number(paymentPerWorker),
        workersRequired: Math.floor(Number(workersRequired)),
        deadline,
        applicationDeadline: deadline,
        requirements,
        evidenceRequirements,
        requiredAttachmentsNote: activeBlueprint?.requiredAttachments || '',
        imageUrl: getCategoryImage(category, workMode, subcategory),
        attachments,
        asDraft,
      });
      if (attachments.length > 0) {
        await bindMediaFiles(attachments, {
          jobId,
          creatorId: account.uid,
          accessScope: 'PUBLIC_JOB',
        });
      }
      setConfirmOpen(false);
      setNotice({
        kind: 'success',
        text: asDraft
          ? 'Job saved as draft.'
          : `Job published! ${formatKsh(econ.totalEscrow)} locked in escrow, ${formatKsh(econ.postingFee)} posting fee (2%)${premiumAiFee > 0 ? `, ${formatKsh(premiumAiFee)} Premium AI Listing,` : ''} and 1 credit charged.`,
      });
      setTimeout(() => onNavigate('my-jobs'), 800);
    } catch (err) {
      setConfirmOpen(false);
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to publish job.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Create Job"
        description="Classify opportunities across all 20 KaziSphere categories. Full job budget plus the 2% posting fee and 1 credit are deducted atomically when publishing."
      />

      {notice && <InlineNotice kind={notice.kind} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Job Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. React Frontend Developer, Nairobi Plumbing Installation, or Swahili Voice-Over"
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-[#047857]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Job Category ({CATEGORY_NAMES.length} Sectors)</label>
              <select
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value)}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {CATEGORY_NAMES.map((catName) => (
                  <option key={catName} value={catName}>
                    {catName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Subcategory</label>
              <select
                value={subcategory}
                onChange={(e) => handleSubcategoryChange(e.target.value)}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {groupedSubcategories.grouped
                  ? groupedSubcategories.groups.map(([groupName, nodes]) => (
                      <optgroup key={groupName} label={groupName}>
                        {nodes.map((node) => (
                          <option key={node.name} value={node.name}>
                            {node.name}
                          </option>
                        ))}
                      </optgroup>
                    ))
                  : groupedSubcategories.flat.map((node) => (
                      <option key={node.name} value={node.name}>
                        {node.name}
                      </option>
                    ))}
              </select>
            </div>

            {activeBlueprint && (
              <div className="sm:col-span-2 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 text-xs text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
                <span>
                  <strong className="text-slate-800">Job Type:</strong> {activeBlueprint.jobType}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-800">Default Mode:</strong> {activeBlueprint.locationType}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-800">Suggested Proof:</strong> {activeBlueprint.requiredAttachments}
                </span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Work Arrangement</label>
              <select
                value={workMode}
                onChange={(e) => handleWorkModeChange(e.target.value as WorkMode)}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="ONLINE">Online (Remote)</option>
                <option value="OFFLINE">Offline (Physical On-Site)</option>
                <option value="HYBRID">Hybrid (Remote + On-Site)</option>
                <option value="SOCIAL_MEDIA">Social Media (Legitimate Only)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Job Location</label>
              <input
                type="text"
                list="create-job-locations"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Select or enter town/city"
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
              />
              <datalist id="create-job-locations">
                {KENYAN_LOCATIONS.map((l) => (
                  <option key={l} value={l} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Required Experience Level</label>
              <select
                value={experienceLevel}
                onChange={(e) => setExperienceLevel(e.target.value as ExperienceLevel)}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {EXPERIENCE_LEVELS.map((lvl) => (
                  <option key={lvl.value} value={lvl.value}>
                    {lvl.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Payment Method</label>
              <select
                value={paymentType}
                onChange={(e) => setPaymentType(e.target.value)}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {PAYMENT_TYPES.map((pt) => (
                  <option key={pt} value={pt}>
                    {pt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Expected Completion Time</label>
              <select
                value={expectedCompletionTime}
                onChange={(e) => setExpectedCompletionTime(e.target.value)}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {COMPLETION_DURATIONS.map((dur) => (
                  <option key={dur} value={dur}>
                    {dur}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Job Urgency</label>
              <select
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as JobUrgency)}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {URGENCY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Payment per Worker (KSH)</label>
              <input
                type="number"
                min={50}
                step={10}
                value={paymentPerWorker}
                onChange={(e) => setPaymentPerWorker(Number(e.target.value))}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Number of Workers</label>
              <input
                type="number"
                min={1}
                max={1000}
                value={workersRequired}
                onChange={(e) => setWorkersRequired(Number(e.target.value))}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Completion Deadline</label>
              <input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Required Tools / Equipment</label>
              <input
                type="text"
                value={requiredTools}
                onChange={(e) => {
                  setToolsTouched(true);
                  setRequiredTools(e.target.value);
                }}
                placeholder="e.g. Laptop, plumbing wrench kit, smartphone camera"
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
              />
            </div>
          </div>

          {isAiCategory && (
            <div className="border border-emerald-200 bg-emerald-50/40 rounded-lg p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bot className="w-4 h-4 text-[#047857]" />
                  <span className="text-xs font-semibold text-slate-900">AI & Automation Project Options</span>
                </div>
                <span className="text-[11px] text-slate-600">
                  Matching AI professionals are automatically notified on publish
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1.5">AI Project Type</label>
                  <select
                    value={aiProjectType}
                    onChange={(e) => setAiProjectType(e.target.value as AiProjectType)}
                    className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    {AI_PROJECT_TYPES.map((pt) => (
                      <option key={pt.value} value={pt.value}>
                        {pt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1.5">AI Difficulty Level</label>
                  <select
                    value={aiDifficultyLevel}
                    onChange={(e) => setAiDifficultyLevel(e.target.value as AiDifficultyLevel)}
                    className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    {AI_EXPERIENCE_LEVELS.map((lvl) => (
                      <option key={lvl.value} value={lvl.value}>
                        {lvl.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-800">
                  AI Tools Required ({aiToolsRequired.length}/15)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {AI_TOOLS_CATALOG.map((tool) => {
                    const active = aiToolsRequired.some((t) => t.toLowerCase() === tool.toLowerCase());
                    return (
                      <button
                        key={tool}
                        type="button"
                        onClick={() => toggleAiTool(tool)}
                        className={`px-2.5 py-1 text-xs rounded-md border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#047857] text-white border-[#047857]'
                            : 'bg-white text-slate-700 border-slate-300 hover:border-[#047857]'
                        }`}
                      >
                        {tool}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={aiToolDraft}
                    onChange={(e) => setAiToolDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        handleAddCustomAiTool();
                      }
                    }}
                    placeholder="Add custom AI model or SDK (e.g. OpenAI Agents SDK, Whisper)"
                    className="flex-1 h-9 px-3 bg-white border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-[#047857]"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomAiTool}
                    className="px-3 h-9 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    Add Tool
                  </button>
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 bg-white border border-emerald-200 rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPremiumAiListing}
                  onChange={(e) => setIsPremiumAiListing(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#047857]"
                />
                <div className="text-xs">
                  <span className="font-semibold text-slate-900">
                    Premium AI Job Listing (+{formatKsh(AI_REVENUE_PRICING.premiumAiListingFeeKsh)})
                  </span>
                  <p className="text-slate-600 mt-0.5">
                    Pins this job at the top of the AI & Automation Marketplace and Promoted Jobs for 14 days with instant talent alerts.
                  </p>
                </div>
              </label>
            </div>
          )}

          {/* Interactive Skill Tags */}
          <div className="space-y-2 border border-slate-200 rounded-lg p-4 bg-slate-50/60">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-800">
                Required Skill Tags ({requiredSkills.length}/15)
              </label>
              {activeBlueprint && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-500">Suggested:</span>
                  {activeBlueprint.skillsRequired
                    .filter((s) => !requiredSkills.some((r) => r.toLowerCase() === s.toLowerCase()))
                    .map((sug) => (
                      <button
                        key={sug}
                        type="button"
                        onClick={() => addSkillTag(sug)}
                        className="text-[11px] font-medium text-[#047857] hover:underline cursor-pointer"
                      >
                        + {sug}
                      </button>
                    ))}
                </div>
              )}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={skillDraft}
                onChange={(e) => setSkillDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    handleAddSkillFromDraft();
                  }
                }}
                placeholder="Type a skill and press Enter (e.g. React, Plumbing, Swahili)"
                className="flex-1 h-9 px-3 bg-white border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-[#047857]"
              />
              <button
                type="button"
                onClick={handleAddSkillFromDraft}
                className="inline-flex items-center gap-1 px-3 h-9 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>

            {requiredSkills.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {requiredSkills.map((skill) => (
                  <button
                    key={skill}
                    type="button"
                    onClick={() => removeSkillTag(skill)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-800 hover:border-red-300 hover:text-red-700 cursor-pointer"
                    title="Remove skill tag"
                  >
                    <span>{skill}</span>
                    <X className="w-3 h-3" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1.5">Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain the job outcome, scope, and deliverables expected."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1.5">Step-by-step Instructions</label>
            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Add clear instructions workers should follow."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Additional Eligibility Notes</label>
              <input
                type="text"
                value={requirements}
                onChange={(e) => setRequirements(e.target.value)}
                placeholder="e.g. Portfolio link, valid license, safety boots"
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Evidence / Proof Requirements</label>
              <input
                type="text"
                value={evidenceRequirements}
                onChange={(e) => {
                  setEvidenceTouched(true);
                  setEvidenceRequirements(e.target.value);
                }}
                placeholder="MP3 audio, before/after photos, PDF report, live URL"
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1.5">
              Supporting Requirements & Instructions (PDF, Images, Video, Audio)
            </label>
            <UnifiedAttachmentUploader
              uploaderName={account?.fullName || 'Creator'}
              uploadType="requirement"
              creatorId={account?.uid}
              attachments={attachments}
              onChange={setAttachments}
              label="Upload job requirements (drawings, guides, images, videos, voice notes)"
              helperText="PDF up to 15 MB · JPG/PNG/WEBP up to 10 MB · MP3/WAV/M4A/AAC/OGG up to 25 MB · MP4/MOV/WEBM up to 50 MB"
            />
          </div>

          <div className="text-xs text-slate-500">
            Note: KaziSphere prohibits fake accounts, spam, impersonation, or deceptive social-media engagement.
          </div>
        </div>

        {/* Live Escrow Cost Panel */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4 lg:sticky lg:top-20">
          <h2 className="text-base font-semibold text-slate-900">Live Job Cost Breakdown</h2>

          <div className="space-y-2.5 text-sm font-mono tabular-nums border-b border-slate-100 pb-4">
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Payment per worker</span>
              <span className="text-slate-900">{formatKsh(paymentPerWorker)}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Workers required</span>
              <span className="text-slate-900">{Math.max(0, Math.floor(workersRequired))}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Total job budget (escrow)</span>
              <span className="font-medium text-slate-900">{formatKsh(econ.totalEscrow)}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Posting fee (2%)</span>
              <span className="text-slate-900">{formatKsh(econ.postingFee)}</span>
            </div>
            {premiumAiFee > 0 && (
              <div className="flex justify-between">
                <span className="font-sans text-slate-600">Premium AI listing</span>
                <span className="text-slate-900">{formatKsh(premiumAiFee)}</span>
              </div>
            )}
            <div className="flex justify-between pt-2 border-t border-slate-100 font-semibold">
              <span className="font-sans text-slate-900">Total wallet debit</span>
              <span className="text-slate-900">{formatKsh(totalWalletDebitWithAi)}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="font-sans text-slate-500">Posting credit</span>
              <span className="text-slate-700">1 credit</span>
            </div>
          </div>

          <div className="space-y-1.5 text-xs font-mono tabular-nums">
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Available wallet</span>
              <span>{formatKsh(availableKsh)}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Remaining after funding</span>
              <span className={insufficientKsh ? 'text-[#B91C1C] font-semibold' : 'text-[#047857] font-semibold'}>
                {formatKsh(remainingAfter)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Available credits</span>
              <span className={insufficientCredits ? 'text-[#B91C1C] font-semibold' : 'text-slate-900'}>
                {availableCredits}
              </span>
            </div>
          </div>

          <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
            Your {formatKsh(econ.totalEscrow)} job budget will be locked in escrow when you publish this job. A {formatKsh(econ.postingFee)} posting fee{premiumAiFee > 0 ? `, ${formatKsh(premiumAiFee)} Premium AI Listing fee,` : ''} and 1 credit will also be charged.
          </p>

          {insufficientKsh && (
            <InlineNotice
              kind="error"
              message={`Insufficient KSH balance. You need ${formatKsh(totalWalletDebitWithAi)} to fund this job (${formatKsh(econ.totalEscrow)} job budget + ${formatKsh(econ.postingFee)} posting fee${premiumAiFee > 0 ? ` + ${formatKsh(premiumAiFee)} Premium AI Listing` : ''}).`}
            />
          )}
          {insufficientCredits && (
            <InlineNotice
              kind="error"
              message="You need 1 credit to post a job. Please purchase credits to continue."
            />
          )}

          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={busy || insufficientKsh || insufficientCredits}
              onClick={() => setConfirmOpen(true)}
              className="w-full h-10 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] disabled:bg-slate-300 cursor-pointer"
            >
              Review & Publish Job
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePublish(true)}
              className="w-full h-10 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Save as Draft
            </button>
          </div>
        </aside>
      </div>

      {/* Job Escrow Confirmation Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Job Escrow Confirmation"
      >
        <div className="space-y-4">
          <div className="text-xs text-slate-600">
            {category} · {subcategory} · {locationType} · {location}
          </div>
          <div className="space-y-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg p-4 bg-slate-50">
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Payment per worker</span>
              <span>{formatKsh(paymentPerWorker)}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Workers</span>
              <span>{Math.floor(workersRequired)}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Total escrow</span>
              <span className="font-medium">{formatKsh(econ.totalEscrow)}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Posting fee (2%)</span>
              <span>{formatKsh(econ.postingFee)}</span>
            </div>
            {premiumAiFee > 0 && (
              <div className="flex justify-between">
                <span className="font-sans text-slate-600">Premium AI listing</span>
                <span>{formatKsh(premiumAiFee)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Posting credit</span>
              <span>1 credit</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-slate-200 font-semibold">
              <span className="font-sans text-slate-900">Total wallet debit</span>
              <span>{formatKsh(totalWalletDebitWithAi)}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="font-sans text-slate-500">Available wallet after funding</span>
              <span className="text-[#047857] font-semibold">{formatKsh(remainingAfter)}</span>
            </div>
          </div>

          <p className="text-xs text-slate-600">
            Completion fee: charged at 5% only when each worker&apos;s completed job is approved (net {formatKsh(econ.workerNetPayment)} per worker).
          </p>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePublish(false)}
              className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] disabled:opacity-60 cursor-pointer"
            >
              {busy ? 'Funding Escrow...' : 'Fund Escrow & Publish Job'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

import type {
  AiBadgeLevel,
  AiDifficultyLevel,
  AiProjectType,
  AiWorkerProfile,
  Job,
} from './types.ts';

export const AI_CATEGORY_NAME = 'AI & Automation';

export const AI_CATEGORY_DESCRIPTION =
  'Find AI professionals, automation specialists, AI developers, AI creators, and AI consultants for business, creative, technical, and research projects.';

export interface AiSubcategorySpec {
  id: string;
  code: string;
  name: string;
  description: string;
  icon: string;
  jobs: string[];
  tools: string[];
  skills: string[];
}

export const AI_SUBCATEGORIES: AiSubcategorySpec[] = [
  {
    id: 'ai-content-creation',
    code: 'A',
    name: 'AI Content Creation',
    description:
      'High-output editorial articles, newsletters, copywriting, scripts, research summaries, and executive presentations.',
    icon: 'FileText',
    jobs: [
      'AI article writing',
      'AI blog creation',
      'AI newsletter creation',
      'AI social media content creation',
      'AI product descriptions',
      'AI copywriting',
      'AI script writing',
      'AI research summaries',
      'AI report generation',
      'AI presentation creation',
    ],
    tools: ['ChatGPT', 'Claude', 'Gemini', 'Microsoft Copilot'],
    skills: ['ChatGPT', 'Claude', 'Gemini', 'Copywriting', 'Prompt Engineering'],
  },
  {
    id: 'ai-video-production',
    code: 'B',
    name: 'AI Video Production',
    description:
      'Generative video production, YouTube/TikTok Reels, AI avatars, explainers, and motion storytelling.',
    icon: 'Video',
    jobs: [
      'AI YouTube video creation',
      'AI TikTok/Reels production',
      'AI advertisements',
      'AI animation creation',
      'AI explainer videos',
      'AI avatar videos',
      'AI video editing',
      'AI storytelling videos',
    ],
    tools: ['Runway', 'Pika', 'ElevenLabs', 'ChatGPT'],
    skills: ['Runway', 'Pika', 'ElevenLabs', 'Video Editing', 'Storyboarding'],
  },
  {
    id: 'ai-graphic-design',
    code: 'C',
    name: 'AI Graphic Design',
    description:
      'Brand identity systems, product imagery, campaign flyers, thumbnails, and custom illustrations.',
    icon: 'Palette',
    jobs: [
      'AI logo creation',
      'AI brand identity',
      'AI posters',
      'AI flyers',
      'AI banners',
      'AI thumbnails',
      'AI product images',
      'AI marketing designs',
      'AI illustrations',
    ],
    tools: ['Midjourney', 'DALL-E', 'Adobe Firefly'],
    skills: ['Midjourney', 'DALL-E', 'Adobe Firefly', 'Brand Design'],
  },
  {
    id: 'ai-chatbot-development',
    code: 'D',
    name: 'AI Chatbot Development',
    description:
      'Website chatbots, WhatsApp AI assistants, sales & booking bots, and internal company knowledge assistants.',
    icon: 'MessageSquareCode',
    jobs: [
      'Website AI chatbot development',
      'WhatsApp AI assistants',
      'Customer support bots',
      'Sales chatbots',
      'Booking assistants',
      'FAQ assistants',
      'Internal company assistants',
    ],
    tools: ['OpenAI API', 'Gemini', 'Claude', 'LangChain', 'n8n'],
    skills: ['OpenAI API', 'Gemini', 'LangChain', 'WhatsApp API', 'RAG'],
  },
  {
    id: 'ai-automation-services',
    code: 'E',
    name: 'AI Automation Services',
    description:
      'End-to-end business workflow, email, CRM, invoice, data, and no-code AI pipeline automation.',
    icon: 'Workflow',
    jobs: [
      'Business workflow automation',
      'Email automation',
      'CRM automation',
      'Data automation',
      'Invoice automation',
      'Report automation',
      'No-code AI automation',
    ],
    tools: ['Zapier AI', 'Make', 'n8n', 'Power Automate'],
    skills: ['Zapier AI', 'Make', 'n8n', 'Power Automate', 'API Webhooks'],
  },
  {
    id: 'ai-agent-development',
    code: 'F',
    name: 'AI Agent Development',
    description:
      'Autonomous research, personal, sales, customer service, BI, and orchestrated multi-agent systems.',
    icon: 'Bot',
    jobs: [
      'AI research agents',
      'AI personal assistants',
      'AI sales agents',
      'AI customer service agents',
      'AI business intelligence agents',
      'Multi-agent systems',
    ],
    tools: ['OpenAI Agents SDK', 'LangGraph', 'CrewAI', 'AutoGen', 'LangChain'],
    skills: ['OpenAI API', 'LangGraph', 'CrewAI', 'AutoGen', 'LangChain', 'Python AI'],
  },
  {
    id: 'ai-software-development',
    code: 'G',
    name: 'AI Software Development',
    description:
      'Full-stack AI web apps, mobile apps, SaaS platforms, model integration, and automated AI testing.',
    icon: 'Code2',
    jobs: [
      'AI websites',
      'AI mobile applications',
      'AI SaaS platforms',
      'AI API integration',
      'Machine learning applications',
      'AI model integration',
      'AI testing',
    ],
    tools: ['OpenAI API', 'Gemini', 'LangChain', 'Python AI'],
    skills: ['Python', 'JavaScript', 'TypeScript', 'React', 'Next.js', 'TensorFlow', 'PyTorch', 'Python AI', 'Machine Learning'],
  },
  {
    id: 'ai-data-services',
    code: 'H',
    name: 'AI Data Services',
    description:
      'High-accuracy data labeling, annotation, dataset preparation, data cleaning, and model evaluation.',
    icon: 'Database',
    jobs: [
      'Data labeling',
      'Data annotation',
      'Dataset preparation',
      'AI model testing',
      'Data cleaning',
      'AI evaluation tasks',
    ],
    tools: ['Python AI', 'Data Science', 'Gemini'],
    skills: ['Data Science', 'Python AI', 'Machine Learning', 'Data Annotation'],
  },
  {
    id: 'ai-voice-audio',
    code: 'I',
    name: 'AI Voice & Audio',
    description:
      'Natural voice-overs, studio narration, podcast cleanup, synthetic audio, and voice enhancement.',
    icon: 'Mic',
    jobs: [
      'AI voice-over',
      'AI narration',
      'Podcast editing',
      'AI audio generation',
      'Voice enhancement',
    ],
    tools: ['ElevenLabs', 'Gemini', 'Runway'],
    skills: ['ElevenLabs', 'Audio Mastering', 'Voice-Over'],
  },
  {
    id: 'ai-translation-localization',
    code: 'J',
    name: 'AI Translation & Localization',
    description:
      'Multilingual translation, subtitle creation, human-in-the-loop language review, and African language AI services.',
    icon: 'Languages',
    jobs: [
      'AI translation',
      'Subtitle creation',
      'Language review',
      'African language AI services',
      'Localization',
    ],
    tools: ['Gemini', 'Claude', 'ChatGPT', 'ElevenLabs'],
    skills: ['Gemini', 'Claude', 'Swahili & African Languages', 'Subtitling', 'Localization'],
  },
  {
    id: 'ai-virtual-assistant',
    code: 'K',
    name: 'AI Virtual Assistant Services',
    description:
      'AI-accelerated administrative operations, inbox triage, scheduling, deep research, and support.',
    icon: 'CalendarCheck',
    jobs: [
      'AI administrative assistant',
      'AI research assistant',
      'Email management',
      'Scheduling assistant',
      'Customer support assistant',
    ],
    tools: ['ChatGPT', 'Claude', 'Microsoft Copilot', 'Zapier AI'],
    skills: ['ChatGPT', 'Microsoft Copilot', 'Zapier AI', 'Research'],
  },
  {
    id: 'ai-marketing-services',
    code: 'L',
    name: 'AI Marketing Services',
    description:
      'AI-driven SEO, ad campaigns, market research, customer analytics, sales funnels, and email marketing.',
    icon: 'TrendingUp',
    jobs: [
      'AI SEO',
      'AI advertising',
      'AI market research',
      'AI customer analysis',
      'AI sales automation',
      'AI email marketing',
    ],
    tools: ['ChatGPT', 'Claude', 'Gemini', 'Make', 'Zapier AI'],
    skills: ['ChatGPT', 'Gemini', 'Make', 'SEO', 'Email Automation'],
  },
  {
    id: 'ai-education-training',
    code: 'M',
    name: 'AI Education & Training',
    description:
      '1-on-1 AI tutoring, live team workshops, prompt engineering bootcamps, and corporate AI enablement.',
    icon: 'GraduationCap',
    jobs: [
      'AI tutors',
      'AI trainers',
      'AI workshops',
      'Prompt engineering training',
      'Corporate AI training',
    ],
    tools: ['ChatGPT', 'Claude', 'Gemini', 'Microsoft Copilot'],
    skills: ['ChatGPT', 'Claude', 'Gemini', 'Microsoft Copilot', 'Prompt Engineering'],
  },
  {
    id: 'ai-consulting',
    code: 'N',
    name: 'AI Consulting',
    description:
      'Executive AI adoption strategy, ROI roadmaps, systems implementation planning, and AI transformation.',
    icon: 'Compass',
    jobs: [
      'AI adoption strategy',
      'Business AI consulting',
      'AI implementation planning',
      'AI transformation consulting',
    ],
    tools: ['Gemini', 'Claude', 'OpenAI API', 'n8n', 'Power Automate'],
    skills: ['AI Strategy', 'Machine Learning', 'OpenAI API', 'Business Transformation'],
  },
];

export const AI_WORKER_SKILLS = [
  'ChatGPT',
  'Claude',
  'Gemini',
  'Microsoft Copilot',
  'Midjourney',
  'DALL-E',
  'Adobe Firefly',
  'Runway',
  'Pika',
  'ElevenLabs',
  'OpenAI API',
  'LangChain',
  'LangGraph',
  'CrewAI',
  'AutoGen',
  'Zapier AI',
  'Make',
  'n8n',
  'Python AI',
  'Machine Learning',
  'Data Science',
] as const;

export const AI_TOOLS_CATALOG = [
  'ChatGPT',
  'Claude',
  'Gemini',
  'Microsoft Copilot',
  'Zapier AI',
  'Make',
  'n8n',
  'Power Automate',
  'OpenAI Agents SDK',
  'LangGraph',
  'CrewAI',
  'AutoGen',
  'OpenAI API',
  'LangChain',
  'Midjourney',
  'DALL-E',
  'Adobe Firefly',
  'Runway',
  'Pika',
  'ElevenLabs',
  'Python',
  'JavaScript',
  'TypeScript',
  'React',
  'Next.js',
  'TensorFlow',
  'PyTorch',
] as const;

export const AI_PROJECT_TYPES: { value: AiProjectType; label: string }[] = [
  { value: 'ONE_TIME', label: 'One-time project' },
  { value: 'FREELANCE_CONTRACT', label: 'Freelance contract' },
  { value: 'MONTHLY_SERVICE', label: 'Monthly service' },
  { value: 'LONG_TERM', label: 'Long-term employment' },
  { value: 'INTERNSHIP', label: 'Internship' },
  { value: 'AI_CONSULTING', label: 'AI consulting' },
];

export const AI_EXPERIENCE_LEVELS: { value: AiDifficultyLevel; label: string }[] = [
  { value: 'BEGINNER', label: 'Beginner' },
  { value: 'INTERMEDIATE', label: 'Intermediate' },
  { value: 'ADVANCED', label: 'Advanced' },
  { value: 'EXPERT', label: 'Expert' },
];

export const AI_VERIFICATION_BADGES: Record<
  AiBadgeLevel,
  { label: string; shortLabel: string; dotColor: string; textColor: string; feeKsh: number; description: string }
> = {
  NONE: {
    label: 'Unverified',
    shortLabel: 'Unverified',
    dotColor: 'bg-slate-400',
    textColor: 'text-slate-600',
    feeKsh: 0,
    description: 'Complete an assessment to earn your verified AI credential.',
  },
  BEGINNER_VERIFIED: {
    label: 'AI Beginner Verified',
    shortLabel: 'AI Beginner Verified',
    dotColor: 'bg-emerald-600',
    textColor: 'text-emerald-800',
    feeKsh: 0,
    description: 'Verified fundamentals in prompting, AI content workflows, and responsible AI usage.',
  },
  PROFESSIONAL_VERIFIED: {
    label: 'AI Professional Verified',
    shortLabel: 'AI Professional Verified',
    dotColor: 'bg-blue-600',
    textColor: 'text-blue-800',
    feeKsh: 250,
    description: 'Verified production competence in AI workflows, automation tools, and client delivery.',
  },
  EXPERT_VERIFIED: {
    label: 'AI Expert Verified',
    shortLabel: 'AI Expert Verified',
    dotColor: 'bg-purple-600',
    textColor: 'text-purple-800',
    feeKsh: 500,
    description: 'Verified mastery of LLM APIs, evaluation, fine-tuning, and full-stack AI engineering.',
  },
  AGENT_BUILDER_VERIFIED: {
    label: 'AI Agent Builder Verified',
    shortLabel: 'AI Agent Builder Verified',
    dotColor: 'bg-amber-500',
    textColor: 'text-amber-800',
    feeKsh: 500,
    description: 'Verified specialist in LangGraph, CrewAI, AutoGen, and autonomous multi-agent systems.',
  },
};

export interface AiAssessmentQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
}

export const AI_ASSESSMENT_TRACKS: {
  badgeLevel: Exclude<AiBadgeLevel, 'NONE'>;
  title: string;
  feeKsh: number;
  questions: AiAssessmentQuestion[];
}[] = [
  {
    badgeLevel: 'BEGINNER_VERIFIED',
    title: 'AI Beginner Verification Assessment',
    feeKsh: 0,
    questions: [
      {
        id: 'b1',
        question: 'Which technique most reliably reduces hallucinations when summarizing a client PDF?',
        options: [
          'Ask the model to guess missing statistics',
          'Provide the exact source text in context and instruct it to cite only supplied facts',
          'Increase creativity without providing context',
          'Use single-word prompts only',
        ],
        correctIndex: 1,
      },
      {
        id: 'b2',
        question: 'When producing AI marketing assets for a commercial client, what should always happen before delivery?',
        options: [
          'Deliver raw unedited drafts immediately',
          'Fact-check outputs, verify brand tone, and ensure license compliance',
          'Skip human review completely',
          'Remove all client requirements',
        ],
        correctIndex: 1,
      },
      {
        id: 'b3',
        question: 'Which tool is purpose-built for generating studio-grade AI voice-overs and narration?',
        options: ['ElevenLabs', 'n8n', 'PyTorch', 'Power Automate'],
        correctIndex: 0,
      },
    ],
  },
  {
    badgeLevel: 'PROFESSIONAL_VERIFIED',
    title: 'AI Professional Verification Assessment',
    feeKsh: 250,
    questions: [
      {
        id: 'p1',
        question: 'In n8n or Make workflow automation, what ensures reliable downstream JSON parsing from an LLM step?',
        options: [
          'Allowing arbitrary conversational markdown prose',
          'Enforcing a strict JSON schema / structured output and validating fields before webhook actions',
          'Disabling error handling retries',
          'Hardcoding static user names',
        ],
        correctIndex: 1,
      },
      {
        id: 'p2',
        question: 'What is the primary role of RAG (Retrieval-Augmented Generation) in a business support chatbot?',
        options: [
          'Generating random videos from text',
          'Grounding responses in up-to-date company knowledge bases without retraining weights',
          'Encrypting browser cookies',
          'Replacing database indexes entirely',
        ],
        correctIndex: 1,
      },
      {
        id: 'p3',
        question: 'Which stack is best suited for no-code CRM + invoice + email automation?',
        options: ['Make / Zapier AI / n8n', 'Midjourney + Pika', 'DALL-E + Blender', 'AutoGen + Whisper only'],
        correctIndex: 0,
      },
    ],
  },
  {
    badgeLevel: 'EXPERT_VERIFIED',
    title: 'AI Expert Verification Assessment',
    feeKsh: 500,
    questions: [
      {
        id: 'e1',
        question: 'Why must API keys for Gemini or OpenAI remain strictly on the backend server in web applications?',
        options: [
          'Browser requests cannot serialize JSON',
          'To protect billing quotas, enforce rate limits, and avoid exposing credentials in client bundles',
          'CSS stylesheets block client fetch requests',
          'To disable TypeScript checking',
        ],
        correctIndex: 1,
      },
      {
        id: 'e2',
        question: 'When evaluating an enterprise AI classifier, which metric matters most for imbalanced fraud detection?',
        options: [
          'Raw accuracy alone',
          'Precision, Recall, and F1-score / PR-AUC across minority classes',
          'Font size of the dashboard',
          'Number of CSS animations',
        ],
        correctIndex: 1,
      },
      {
        id: 'e3',
        question: 'In a React + TypeScript AI SaaS platform, how do you stream long responses without UI blocking?',
        options: [
          'Server-Sent Events (SSE) or ReadableStream incremental deltas',
          'Blocking synchronous XHR loops',
          'Storing audio in localStorage every millisecond',
          'Reloading the full browser page per token',
        ],
        correctIndex: 0,
      },
    ],
  },
  {
    badgeLevel: 'AGENT_BUILDER_VERIFIED',
    title: 'AI Agent Builder Verification Assessment',
    feeKsh: 500,
    questions: [
      {
        id: 'a1',
        question: 'What distinguishes a LangGraph stateful multi-agent workflow from a single prompt call?',
        options: [
          'Static HTML rendering',
          'Explicit cyclic state graphs, conditional tool routing, memory checkpoints, and human-in-the-loop gates',
          'Higher CSS specificity',
          'Eliminating tool validation',
        ],
        correctIndex: 1,
      },
      {
        id: 'a2',
        question: 'How do you prevent an autonomous sales or support agent from looping indefinitely or executing unsafe actions?',
        options: [
          'Remove all step limits',
          'Enforce max iteration budgets, strict tool-call parameter validation, and approval gates for external side effects',
          'Disable logging completely',
          'Run agents without schemas',
        ],
        correctIndex: 1,
      },
      {
        id: 'a3',
        question: 'Which frameworks specialize in multi-agent orchestration and collaborative agent roles?',
        options: [
          'LangGraph, CrewAI, AutoGen, and OpenAI Agents SDK',
          'Midjourney and Adobe Firefly',
          'ElevenLabs and Pika',
          'Figma and Canva',
        ],
        correctIndex: 0,
      },
    ],
  },
];

export const AI_REVENUE_PRICING = {
  featuredProFeeKsh: 500,
  featuredProDays: 30,
  businessProSubKsh: 1500,
  businessProDays: 30,
  premiumAiListingFeeKsh: 300,
} as const;

export function getAiSubcategoryByName(name: string): AiSubcategorySpec | undefined {
  const norm = name.trim().toLowerCase();
  return AI_SUBCATEGORIES.find((s) => s.name.toLowerCase() === norm);
}

export function getAiProjectTypeLabel(type?: AiProjectType): string {
  return AI_PROJECT_TYPES.find((p) => p.value === type)?.label || 'One-time project';
}

export function getAiExperienceLabel(level?: AiDifficultyLevel): string {
  return AI_EXPERIENCE_LEVELS.find((l) => l.value === level)?.label || 'Intermediate';
}

export interface AiWorkerMatchCriteria {
  requiredSkills: string[];
  requiredTools: string[];
  experienceLevel?: AiDifficultyLevel;
  location?: string;
  budgetKsh?: number;
}

export function computeAiWorkerMatchScore(
  worker: AiWorkerProfile,
  criteria: AiWorkerMatchCriteria,
): { score: number; reasons: string[] } {
  let score = 15;
  const reasons: string[] = [];

  const workerSkillSet = new Set([
    ...(worker.ai_skills || []).map((s) => s.toLowerCase()),
    ...(worker.ai_tools || []).map((t) => t.toLowerCase()),
  ]);

  const reqTargets = Array.from(
    new Set([...(criteria.requiredSkills || []), ...(criteria.requiredTools || [])].map((s) => s.trim()).filter(Boolean)),
  );

  let matchedCount = 0;
  for (const target of reqTargets) {
    const tl = target.toLowerCase();
    if (
      workerSkillSet.has(tl) ||
      Array.from(workerSkillSet).some((ws) => ws.includes(tl) || tl.includes(ws))
    ) {
      matchedCount += 1;
    }
  }

  if (reqTargets.length > 0 && matchedCount > 0) {
    const pts = Math.min(35, Math.round((matchedCount / reqTargets.length) * 30) + 5);
    score += pts;
    reasons.push(`Matches ${matchedCount}/${reqTargets.length} AI skills & tools`);
  }

  // Verification & Portfolio
  if (worker.badge_level && worker.badge_level !== 'NONE') {
    score += 12;
    reasons.push(AI_VERIFICATION_BADGES[worker.badge_level].shortLabel);
  }
  if ((worker.portfolio_count || 0) > 0) {
    score += Math.min(10, worker.portfolio_count * 3);
    reasons.push(`${worker.portfolio_count} portfolio item${worker.portfolio_count === 1 ? '' : 's'}`);
  }

  // Experience & previous AI projects
  const expRank: Record<AiDifficultyLevel, number> = {
    BEGINNER: 1,
    INTERMEDIATE: 2,
    ADVANCED: 3,
    EXPERT: 4,
  };
  if (criteria.experienceLevel) {
    if (expRank[worker.ai_experience_level] >= expRank[criteria.experienceLevel]) {
      score += 10;
    }
  }
  if ((worker.previous_ai_projects || 0) > 0 || (worker.jobs_completed || 0) > 0) {
    score += Math.min(10, ((worker.previous_ai_projects || 0) + (worker.jobs_completed || 0)) * 2);
  }

  // Rating
  if ((worker.rating || 5) >= 4.5) {
    score += 8;
  }

  // Availability & Location
  if (worker.availability === 'AVAILABLE') {
    score += 6;
    reasons.push('Available now');
  }
  const jobLoc = (criteria.location || '').trim().toLowerCase();
  const wLoc = (worker.location || '').trim().toLowerCase();
  if (!jobLoc || jobLoc.includes('remote') || (wLoc && (wLoc.includes(jobLoc) || jobLoc.includes(wLoc)))) {
    score += 6;
  }

  // Budget compatibility
  if (criteria.budgetKsh && criteria.budgetKsh > 0 && worker.hourly_rate_ksh > 0) {
    if (worker.hourly_rate_ksh <= criteria.budgetKsh) {
      score += 5;
    }
  }

  return {
    score: Math.min(99, Math.max(12, score)),
    reasons: reasons.slice(0, 3),
  };
}

export function computeAiJobRecommendationScore(
  job: Job,
  worker: AiWorkerProfile | null,
): { score: number; reasons: string[] } {
  if (!worker) return { score: 0, reasons: [] };
  const workerTokens = new Set([
    ...(worker.ai_skills || []).map((s) => s.toLowerCase()),
    ...(worker.ai_tools || []).map((t) => t.toLowerCase()),
  ]);

  let score = 20;
  const reasons: string[] = [];

  const jobTargets = Array.from(
    new Set([...(job.requiredSkills || []), ...(job.aiToolsRequired || [])].map((s) => s.trim()).filter(Boolean)),
  );
  let matched = 0;
  for (const t of jobTargets) {
    const tl = t.toLowerCase();
    if (workerTokens.has(tl) || Array.from(workerTokens).some((w) => w.includes(tl) || tl.includes(w))) {
      matched += 1;
    }
  }
  if (jobTargets.length > 0 && matched > 0) {
    score += Math.min(40, Math.round((matched / jobTargets.length) * 35) + 8);
    reasons.push(`Matches ${matched}/${jobTargets.length} tools & skills`);
  }

  if (worker.badge_level && worker.badge_level !== 'NONE') {
    score += 10;
  }
  if (worker.availability === 'AVAILABLE') {
    score += 8;
  }
  const jobLoc = (job.location || '').toLowerCase();
  const wLoc = (worker.location || '').toLowerCase();
  if (job.workMode === 'ONLINE' || job.locationType === 'REMOTE' || jobLoc.includes('remote') || (wLoc && jobLoc.includes(wLoc))) {
    score += 10;
    reasons.push('Location fit');
  }
  if (job.isPremiumAiListing) {
    score += 5;
  }

  return {
    score: Math.min(99, Math.max(15, score)),
    reasons: reasons.slice(0, 3),
  };
}

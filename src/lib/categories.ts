import {
  AI_CATEGORY_DESCRIPTION,
  AI_CATEGORY_NAME,
  AI_SUBCATEGORIES,
} from './aiCatalog.ts';
import {
  OFFLINE_CATEGORIES,
  ONLINE_CATEGORIES,
  SOCIAL_MEDIA_CATEGORIES,
} from './constants.ts';
import type {
  ExperienceLevel,
  Job,
  JobUrgency,
  LocationType,
  UserAccount,
  WorkMode,
} from './types.ts';

export interface SubcategoryNode {
  name: string;
  group?: string;
  jobType: string;
  skillsRequired: string[];
  locationType: LocationType;
  defaultWorkMode: WorkMode;
  requiredAttachments: string;
  paymentType: string;
  defaultExperienceLevel: ExperienceLevel;
  defaultTools: string;
  defaultDuration: string;
}

export interface CategoryTaxonomy {
  id: string;
  name: string;
  summary: string;
  defaultWorkMode: WorkMode;
  defaultLocationType: LocationType;
  subcategories: SubcategoryNode[];
}

export const PAYMENT_TYPES = [
  'Fixed Escrow (Per Worker)',
  'Milestone Escrow',
  'Hourly Rate (Escrow)',
  'Daily Rate (Escrow)',
  'Task + Performance Bonus',
] as const;

export const EXPERIENCE_LEVELS: { value: ExperienceLevel; label: string }[] = [
  { value: 'ANY', label: 'Any Experience Level' },
  { value: 'ENTRY', label: 'Entry Level (Beginner)' },
  { value: 'INTERMEDIATE', label: 'Intermediate (1–3 yrs)' },
  { value: 'EXPERT', label: 'Expert / Specialist' },
];

export const COMPLETION_DURATIONS = [
  'Less than 24 hours',
  '1–3 days',
  '3–7 days',
  '1–2 weeks',
  '2–4 weeks',
  '1+ month',
] as const;

export const URGENCY_OPTIONS: { value: JobUrgency; label: string }[] = [
  { value: 'STANDARD', label: 'Standard' },
  { value: 'URGENT', label: 'Urgent' },
  { value: 'IMMEDIATE', label: 'Immediate Start' },
];

function buildNode(
  name: string,
  opts: Partial<Omit<SubcategoryNode, 'name'>> & {
    defaultWorkMode: WorkMode;
    locationType: LocationType;
  },
): SubcategoryNode {
  return {
    name,
    group: opts.group,
    jobType: opts.jobType || `${name} Assignment`,
    skillsRequired: opts.skillsRequired || [name, 'Communication', 'Quality Assurance'],
    locationType: opts.locationType,
    defaultWorkMode: opts.defaultWorkMode,
    requiredAttachments:
      opts.requiredAttachments ||
      (opts.locationType === 'PHYSICAL'
        ? 'Before & after photos, signed delivery/site sheet or PDF report'
        : 'Source files, screenshots, PDF summary or link proof'),
    paymentType: opts.paymentType || 'Fixed Escrow (Per Worker)',
    defaultExperienceLevel: opts.defaultExperienceLevel || 'INTERMEDIATE',
    defaultTools:
      opts.defaultTools ||
      (opts.locationType === 'REMOTE'
        ? 'Laptop or smartphone, reliable internet'
        : 'Relevant field tools, protective gear / smartphone'),
    defaultDuration: opts.defaultDuration || '3–7 days',
  };
}

// Preserve every existing Online / Offline / Social Media entry while layering full hierarchical taxonomy
const EXISTING_ONLINE_EXTRAS = ONLINE_CATEGORIES.filter(
  (c) =>
    ![
      'Web development',
      'Mobile development',
      'UI/UX',
      'Data entry',
      'Software testing',
      'Technical writing',
      'Virtual assistance',
      'Research',
      'Transcription',
      'Translation',
      'Customer support',
      'Online tutoring',
    ].includes(c),
);

const EXISTING_OFFLINE_EXTRAS = OFFLINE_CATEGORIES.filter(
  (c) => !['Delivery', 'Construction assistance'].includes(c),
);

const EXISTING_SOCIAL_EXTRAS = SOCIAL_MEDIA_CATEGORIES.filter(
  (c) =>
    ![
      'Social media management',
      'Content creation',
      'Community management',
      'Brand promotion',
    ].includes(c),
);

export const JOB_CATEGORIES: CategoryTaxonomy[] = [
  {
    id: 'ai-and-automation',
    name: AI_CATEGORY_NAME,
    summary: AI_CATEGORY_DESCRIPTION,
    defaultWorkMode: 'ONLINE',
    defaultLocationType: 'REMOTE',
    subcategories: AI_SUBCATEGORIES.map((sub) =>
      buildNode(sub.name, {
        group: `${sub.code}. ${sub.name}`,
        jobType: sub.jobs[0] || `${sub.name} Project`,
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: Array.from(new Set([...sub.skills, ...sub.jobs.slice(0, 2)])).slice(0, 6),
        defaultTools: sub.tools.join(', '),
        requiredAttachments: 'Working AI output, prompts/workflow JSON, screenshots, repo link, or demo video',
      }),
    ),
  },
  {
    id: 'online-jobs',
    name: 'Online Jobs',
    summary: 'Technology & IT, Digital Services, and remote freelance assignments.',
    defaultWorkMode: 'ONLINE',
    defaultLocationType: 'REMOTE',
    subcategories: [
      // Technology & IT
      buildNode('Software Development', {
        group: 'Technology & IT',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['TypeScript', 'Python', 'API Design', 'Git'],
        defaultTools: 'Development IDE, Git',
        requiredAttachments: 'Repository link, test suite report, or walkthrough video',
      }),
      buildNode('Web Development', {
        group: 'Technology & IT',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['React', 'HTML/CSS', 'Tailwind', 'REST APIs'],
        defaultTools: 'Code editor, browser devtools',
      }),
      buildNode('Mobile App Development', {
        group: 'Technology & IT',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['React Native', 'Flutter', 'Kotlin', 'Swift'],
        defaultTools: 'Mobile emulator / test device',
      }),
      buildNode('AI & Machine Learning', {
        group: 'Technology & IT',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['Python', 'Data Labeling', 'Model Evaluation', 'Prompt Engineering'],
        defaultTools: 'Python notebook, GPU/cloud workspace',
      }),
      buildNode('Data Science', {
        group: 'Technology & IT',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['Python', 'SQL', 'Statistics', 'Data Visualization'],
        requiredAttachments: 'Analysis notebook, CSV output, PDF report',
      }),
      buildNode('Data Entry', {
        group: 'Technology & IT',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['Spreadsheets', 'Accuracy', 'Fast Typing'],
        defaultExperienceLevel: 'ENTRY',
        defaultDuration: '1–3 days',
      }),
      buildNode('Database Management', {
        group: 'Technology & IT',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['SQL', 'PostgreSQL', 'Firestore', 'Backups'],
      }),
      buildNode('Cybersecurity', {
        group: 'Technology & IT',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['Security Auditing', 'OWASP', 'Penetration Testing'],
        defaultExperienceLevel: 'EXPERT',
        requiredAttachments: 'Vulnerability assessment PDF report',
      }),
      buildNode('Cloud Computing', {
        group: 'Technology & IT',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['GCP', 'AWS', 'Docker', 'CI/CD'],
        defaultExperienceLevel: 'EXPERT',
      }),
      buildNode('IT Support', {
        group: 'Technology & IT',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['Troubleshooting', 'Networking', 'Remote Desktop'],
      }),
      buildNode('Software Testing', {
        group: 'Technology & IT',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['QA Testing', 'Bug Reporting', 'Automated Tests'],
        requiredAttachments: 'Bug log PDF, screen recording video (MP4/WEBM)',
      }),
      buildNode('UI/UX Design', {
        group: 'Technology & IT',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['Figma', 'Wireframing', 'Design Systems', 'Prototyping'],
        requiredAttachments: 'Figma link, PNG/WEBP screens, design spec PDF',
      }),
      buildNode('Technical Writing', {
        group: 'Technology & IT',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['API Docs', 'Markdown', 'Technical Editing'],
        requiredAttachments: 'Draft PDF or markdown documentation',
      }),
      // Digital Services
      buildNode('Virtual Assistant', {
        group: 'Digital Services',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['Scheduling', 'Email Management', 'Google Workspace'],
        defaultExperienceLevel: 'ENTRY',
      }),
      buildNode('Online Research', {
        group: 'Digital Services',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['Desk Research', 'Fact Checking', 'Report Writing'],
        requiredAttachments: 'Research findings PDF with citations',
      }),
      buildNode('Transcription', {
        group: 'Digital Services',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['Audio Transcription', 'Listening', 'Proofreading'],
        requiredAttachments: 'Transcript PDF/doc and timestamped audio check',
      }),
      buildNode('Translation', {
        group: 'Digital Services',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['Swahili', 'English', 'Localization'],
      }),
      buildNode('Customer Support', {
        group: 'Digital Services',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['Ticket Handling', 'CRM', 'Written Communication'],
        defaultExperienceLevel: 'ENTRY',
      }),
      buildNode('Online Tutoring', {
        group: 'Digital Services',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['Teaching', 'Lesson Planning', 'Video Conferencing'],
      }),
      buildNode('Digital Consulting', {
        group: 'Digital Services',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['Digital Strategy', 'Analytics', 'Operations'],
        defaultExperienceLevel: 'EXPERT',
      }),
      buildNode('Remote Administration', {
        group: 'Digital Services',
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: ['Back-Office Admin', 'Spreadsheets', 'Record Keeping'],
      }),
      ...EXISTING_ONLINE_EXTRAS.map((name) =>
        buildNode(name, {
          group: 'Existing Online Specialties',
          defaultWorkMode: 'ONLINE',
          locationType: 'REMOTE',
          skillsRequired: [name, 'Remote Delivery'],
        }),
      ),
    ],
  },
  {
    id: 'offline-jobs',
    name: 'Offline Jobs',
    summary: 'Construction & Engineering, Agriculture, Transport & Logistics, and local field work.',
    defaultWorkMode: 'OFFLINE',
    defaultLocationType: 'PHYSICAL',
    subcategories: [
      // Construction & Engineering
      buildNode('Masonry', {
        group: 'Construction & Engineering',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Bricklaying', 'Concrete Mixing', 'Blueprint Reading'],
        defaultTools: 'Trowel, spirit level, safety boots',
        paymentType: 'Daily Rate (Escrow)',
      }),
      buildNode('Plumbing', {
        group: 'Construction & Engineering',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Pipe Fitting', 'Leak Repair', 'Drainage'],
        defaultTools: 'Pipe wrench, threading tools',
      }),
      buildNode('Electrical Installation', {
        group: 'Construction & Engineering',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Wiring', 'Circuit Breakers', 'EPRA Safety'],
        defaultTools: 'Multimeter, insulated toolkit',
      }),
      buildNode('Carpentry', {
        group: 'Construction & Engineering',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Woodworking', 'Roofing Trusses', 'Cabinetry'],
        defaultTools: 'Saw, chisel, measuring tape',
      }),
      buildNode('Welding', {
        group: 'Construction & Engineering',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Arc Welding', 'Metal Cutting', 'Grinding'],
        defaultTools: 'Welding machine, welding mask, gloves',
      }),
      buildNode('Painting', {
        group: 'Construction & Engineering',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Interior Painting', 'Surface Prep', 'Finishing'],
        defaultTools: 'Rollers, brushes, drop cloths',
      }),
      buildNode('Roofing', {
        group: 'Construction & Engineering',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Iron Sheets', 'Waterproofing', 'Safety Harness'],
      }),
      buildNode('Tiling', {
        group: 'Construction & Engineering',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Floor Tiling', 'Grouting', 'Leveling'],
      }),
      buildNode('Architecture', {
        group: 'Construction & Engineering',
        defaultWorkMode: 'HYBRID',
        locationType: 'HYBRID',
        skillsRequired: ['AutoCAD', 'Structural Drawings', 'Site Planning'],
        defaultExperienceLevel: 'EXPERT',
        requiredAttachments: 'CAD PDF drawings and 3D renders',
      }),
      buildNode('Civil Engineering', {
        group: 'Construction & Engineering',
        defaultWorkMode: 'HYBRID',
        locationType: 'HYBRID',
        skillsRequired: ['Structural Analysis', 'BOQ', 'Site Inspection'],
        defaultExperienceLevel: 'EXPERT',
      }),
      buildNode('Site Supervision', {
        group: 'Construction & Engineering',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Team Coordination', 'Safety Compliance', 'Progress Reporting'],
      }),
      buildNode('Building Maintenance', {
        group: 'Construction & Engineering',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['General Repairs', 'Inspection', 'Preventive Maintenance'],
      }),
      // Agriculture
      buildNode('Farming', {
        group: 'Agriculture',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Crop Planting', 'Irrigation', 'Harvesting'],
      }),
      buildNode('Livestock Farming', {
        group: 'Agriculture',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Dairy Care', 'Feeding', 'Animal Health'],
      }),
      buildNode('Poultry Farming', {
        group: 'Agriculture',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Brooding', 'Biosecurity', 'Feed Management'],
      }),
      buildNode('Fisheries', {
        group: 'Agriculture',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Aquaculture', 'Pond Maintenance', 'Water Quality'],
      }),
      buildNode('Agribusiness', {
        group: 'Agriculture',
        defaultWorkMode: 'HYBRID',
        locationType: 'HYBRID',
        skillsRequired: ['Farm Supply Chain', 'Produce Grading', 'Market Linkages'],
      }),
      buildNode('Farm Labour', {
        group: 'Agriculture',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Weeding', 'Harvesting', 'Sorting'],
        defaultExperienceLevel: 'ENTRY',
      }),
      buildNode('Agricultural Consultancy', {
        group: 'Agriculture',
        defaultWorkMode: 'HYBRID',
        locationType: 'HYBRID',
        skillsRequired: ['Agronomy', 'Soil Testing', 'Crop Advisory'],
        defaultExperienceLevel: 'EXPERT',
      }),
      // Transport & Logistics
      buildNode('Driving', {
        group: 'Transport & Logistics',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Valid DL', 'Route Navigation', 'Safe Driving'],
        defaultTools: 'Valid driving license, smartphone with GPS',
      }),
      buildNode('Delivery Services', {
        group: 'Transport & Logistics',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Last-Mile Delivery', 'Customer Handoff', 'Proof of Delivery'],
        defaultDuration: 'Less than 24 hours',
      }),
      buildNode('Courier Services', {
        group: 'Transport & Logistics',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Parcel Handling', 'Dispatch Tracking', 'Time Management'],
        defaultDuration: 'Less than 24 hours',
      }),
      buildNode('Truck Driving', {
        group: 'Transport & Logistics',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Heavy Commercial DL', 'Long Haul', 'Cargo Securing'],
      }),
      buildNode('Motorcycle Delivery', {
        group: 'Transport & Logistics',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Boda Riding', 'Road Safety', 'Fast Dispatch'],
        defaultTools: 'Roadworthy motorcycle, helmet, reflector jacket',
        defaultDuration: 'Less than 24 hours',
      }),
      buildNode('Warehouse Operations', {
        group: 'Transport & Logistics',
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: ['Inventory Picking', 'Loading', 'Stock Counting'],
      }),
      buildNode('Logistics Management', {
        group: 'Transport & Logistics',
        defaultWorkMode: 'HYBRID',
        locationType: 'HYBRID',
        skillsRequired: ['Fleet Scheduling', 'Waybill Audits', 'Supply Chain'],
      }),
      ...EXISTING_OFFLINE_EXTRAS.map((name) =>
        buildNode(name, {
          group: 'Existing Offline Tasks',
          defaultWorkMode: 'OFFLINE',
          locationType: 'PHYSICAL',
          skillsRequired: [name, 'On-Site Execution'],
        }),
      ),
    ],
  },
  {
    id: 'social-media-jobs',
    name: 'Social Media Jobs',
    summary: 'Legitimate content creation, page growth, and verified brand campaigns.',
    defaultWorkMode: 'SOCIAL_MEDIA',
    defaultLocationType: 'REMOTE',
    subcategories: [
      buildNode('Social Media Management', {
        defaultWorkMode: 'SOCIAL_MEDIA',
        locationType: 'REMOTE',
        skillsRequired: ['Content Calendar', 'Analytics', 'Copywriting'],
      }),
      buildNode('Content Creation', {
        defaultWorkMode: 'SOCIAL_MEDIA',
        locationType: 'HYBRID',
        skillsRequired: ['Short-Form Video', 'Storytelling', 'Editing'],
        requiredAttachments: 'MP4/MOV reels, photo assets, or live post links',
      }),
      buildNode('Influencer Marketing', {
        defaultWorkMode: 'SOCIAL_MEDIA',
        locationType: 'REMOTE',
        skillsRequired: ['Creator Outreach', 'Campaign Tracking', 'Brand Alignment'],
      }),
      buildNode('Community Management', {
        defaultWorkMode: 'SOCIAL_MEDIA',
        locationType: 'REMOTE',
        skillsRequired: ['Audience Engagement', 'Moderation', 'Customer Replies'],
      }),
      buildNode('Facebook Marketing', {
        defaultWorkMode: 'SOCIAL_MEDIA',
        locationType: 'REMOTE',
        skillsRequired: ['Meta Business Suite', 'Ad Targeting', 'Page Growth'],
      }),
      buildNode('TikTok Marketing', {
        defaultWorkMode: 'SOCIAL_MEDIA',
        locationType: 'HYBRID',
        skillsRequired: ['TikTok Trends', 'Vertical Video', 'Hooks'],
      }),
      buildNode('Instagram Marketing', {
        defaultWorkMode: 'SOCIAL_MEDIA',
        locationType: 'HYBRID',
        skillsRequired: ['Reels', 'Carousel Design', 'Hashtag Strategy'],
      }),
      buildNode('YouTube Management', {
        defaultWorkMode: 'SOCIAL_MEDIA',
        locationType: 'REMOTE',
        skillsRequired: ['YouTube SEO', 'Thumbnails', 'Retention Analytics'],
      }),
      buildNode('Brand Promotion', {
        defaultWorkMode: 'SOCIAL_MEDIA',
        locationType: 'HYBRID',
        skillsRequired: ['Brand Messaging', 'Product Demos', 'Authentic Advocacy'],
      }),
      buildNode('Social Media Advertising', {
        defaultWorkMode: 'SOCIAL_MEDIA',
        locationType: 'REMOTE',
        skillsRequired: ['Paid Social', 'A/B Testing', 'ROAS Reporting'],
      }),
      ...EXISTING_SOCIAL_EXTRAS.map((name) =>
        buildNode(name, {
          group: 'Additional Social Media Tasks',
          defaultWorkMode: 'SOCIAL_MEDIA',
          locationType: 'REMOTE',
          skillsRequired: [name, 'Authentic Engagement'],
        }),
      ),
    ],
  },
  {
    id: 'business-entrepreneurship',
    name: 'Business & Entrepreneurship',
    summary: 'Strategy, sales growth, procurement, and startup execution.',
    defaultWorkMode: 'HYBRID',
    defaultLocationType: 'HYBRID',
    subcategories: [
      'Business Consulting',
      'Market Research',
      'Business Planning',
      'Sales Representatives',
      'Customer Acquisition',
      'Entrepreneurship Support',
      'Franchise Management',
      'Import & Export Services',
      'Procurement Services',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: 'HYBRID',
        locationType: 'HYBRID',
        skillsRequired: [name, 'B2B Communication', 'Financial Literacy'],
      }),
    ),
  },
  {
    id: 'finance-accounting',
    name: 'Finance & Accounting',
    summary: 'Bookkeeping, tax compliance, audits, payroll, and financial analysis.',
    defaultWorkMode: 'ONLINE',
    defaultLocationType: 'REMOTE',
    subcategories: [
      'Accounting',
      'Bookkeeping',
      'Financial Analysis',
      'Tax Services',
      'Auditing',
      'Payroll Management',
      'Investment Research',
      'Banking Services',
      'Cryptocurrency Services',
      'Forex Services',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: [name, 'Excel / QuickBooks', 'Regulatory Compliance'],
        requiredAttachments: 'Reconciled ledger PDF or spreadsheet summary',
      }),
    ),
  },
  {
    id: 'marketing-advertising',
    name: 'Marketing & Advertising',
    summary: 'SEO, lead generation, copywriting, PR, and brand campaigns.',
    defaultWorkMode: 'ONLINE',
    defaultLocationType: 'REMOTE',
    subcategories: [
      'Digital Marketing',
      'SEO Services',
      'Email Marketing',
      'Copywriting',
      'Advertising Campaigns',
      'Public Relations',
      'Market Research',
      'Lead Generation',
      'Branding Services',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: 'ONLINE',
        locationType: 'REMOTE',
        skillsRequired: [name, 'Campaign Analytics', 'Conversion Copy'],
      }),
    ),
  },
  {
    id: 'creative-media',
    name: 'Creative & Media',
    summary: 'Design, photography, film, animation, voice acting, and audio production.',
    defaultWorkMode: 'HYBRID',
    defaultLocationType: 'HYBRID',
    subcategories: [
      'Graphic Design',
      'Logo Design',
      'Photography',
      'Videography',
      'Video Editing',
      'Animation',
      'Music Production',
      'Voice Acting',
      'Film Production',
      'Illustration',
      'Fashion Design',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode:
          ['Photography', 'Videography', 'Film Production', 'Fashion Design'].includes(name)
            ? 'HYBRID'
            : 'ONLINE',
        locationType:
          ['Photography', 'Videography', 'Film Production', 'Fashion Design'].includes(name)
            ? 'HYBRID'
            : 'REMOTE',
        skillsRequired: [name, 'Creative Direction', 'Post-Production'],
        requiredAttachments: 'High-res PNG/WEBP, MP4 preview, or MP3/WAV master',
      }),
    ),
  },
  {
    id: 'education-training',
    name: 'Education & Training',
    summary: 'Tutoring, courses, academic research, language, and career coaching.',
    defaultWorkMode: 'HYBRID',
    defaultLocationType: 'HYBRID',
    subcategories: [
      'Teaching',
      'Online Courses',
      'Tutoring',
      'Language Training',
      'Skills Training',
      'Academic Research',
      'Career Coaching',
      'Professional Training',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: ['Online Courses', 'Language Training', 'Academic Research'].includes(name)
          ? 'ONLINE'
          : 'HYBRID',
        locationType: ['Online Courses', 'Language Training', 'Academic Research'].includes(name)
          ? 'REMOTE'
          : 'HYBRID',
        skillsRequired: [name, 'Curriculum Design', 'Instruction'],
      }),
    ),
  },
  {
    id: 'healthcare-medical',
    name: 'Healthcare & Medical',
    summary: 'Qualified clinical support, caregiving, pharmacy, fitness, and nutrition.',
    defaultWorkMode: 'OFFLINE',
    defaultLocationType: 'PHYSICAL',
    subcategories: [
      'Nursing Services',
      'Medical Assistance',
      'Healthcare Consultation',
      'Pharmacy Services',
      'Laboratory Services',
      'Caregiving',
      'Fitness Training',
      'Nutrition Services',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: ['Healthcare Consultation', 'Nutrition Services'].includes(name) ? 'HYBRID' : 'OFFLINE',
        locationType: ['Healthcare Consultation', 'Nutrition Services'].includes(name) ? 'HYBRID' : 'PHYSICAL',
        skillsRequired: [name, 'Patient Care', 'Safety Hygiene'],
      }),
    ),
  },
  {
    id: 'hospitality-tourism',
    name: 'Hospitality & Tourism',
    summary: 'Catering, hotel support, culinary roles, tour guiding, and travel planning.',
    defaultWorkMode: 'OFFLINE',
    defaultLocationType: 'PHYSICAL',
    subcategories: [
      'Hotel Services',
      'Catering',
      'Cooking',
      'Baking',
      'Waiter Services',
      'Event Hospitality',
      'Tour Guide Services',
      'Travel Planning',
      'Cleaning Services',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: name === 'Travel Planning' ? 'ONLINE' : 'OFFLINE',
        locationType: name === 'Travel Planning' ? 'REMOTE' : 'PHYSICAL',
        skillsRequired: [name, 'Guest Service', 'Food & Hygiene Standards'],
      }),
    ),
  },
  {
    id: 'domestic-personal-services',
    name: 'Domestic & Personal Services',
    summary: 'Home care, gardening, childcare, elder care, and personal beauty services.',
    defaultWorkMode: 'OFFLINE',
    defaultLocationType: 'PHYSICAL',
    subcategories: [
      'House Cleaning',
      'Laundry Services',
      'Gardening',
      'Childcare',
      'Elder Care',
      'Personal Assistance',
      'Beauty Services',
      'Hairdressing',
      'Makeup Services',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: [name, 'Reliability', 'Attention to Detail'],
      }),
    ),
  },
  {
    id: 'manufacturing-industrial',
    name: 'Manufacturing & Industrial',
    summary: 'Plant operations, assembly, quality control, packaging, and maintenance.',
    defaultWorkMode: 'OFFLINE',
    defaultLocationType: 'PHYSICAL',
    subcategories: [
      'Machine Operation',
      'Factory Work',
      'Product Assembly',
      'Quality Control',
      'Packaging',
      'Industrial Maintenance',
      'Production Management',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: [name, 'Workplace Safety', 'Process SOPs'],
      }),
    ),
  },
  {
    id: 'retail-sales',
    name: 'Retail & Sales',
    summary: 'Shop attendants, merchandising, POS cashiers, and field sales agents.',
    defaultWorkMode: 'OFFLINE',
    defaultLocationType: 'PHYSICAL',
    subcategories: [
      'Shop Attendants',
      'Cashiers',
      'Sales Agents',
      'Merchandising',
      'Inventory Management',
      'Customer Service',
      'Product Promotion',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: [name, 'POS Handling', 'Customer Engagement'],
      }),
    ),
  },
  {
    id: 'legal-professional-services',
    name: 'Legal & Professional Services',
    summary: 'Legal consultation, contract drafting, compliance, and advisory work.',
    defaultWorkMode: 'HYBRID',
    defaultLocationType: 'HYBRID',
    subcategories: [
      'Legal Consultation',
      'Contract Writing',
      'Document Preparation',
      'Compliance Services',
      'Research Services',
      'Professional Advisory',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: 'HYBRID',
        locationType: 'HYBRID',
        skillsRequired: [name, 'Kenyan Law & Compliance', 'Legal Drafting'],
        defaultExperienceLevel: 'EXPERT',
        requiredAttachments: 'Reviewed PDF brief or contract redlines',
      }),
    ),
  },
  {
    id: 'government-ngo-community',
    name: 'Government, NGO & Community Work',
    summary: 'Field surveys, data collection, NGO programs, and public awareness.',
    defaultWorkMode: 'OFFLINE',
    defaultLocationType: 'PHYSICAL',
    subcategories: [
      'Research Projects',
      'Field Surveys',
      'Data Collection',
      'Community Mobilization',
      'NGO Programs',
      'Volunteer Opportunities',
      'Public Awareness Campaigns',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: name === 'Research Projects' ? 'HYBRID' : 'OFFLINE',
        locationType: name === 'Research Projects' ? 'HYBRID' : 'PHYSICAL',
        skillsRequired: [name, 'KoboToolbox / ODK', 'Field Reporting'],
      }),
    ),
  },
  {
    id: 'events-entertainment',
    name: 'Events & Entertainment',
    summary: 'Event planning, MCing, sound engineering, decor, and live production.',
    defaultWorkMode: 'OFFLINE',
    defaultLocationType: 'PHYSICAL',
    subcategories: [
      'Event Planning',
      'Event Management',
      'MC Services',
      'Photography',
      'Security Services',
      'Decoration',
      'Sound Engineering',
      'Performing Arts',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: [name, 'Stage Coordination', 'Live Operations'],
      }),
    ),
  },
  {
    id: 'security-services',
    name: 'Security Services',
    summary: 'Guarding, CCTV surveillance installation, risk assessment, and safety.',
    defaultWorkMode: 'OFFLINE',
    defaultLocationType: 'PHYSICAL',
    subcategories: [
      'Security Guards',
      'Private Security',
      'Surveillance Installation',
      'Risk Assessment',
      'Safety Training',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: [name, 'Access Control', 'Incident Reporting'],
      }),
    ),
  },
  {
    id: 'environmental-services',
    name: 'Environmental Services',
    summary: 'Waste management, recycling, conservation, solar & climate projects.',
    defaultWorkMode: 'HYBRID',
    defaultLocationType: 'HYBRID',
    subcategories: [
      'Waste Management',
      'Recycling',
      'Environmental Research',
      'Conservation Projects',
      'Renewable Energy',
      'Climate Projects',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: name === 'Environmental Research' ? 'HYBRID' : 'OFFLINE',
        locationType: name === 'Environmental Research' ? 'HYBRID' : 'PHYSICAL',
        skillsRequired: [name, 'ESG Compliance', 'Field Auditing'],
      }),
    ),
  },
  {
    id: 'real-estate',
    name: 'Real Estate',
    summary: 'Property management, brokerage, inspections, photography, and interiors.',
    defaultWorkMode: 'HYBRID',
    defaultLocationType: 'HYBRID',
    subcategories: [
      'Property Management',
      'Real Estate Agents',
      'Property Photography',
      'Construction Consulting',
      'House Inspection',
      'Interior Design',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: 'HYBRID',
        locationType: 'HYBRID',
        skillsRequired: [name, 'Valuation & Inspection', 'Client Relations'],
      }),
    ),
  },
  {
    id: 'legal-skilled-trades',
    name: 'Legal & Skilled Trades',
    summary: 'Mechanics, auto repair, welding, fabrication, and electronics servicing.',
    defaultWorkMode: 'OFFLINE',
    defaultLocationType: 'PHYSICAL',
    subcategories: [
      'Mechanics',
      'Automobile Repair',
      'Welding',
      'Metal Fabrication',
      'Machine Repair',
      'Appliance Repair',
      'Electronics Repair',
    ].map((name) =>
      buildNode(name, {
        defaultWorkMode: 'OFFLINE',
        locationType: 'PHYSICAL',
        skillsRequired: [name, 'Diagnostics', 'Workshop Safety'],
        defaultTools: 'Diagnostic scanner, mechanical/electronics hand tools',
      }),
    ),
  },
];

export const CATEGORY_NAMES = JOB_CATEGORIES.map((c) => c.name);

export function getCategorySpec(categoryName: string): CategoryTaxonomy | undefined {
  const norm = categoryName.trim().toLowerCase();
  return JOB_CATEGORIES.find((c) => c.name.toLowerCase() === norm);
}

export function getSubcategoriesForCategory(categoryName: string): SubcategoryNode[] {
  const spec = getCategorySpec(categoryName);
  return spec ? spec.subcategories : [];
}

export function getJobTypeBlueprint(
  categoryName: string,
  subcategoryName: string,
): SubcategoryNode | undefined {
  const subs = getSubcategoriesForCategory(categoryName);
  const normSub = subcategoryName.trim().toLowerCase();
  return subs.find((s) => s.name.toLowerCase() === normSub) || subs[0];
}

// Backwards-compatible matcher supporting both new 20-category jobs and legacy flat-category jobs
export function matchesCategoryFilter(
  job: Job,
  selectedCategory: string,
  selectedSubcategory: string,
): boolean {
  if (selectedCategory && selectedCategory !== 'ALL') {
    const spec = getCategorySpec(selectedCategory);
    const jobCatLower = (job.category || '').toLowerCase();
    const jobSubLower = (job.subcategory || '').toLowerCase();
    const selLower = selectedCategory.toLowerCase();

    const directCatMatch = jobCatLower === selLower;
    const legacyModeMatch =
      (selLower === 'online jobs' && job.workMode === 'ONLINE' && !getCategorySpec(job.category)) ||
      (selLower === 'offline jobs' && job.workMode === 'OFFLINE' && !getCategorySpec(job.category)) ||
      (selLower === 'social media jobs' && job.workMode === 'SOCIAL_MEDIA' && !getCategorySpec(job.category));

    const subcategoryBelongsHere = spec
      ? spec.subcategories.some(
          (s) => s.name.toLowerCase() === jobCatLower || s.name.toLowerCase() === jobSubLower,
        )
      : false;

    if (!directCatMatch && !legacyModeMatch && !subcategoryBelongsHere) {
      return false;
    }
  }

  if (selectedSubcategory && selectedSubcategory !== 'ALL') {
    const subLower = selectedSubcategory.toLowerCase();
    const matchSub =
      (job.subcategory || '').toLowerCase() === subLower ||
      (job.category || '').toLowerCase() === subLower;
    if (!matchSub) return false;
  }

  return true;
}

export function matchesLocationTypeFilter(
  job: Job,
  filter: 'ALL' | 'REMOTE' | 'PHYSICAL' | 'HYBRID' | 'SOCIAL_MEDIA',
): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'HYBRID') {
    return job.locationType === 'HYBRID' || job.workMode === 'HYBRID';
  }
  if (filter === 'REMOTE') {
    return job.locationType === 'REMOTE' || job.workMode === 'ONLINE';
  }
  if (filter === 'PHYSICAL') {
    return job.locationType === 'PHYSICAL' || job.workMode === 'OFFLINE';
  }
  if (filter === 'SOCIAL_MEDIA') {
    return job.workMode === 'SOCIAL_MEDIA';
  }
  return true;
}

export interface SmartMatchResult {
  score: number; // 0..100
  reasons: string[];
  matchedSkills: string[];
}

export function computeSmartMatch(
  job: Job,
  user: UserAccount | null,
  completedJobCategories: string[] = [],
): SmartMatchResult {
  if (!user) {
    return { score: 0, reasons: [], matchedSkills: [] };
  }

  const reasons: string[] = [];
  let score = 15; // base relevance

  // 1. Job requirements vs Job seeker skills (up to 40 pts)
  const userSkillTokens = new Set(
    [
      ...(user.skills || []),
      ...(user.bio ? user.bio.split(/[\s,.;/]+/) : []),
      ...(user.experience ? user.experience.split(/[\s,.;/]+/) : []),
    ]
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length >= 2),
  );

  const reqSkills = Array.from(
    new Set([...(job.requiredSkills || []), ...(job.aiToolsRequired || [])].map((s) => s.trim()).filter(Boolean)),
  );
  const matchedSkills: string[] = [];
  for (const req of reqSkills) {
    const reqLower = req.toLowerCase();
    const hit =
      userSkillTokens.has(reqLower) ||
      Array.from(userSkillTokens).some((u) => u.includes(reqLower) || reqLower.includes(u));
    if (hit) matchedSkills.push(req);
  }

  const jobTopicWords = `${job.category} ${job.subcategory} ${job.title} ${(job.aiToolsRequired || []).join(' ')}`
    .toLowerCase()
    .split(/[\s,&/]+/)
    .filter((w) => w.length >= 3);
  const topicMatches = jobTopicWords.filter((w) => userSkillTokens.has(w)).length;

  if (reqSkills.length > 0 && matchedSkills.length > 0) {
    const skillPts = Math.min(40, Math.round((matchedSkills.length / reqSkills.length) * 35) + 10);
    score += skillPts;
    reasons.push(`Matches ${matchedSkills.length}/${reqSkills.length} required skills`);
  } else if (topicMatches > 0) {
    score += Math.min(25, topicMatches * 10);
    reasons.push('Aligns with your profile keywords');
  }

  // 2. Previous completed jobs & category history (up to 20 pts)
  const completedCount = user.jobsCompleted || 0;
  const normCompletedCats = completedJobCategories.map((c) => c.toLowerCase());
  const hasCategoryHistory =
    normCompletedCats.includes((job.category || '').toLowerCase()) ||
    normCompletedCats.includes((job.subcategory || '').toLowerCase());

  if (hasCategoryHistory) {
    score += 20;
    reasons.push('Prior completed work in this category');
  } else if (completedCount > 0) {
    score += Math.min(14, completedCount * 4);
    reasons.push(`${completedCount} completed job${completedCount === 1 ? '' : 's'} on KaziSphere`);
  }

  // 3. Ratings (up to 10 pts)
  const rating = user.rating ?? 5;
  if (rating >= 4.5 && completedCount > 0) {
    score += 10;
    reasons.push(`${rating.toFixed(1)}★ worker rating`);
  } else if (rating >= 4.0) {
    score += 6;
  }

  // 4. Location availability (up to 15 pts)
  const userLoc = (user.location || '').trim().toLowerCase();
  const jobLoc = (job.location || '').trim().toLowerCase();
  const isRemote = job.workMode === 'ONLINE' || job.workMode === 'SOCIAL_MEDIA' || job.locationType === 'REMOTE' || jobLoc.includes('remote');
  const isHybrid = job.workMode === 'HYBRID' || job.locationType === 'HYBRID' || jobLoc.includes('hybrid');

  if (isRemote) {
    score += 15;
    reasons.push('Remote-friendly availability');
  } else if (userLoc && (jobLoc.includes(userLoc) || userLoc.includes(jobLoc))) {
    score += 15;
    reasons.push(`Location match (${job.location})`);
  } else if (isHybrid && (userLoc.includes('remote') || userLoc.includes('kenya'))) {
    score += 10;
    reasons.push('Hybrid location compatible');
  }

  return {
    score: Math.min(99, Math.max(10, score)),
    reasons: reasons.slice(0, 3),
    matchedSkills,
  };
}

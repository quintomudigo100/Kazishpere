export const PLATFORM_NAME = 'KaziSphere';
export const PLATFORM_TAGLINE = 'Work. Earn. Get Paid.';
export const ADMIN_EMAIL = 'mudigoomondi@gmail.com';

// Monetary & Rate Constants (Consolidated Latest Rules — Section 0)
export const MAX_KSH_SUPPLY = 1_000_000_000_000; // KSH 1 Trillion
export const CREDIT_VALUE_KSH = 5; // 1 credit = KSh 5
export const SIGNUP_FREE_CREDITS = 10;
export const MONTHLY_FREE_CREDITS = 10;

export const JOB_POSTING_FEE_RATE = 0.02; // 2% at publish
export const JOB_COMPLETION_FEE_RATE = 0.05; // 5% at worker release (replaces old 1%)
export const WALLET_TRANSFER_FEE_RATE = 0.01; // 1% paid by sender on top
export const CASH_TOTAL_FEE_RATE = 0.02; // 2% total on Cash In / Cash Out
export const CASH_PLATFORM_FEE_RATE = 0.01; // 1% platform revenue
export const CASH_PROVIDER_COMMISSION_RATE = 0.01; // 1% funding provider commission

export const PROVIDER_APPLICATION_FEE = 5_000; // Non-refundable
export const PROVIDER_INITIAL_COLLATERAL = 5_000; // Locked
export const PROVIDER_TOTAL_APPLICATION_COST = PROVIDER_APPLICATION_FEE + PROVIDER_INITIAL_COLLATERAL; // 10,000
export const COLLATERAL_DISCOUNT_RATE = 0.10; // Pay 90%, receive 100%

export const AD_CPM_KSH = 200; // KSh 200 per 1,000 impressions
export const AD_CPM_CREDITS = 40; // 40 credits per 1,000 impressions
export const AD_CREDIT_PER_IMPRESSION = 0.04; // 40 / 1000
export const AD_IMPRESSIONS_PER_CREDIT = 25; // 1000 / 40

// Generated visual assets (exact Phase 1 paths)
export const PLATFORM_IMAGES = {
  heroWorkspace: '/src/assets/images/hero_kenya_workspace_1797753924800.jpg',
  aiAutomation: '/src/assets/images/job_ai_automation_1797923894376.jpg',
  webDesign: '/src/assets/images/job_web_design_1797753923708.jpg',
  audioStudio: '/src/assets/images/job_audio_production_1797753922473.jpg',
  logistics: '/src/assets/images/job_logistics_nairobi_1797753924590.jpg',
  socialMedia: '/src/assets/images/job_social_media_1797753924957.jpg',
} as const;

export const ONLINE_CATEGORIES = [
  'Web development',
  'Mobile development',
  'Graphic design',
  'UI/UX',
  'Video editing',
  'Animation',
  'Logo design',
  'Content writing',
  'Copywriting',
  'Translation',
  'Transcription',
  'Data entry',
  'Virtual assistance',
  'Customer support',
  'SEO',
  'Digital marketing',
  'Social media management',
  'Online tutoring',
  'Research',
  'Software testing',
  'AI data annotation',
  'Voice-over',
  'Music production',
  'Photography',
  'Community management',
];

export const SOCIAL_MEDIA_CATEGORIES = [
  'Social media management',
  'Content creation',
  'Page management',
  'Community management',
  'Moderation',
  'Campaign assistance',
  'Social media graphics',
  'Social media video creation',
  'Social media research',
  'Brand promotion',
];

export const OFFLINE_CATEGORIES = [
  'Delivery',
  'Cleaning',
  'Moving',
  'Shopping errands',
  'Event assistance',
  'Photography',
  'Data collection',
  'Agricultural tasks',
  'Local marketing',
  'Product distribution',
  'Car washing',
  'House services',
  'Construction assistance',
  'Repair assistance',
  'Business errands',
  'Local surveys',
];

export const KENYAN_LOCATIONS = [
  'Remote (Kenya)',
  'Hybrid (Kenya)',
  'Nairobi',
  'Mombasa',
  'Kisumu',
  'Nakuru',
  'Eldoret',
  'Thika',
  'Nyeri',
  'Kiambu',
  'Machakos',
  'Naivasha',
  'Kakamega',
  'Kisii',
  'Malindi',
  'Kitale',
];

export const SUPPORTED_AUDIO_EXTENSIONS = [
  '.mp3', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.flac', '.webm', '.aiff',
];

export function formatKsh(amount: number, showDecimals = false): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `KSH ${safe.toLocaleString('en-KE', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 2,
  })}`;
}

export function formatDateShort(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getCategoryImage(category: string, workMode: string, subcategory = ''): string {
  const lower = `${category} ${subcategory}`.toLowerCase();
  if (
    lower.includes('ai & automation') ||
    lower.includes('ai agent') ||
    lower.includes('ai chatbot') ||
    lower.includes('ai automation') ||
    lower.includes('ai software') ||
    lower.includes('ai data') ||
    lower.includes('ai consulting')
  ) {
    return PLATFORM_IMAGES.aiAutomation;
  }
  if (
    lower.includes('voice') ||
    lower.includes('music') ||
    lower.includes('transcription') ||
    lower.includes('audio') ||
    lower.includes('sound engineering')
  ) {
    return PLATFORM_IMAGES.audioStudio;
  }
  if (
    workMode === 'OFFLINE' ||
    lower.includes('delivery') ||
    lower.includes('errand') ||
    lower.includes('moving') ||
    lower.includes('construction') ||
    lower.includes('agriculture') ||
    lower.includes('transport') ||
    lower.includes('logistics') ||
    lower.includes('manufacturing') ||
    lower.includes('security') ||
    lower.includes('skilled trades') ||
    lower.includes('mechanics') ||
    lower.includes('hospitality') ||
    lower.includes('domestic') ||
    lower.includes('environmental')
  ) {
    return PLATFORM_IMAGES.logistics;
  }
  if (
    workMode === 'SOCIAL_MEDIA' ||
    lower.includes('social') ||
    lower.includes('video') ||
    lower.includes('photo') ||
    lower.includes('content') ||
    lower.includes('creative') ||
    lower.includes('marketing') ||
    lower.includes('events') ||
    lower.includes('retail')
  ) {
    return PLATFORM_IMAGES.socialMedia;
  }
  return PLATFORM_IMAGES.webDesign;
}

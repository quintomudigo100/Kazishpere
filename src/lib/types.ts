export type UserRole = 'JOB_SEEKER' | 'JOB_CREATOR' | 'FUNDING_PROVIDER' | 'ADMIN';
export type ProviderStatus = 'NONE' | 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
export type WorkMode = 'ONLINE' | 'OFFLINE' | 'SOCIAL_MEDIA' | 'HYBRID';
export type LocationType = 'REMOTE' | 'PHYSICAL' | 'HYBRID';
export type ExperienceLevel = 'ANY' | 'ENTRY' | 'INTERMEDIATE' | 'EXPERT';
export type JobUrgency = 'STANDARD' | 'URGENT' | 'IMMEDIATE';
export type JobStatus = 'DRAFT' | 'PUBLISHED' | 'PAUSED' | 'CLOSED' | 'CANCELLED';
export type AllocationStatus =
  | 'AVAILABLE'
  | 'RESERVED'
  | 'ASSIGNED'
  | 'ACTIVE'
  | 'SUBMITTED'
  | 'AWAITING_APPROVAL'
  | 'APPROVED'
  | 'DISPUTED'
  | 'RELEASED'
  | 'REFUNDED'
  | 'CANCELLED';

export type FeeType =
  | 'JOB_POSTING_FEE'
  | 'JOB_COMPLETION_FEE'
  | 'WALLET_TRANSFER_FEE'
  | 'FUNDING_PLATFORM_FEE'
  | 'PROVIDER_APPLICATION_FEE'
  | 'CREDIT_SALES'
  | 'AD_REVENUE'
  | 'AI_CERTIFICATION_FEE'
  | 'AI_PRO_PROMOTION_FEE'
  | 'AI_SUBSCRIPTION_FEE'
  | 'AI_TRAINING_FEE'
  | 'PREMIUM_AI_LISTING_FEE';

export type AiProjectType =
  | 'ONE_TIME'
  | 'FREELANCE_CONTRACT'
  | 'MONTHLY_SERVICE'
  | 'LONG_TERM'
  | 'INTERNSHIP'
  | 'AI_CONSULTING';

export type AiDifficultyLevel = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | 'EXPERT';

export type AiBadgeLevel =
  | 'NONE'
  | 'BEGINNER_VERIFIED'
  | 'PROFESSIONAL_VERIFIED'
  | 'EXPERT_VERIFIED'
  | 'AGENT_BUILDER_VERIFIED';

export type CreditTxType =
  | 'NEW_ACCOUNT_CREDIT'
  | 'FREE_MONTHLY_CREDIT'
  | 'CREDIT_PURCHASE'
  | 'JOB_APPLICATION_DEDUCTION'
  | 'JOB_APPLICATION_REFUND'
  | 'JOB_POSTING_DEDUCTION'
  | 'AD_CAMPAIGN_FUNDING'
  | 'AD_IMPRESSION_DEDUCTION'
  | 'AD_CREDIT_REFUND'
  | 'CAMPAIGN_EXTENSION'
  | 'PLATFORM_RETURN';

export interface UnifiedAttachment {
  id: string;
  name: string;
  kind: 'AUDIO' | 'IMAGE' | 'PDF' | 'VIDEO' | 'DOCUMENT';
  mimeType: string;
  sizeBytes: number;
  format: string;
  durationSec?: number;
  bitrateKbps?: number;
  sampleRateHz?: number;
  uploadedBy: string;
  uploadedAt: string;
  dataUrl?: string; // Legacy inline preview for pre-upgrade small files (< 320 KB)
  waveform?: number[]; // Normalized 0..1 bar amplitudes
  fileId?: string;
  fileUrl?: string;
  thumbnailUrl?: string;
  uploadType?: 'requirement' | 'proof';
  scanStatus?: 'CLEAN';
  jobId?: string;
  width?: number;
  height?: number;
}

export interface MediaFile {
  id: string;
  user_id: string;
  job_id: string;
  application_id?: string;
  deliverable_id?: string;
  creator_id?: string;
  worker_id?: string;
  upload_type: 'requirement' | 'proof';
  access_scope: 'PUBLIC_JOB' | 'PRIVATE_SUBMISSION';
  file_name: string;
  file_url: string;
  thumbnail_url?: string;
  file_format: string;
  mime_type: string;
  kind: 'IMAGE' | 'PDF' | 'VIDEO' | 'AUDIO';
  file_size: number;
  duration_sec?: number;
  bitrate_kbps?: number;
  sample_rate_hz?: number;
  width?: number;
  height?: number;
  scan_status: 'CLEAN';
  storage_provider?: 's3' | 'local';
  created_at: string;
}

export interface UserAccount {
  uid: string;
  email: string;
  fullName: string;
  username: string;
  roles: UserRole[];
  providerStatus: ProviderStatus;
  kshBalance: number;
  lockedKsh: number;
  jobEscrowTotal: number;
  fundingEscrowTotal: number;
  totalEarningsGross: number;
  totalFeesPaid: number;
  totalEarningsNet: number;
  totalSpent: number;
  jobsCompleted: number;
  jobsCreated: number;
  jobsApplied: number;
  jobsAccepted: number;
  rating: number;
  bio: string;
  skills: string[];
  experience: string;
  location?: string;
  portfolioUrl: string;
  photoUrl: string;
  aiExperienceLevel?: AiDifficultyLevel;
  aiBadgeLevel?: AiBadgeLevel;
  isFeaturedAiPro?: boolean;
  aiSubscriptionTier?: 'FREE' | 'PRO_BUSINESS';
  createdAt: string;
  updatedAt: string;
}

export interface CreditWallet {
  userId: string;
  availableCredits: number;
  adLockedCredits: number;
  totalReceived: number;
  totalPurchased: number;
  totalUsed: number;
  totalUsedApplications: number;
  totalUsedPosting: number;
  totalUsedAds: number;
  lastMonthlyGrantMonth: string;
  lastRefundAppId?: string;
  updatedAt: string;
}

export interface CreditTransaction {
  id: string;
  userId: string;
  transactionType: CreditTxType;
  amount: number;
  valueKsh: number;
  status: 'COMPLETED' | 'PENDING' | 'FAILED';
  reference: string;
  applicationId?: string;
  jobTitle?: string;
  originalDeduction?: number;
  statusNote?: string;
  createdAt: string;
}

export interface Job {
  id: string;
  creatorId: string;
  creatorName: string;
  title: string;
  category: string;
  subcategory: string;
  jobType?: string;
  workMode: WorkMode;
  locationType?: LocationType;
  description: string;
  instructions: string;
  requiredSkills: string[];
  experienceLevel?: ExperienceLevel;
  requiredTools?: string;
  location: string;
  expectedCompletionTime?: string;
  paymentType?: string;
  urgency?: JobUrgency;
  aiProjectType?: AiProjectType;
  aiDifficultyLevel?: AiDifficultyLevel;
  aiToolsRequired?: string[];
  isPremiumAiListing?: boolean;
  paymentPerWorker: number;
  workersRequired: number;
  acceptedCount: number;
  completedCount: number;
  remainingPositions: number;
  totalEscrow: number;
  remainingEscrow: number;
  postingFee: number;
  deadline: string;
  applicationDeadline: string;
  requirements: string;
  evidenceRequirements: string;
  requiredAttachmentsNote?: string;
  imageUrl: string;
  attachments: UnifiedAttachment[];
  status: JobStatus;
  isPromoted: boolean;
  promotionScore: number;
  promotionExpiry: string;
  createdAt: string;
  updatedAt: string;
}

export interface JobCategoryRecord {
  id: string;
  category: string;
  group?: string;
  subcategories: string[];
  defaultWorkMode: WorkMode;
  defaultLocationType: LocationType;
  updatedAt: string;
}

export interface JobEscrow {
  id: string;
  jobId: string;
  creatorId: string;
  totalAmount: number;
  assignedAmount: number;
  unassignedAmount: number;
  releasedAmount: number;
  disputedAmount: number;
  refundedAmount: number;
  postingFee: number;
  status: 'FUNDED' | 'PARTIAL' | 'RELEASED' | 'REFUNDED' | 'CANCELLED';
  createdAt: string;
  updatedAt: string;
}

export interface JobEscrowAllocation {
  id: string;
  escrowId: string;
  jobId: string;
  jobTitle: string;
  creatorId: string;
  workerId: string;
  workerName: string;
  slotIndex: number;
  grossAmount: number;
  platformFee: number;
  netAmount: number;
  status: AllocationStatus;
  assignedAt: string;
  submittedAt: string;
  approvedAt: string;
  releasedAt: string;
  updatedAt: string;
}

export interface JobApplication {
  id: string;
  jobId: string;
  jobTitle: string;
  creatorId: string;
  applicantId: string;
  applicantName: string;
  coverNote: string;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  allocationId: string;
  tokensUsed?: number;
  tokenRefunded?: boolean;
  refundAmount?: number;
  refundedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface JobDeliverable {
  id: string;
  jobId: string;
  allocationId: string;
  creatorId: string;
  workerId: string;
  workerName: string;
  description: string;
  links: string;
  attachments: UnifiedAttachment[];
  status: 'SUBMITTED' | 'AWAITING_APPROVAL' | 'APPROVED' | 'DISPUTED';
  createdAt: string;
  updatedAt: string;
}

export interface WalletTransaction {
  id: string;
  ownerId: string;
  counterpartyId: string;
  counterpartyName: string;
  type: string;
  amount: number;
  fee: number;
  feeType: string;
  netAmount: number;
  direction: 'CREDIT' | 'DEBIT';
  reference: string;
  description: string;
  status: 'COMPLETED' | 'PENDING' | 'LOCKED' | 'RELEASED' | 'REFUNDED' | 'REJECTED';
  createdAt: string;
}

export interface FundingProvider {
  id: string;
  userId: string;
  businessName: string;
  cashInRate: number;
  cashOutRate: number;
  dailyLimit: number;
  capacity: number;
  availability: 'AVAILABLE' | 'BUSY' | 'OFFLINE';
  rating: number;
  successRate: number;
  completedCount: number;
  collateralLocked: number;
  collateralAvailable: number;
  collateralReserved?: number;
  floatKsh: number;
  floatLinkBalance: number;
  commissionTotal: number;
  commissionAvailable: number;
  commissionWithdrawn: number;
  floatLinkEmail: string;
  floatLinkAccountName: string;
  mpesaPhone: string;
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankBranch: string;
  status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | 'INACTIVE';
  createdAt: string;
  updatedAt: string;
}

export interface ProviderApplication {
  id: string;
  userId: string;
  applicantName: string;
  applicantEmail: string;
  businessName: string;
  proposedCashInRate: number;
  proposedCashOutRate: number;
  dailyLimit: number;
  floatLinkEmail: string;
  floatLinkAccountName: string;
  mpesaPhone: string;
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankBranch: string;
  applicationFee: number;
  collateralAmount: number;
  status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
  adminNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface CashTransaction {
  id: string;
  type: 'CASH_IN' | 'CASH_OUT';
  userId: string;
  userName: string;
  providerId: string;
  providerOwnerId: string;
  providerName: string;
  amount: number;
  totalFee: number;
  platformFee: number;
  providerCommission: number;
  netAmount: number;
  reservedAmount?: number;
  floatLinkEmail: string;
  proofName: string;
  referenceCode: string;
  status: 'WAITING_PROVIDER' | 'COMPLETED' | 'REJECTED' | 'CANCELLED' | 'DISPUTED' | 'EXPIRED';
  reason: string;
  approvedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdCampaign {
  id: string;
  jobId: string;
  jobTitle: string;
  employerId: string;
  employerName: string;
  targetAudience: string;
  budgetCredits: number;
  spentCredits: number;
  remainingCredits: number;
  impressionsTarget: number;
  impressionsReceived: number;
  clicks: number;
  applications: number;
  durationDays: number;
  startDate: string;
  expiryDate: string;
  refundedCredits: number;
  status: 'ACTIVE' | 'EXPIRED' | 'REFUNDED' | 'PAUSED';
  createdAt: string;
  updatedAt: string;
}

export interface Dispute {
  id: string;
  scope: 'JOB' | 'CASH';
  targetId: string;
  jobId: string;
  openedBy: string;
  openedByName: string;
  creatorId: string;
  workerId: string;
  providerOwnerId: string;
  amount: number;
  reason: string;
  resolutionNote: string;
  resolutionType: 'NONE' | 'RELEASE_TO_WORKER' | 'REFUND_CREATOR' | 'PARTIAL_SETTLE' | 'RELEASE_CASH' | 'REFUND_CASH';
  status: 'OPEN' | 'UNDER_REVIEW' | 'RESOLVED';
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  participants: string[];
  senderId: string;
  senderName: string;
  body: string;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  body: string;
  category: string;
  read: boolean;
  createdAt: string;
}

export interface ExplorerRecord {
  id: string;
  txId: string;
  type: string;
  reference: string;
  senderLabel: string;
  recipientLabel: string;
  amount: number;
  fee: number;
  feeType: string;
  currency: 'KSH' | 'CREDITS';
  status: string;
  createdBy: string;
  createdAt: string;
}

export interface RevenueTransaction {
  id: string;
  feeType: FeeType;
  amountKsh: number;
  creditsCount: number;
  reference: string;
  sourceUserId: string;
  withdrawn: boolean;
  createdAt: string;
}

export interface SupplyRecord {
  id: string;
  action: 'SUPPLY_RELEASE' | 'KSH_BURN' | 'REVENUE_WITHDRAWAL';
  amount: number;
  previousSupply: number;
  newSupply: number;
  reason: string;
  adminId: string;
  createdAt: string;
}

export interface PlatformPublicState {
  maxSupply: number;
  currentSupply: number;
  circulatingSupply: number;
  lockedSupply: number;
  escrowSupply: number;
  treasurySupply: number;
  reserveSupply: number;
  burnedSupply: number;
  totalCreditsIssued: number;
  totalCreditsPurchased: number;
  totalCreditsUsedApplications: number;
  totalCreditsUsedPosting: number;
  totalCreditsUsedAds: number;
  totalCreditsReturned: number;
  updatedAt: string;
}

export interface AiCategoryRecord {
  id: string;
  name: string;
  description: string;
  icon: string;
  status: 'ACTIVE' | 'ARCHIVED';
  jobsList: string[];
  defaultTools: string[];
  defaultSkills: string[];
  created_at: string;
}

export interface AiSkillRecord {
  id: string;
  category_id: string;
  skill_name: string;
  tool_name: string;
}

export interface WorkerAiSkillRecord {
  id: string;
  worker_id: string;
  skill_id: string;
  skill_name: string;
  experience_level: AiDifficultyLevel;
  verification_status: 'SELF_REPORTED' | 'VERIFIED';
  updated_at: string;
}

export interface AiPortfolioItem {
  id: string;
  worker_id: string;
  worker_name: string;
  title: string;
  description: string;
  category: string;
  completion_date: string;
  file_url: string;
  file_type: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'PDF' | 'DOCUMENT' | 'CODE_REPO' | 'AI_DEMO';
  tools_used: string[];
  external_url?: string;
  attachment?: UnifiedAttachment;
  created_at: string;
}

export interface AiVerificationRecord {
  id: string;
  worker_id: string;
  worker_name: string;
  test_score: number;
  badge_level: AiBadgeLevel;
  verification_date: string;
}

export interface AiWorkerProfile {
  worker_id: string;
  display_name: string;
  username: string;
  headline: string;
  bio: string;
  ai_skills: string[];
  ai_tools: string[];
  ai_experience_level: AiDifficultyLevel;
  badge_level: AiBadgeLevel;
  location: string;
  availability: 'AVAILABLE' | 'BUSY' | 'UNAVAILABLE';
  hourly_rate_ksh: number;
  rating: number;
  jobs_completed: number;
  previous_ai_projects: number;
  portfolio_count: number;
  is_featured: boolean;
  featured_until?: string;
  updated_at: string;
}

export interface AiTrainingCourse {
  id: string;
  instructor_id: string;
  instructor_name: string;
  title: string;
  description: string;
  category: string;
  tools_covered: string[];
  price_ksh: number;
  format: 'LIVE_WORKSHOP' | 'COHORT' | 'SELF_PACED';
  enrolled_count: number;
  created_at: string;
}

export type AppRoute =
  | 'home'
  | 'dashboard'
  | 'jobs'
  | 'ai-marketplace'
  | 'promoted'
  | 'create-job'
  | 'my-applications'
  | 'my-jobs'
  | 'escrow'
  | 'cash'
  | 'provider-dashboard'
  | 'wallet'
  | 'credits'
  | 'ads'
  | 'messages'
  | 'notifications'
  | 'profile'
  | 'explorer'
  | 'revenue'
  | 'admin';

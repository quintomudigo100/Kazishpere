import Decimal from 'decimal.js';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AI_CATEGORY_NAME,
  AI_REVENUE_PRICING,
  AI_SUBCATEGORIES,
  AI_TOOLS_CATALOG,
  AI_VERIFICATION_BADGES,
  AI_WORKER_SKILLS,
} from './aiCatalog.ts';
import {
  AD_IMPRESSIONS_PER_CREDIT,
  ADMIN_EMAIL,
  CASH_PLATFORM_FEE_RATE,
  CASH_PROVIDER_COMMISSION_RATE,
  COLLATERAL_DISCOUNT_RATE,
  CREDIT_VALUE_KSH,
  JOB_COMPLETION_FEE_RATE,
  JOB_POSTING_FEE_RATE,
  MAX_KSH_SUPPLY,
  MONTHLY_FREE_CREDITS,
  PROVIDER_APPLICATION_FEE,
  PROVIDER_INITIAL_COLLATERAL,
  PROVIDER_TOTAL_APPLICATION_COST,
  SIGNUP_FREE_CREDITS,
  WALLET_TRANSFER_FEE_RATE,
} from './constants.ts';
import { JOB_CATEGORIES } from './categories.ts';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import type {
  AdCampaign,
  AiBadgeLevel,
  AiCategoryRecord,
  AiDifficultyLevel,
  AiPortfolioItem,
  AiProjectType,
  AiSkillRecord,
  AiTrainingCourse,
  AiVerificationRecord,
  AiWorkerProfile,
  CashTransaction,
  CreditWallet,
  Dispute,
  ExperienceLevel,
  FeeType,
  FundingProvider,
  Job,
  JobApplication,
  JobCategoryRecord,
  JobDeliverable,
  JobEscrowAllocation,
  JobUrgency,
  LocationType,
  PlatformPublicState,
  ProviderApplication,
  RevenueTransaction,
  UnifiedAttachment,
  UserAccount,
  WorkerAiSkillRecord,
  WorkMode,
} from './types.ts';

function nowIso(): string {
  return new Date().toISOString();
}

function monthKey(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function roundKsh(value: number | string | Decimal): number {
  return new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

export function makeId(prefix: string): string {
  const rnd = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rnd}`;
}

function normalizeEmailKey(email: string): string {
  return email.trim().toLowerCase();
}

function buildUsername(email: string, uid: string): string {
  const local = email.split('@')[0] || 'user';
  const cleaned = local.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 18) || 'user';
  return `${cleaned}_${uid.slice(0, 5).toLowerCase()}`;
}

export function calculateJobEconomics(paymentPerWorker: number, workersRequired: number) {
  const pay = new Decimal(Math.max(0, paymentPerWorker || 0));
  const count = new Decimal(Math.max(0, Math.floor(workersRequired || 0)));
  const totalEscrow = roundKsh(pay.mul(count));
  const postingFee = roundKsh(new Decimal(totalEscrow).mul(JOB_POSTING_FEE_RATE));
  const totalWalletDebit = roundKsh(new Decimal(totalEscrow).plus(postingFee));
  const workerCompletionFee = roundKsh(pay.mul(JOB_COMPLETION_FEE_RATE));
  const workerNetPayment = roundKsh(pay.minus(workerCompletionFee));
  return {
    totalEscrow,
    postingFee,
    totalWalletDebit,
    postingCredits: count.gt(0) ? 1 : 0,
    workerCompletionFee,
    workerNetPayment,
  };
}

export function calculateCashEconomics(amount: number) {
  const gross = new Decimal(Math.max(0, amount || 0));
  const platformFee = roundKsh(gross.mul(CASH_PLATFORM_FEE_RATE));
  const providerCommission = roundKsh(gross.mul(CASH_PROVIDER_COMMISSION_RATE));
  const totalFee = roundKsh(new Decimal(platformFee).plus(providerCommission));
  const netAmount = roundKsh(gross.minus(totalFee));
  return { platformFee, providerCommission, totalFee, netAmount };
}

export function calculateTransferEconomics(amount: number) {
  const principal = new Decimal(Math.max(0, amount || 0));
  const fee = roundKsh(principal.mul(WALLET_TRANSFER_FEE_RATE));
  const totalDebit = roundKsh(principal.plus(fee));
  return { principal: roundKsh(principal), fee, totalDebit };
}

// Ensure global platform state doc exists (admin only creates; reads fall back gracefully)
export async function ensurePlatformStateIfAdmin(isAdmin: boolean): Promise<void> {
  if (!isAdmin) return;
  const ref = doc(db, 'platform_state', 'global');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const initial: PlatformPublicState = {
        maxSupply: MAX_KSH_SUPPLY,
        currentSupply: 25_000_000,
        circulatingSupply: 0,
        lockedSupply: 0,
        escrowSupply: 0,
        treasurySupply: 25_000_000,
        reserveSupply: MAX_KSH_SUPPLY - 25_000_000,
        burnedSupply: 0,
        totalCreditsIssued: 0,
        totalCreditsPurchased: 0,
        totalCreditsUsedApplications: 0,
        totalCreditsUsedPosting: 0,
        totalCreditsUsedAds: 0,
        totalCreditsReturned: 0,
        updatedAt: nowIso(),
      };
      await setDoc(ref, initial);
    }
  } catch (err) {
    console.warn('Could not initialize platform_state:', err);
  }
}

export async function ensureUserAccount(params: {
  uid: string;
  email: string;
  displayName: string | null;
  photoURL: string | null;
}): Promise<{ user: UserAccount; creditWallet: CreditWallet }> {
  const userRef = doc(db, 'users', params.uid);
  const creditRef = doc(db, 'credit_wallets', params.uid);
  const emailKey = normalizeEmailKey(params.email);
  const ts = nowIso();
  const currentMonth = monthKey();

  try {
    return await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      const creditSnap = await tx.get(creditRef);

      let userData: UserAccount;
      let creditData: CreditWallet;

      const hasValidEmailKey = /^[a-z0-9_.+-]+@[a-z0-9.-]+$/.test(emailKey) && emailKey.length <= 200;

      if (!userSnap.exists()) {
        const safeEmail = (params.email || '').trim().slice(0, 160);
        const username = buildUsername(safeEmail, params.uid);
        const fullName = (params.displayName || safeEmail.split('@')[0] || 'KaziSphere User').slice(0, 120);
        userData = {
          uid: params.uid,
          email: safeEmail,
          fullName,
          username,
          roles: ['JOB_SEEKER', 'JOB_CREATOR'],
          providerStatus: 'NONE',
          kshBalance: 0,
          lockedKsh: 0,
          jobEscrowTotal: 0,
          fundingEscrowTotal: 0,
          totalEarningsGross: 0,
          totalFeesPaid: 0,
          totalEarningsNet: 0,
          totalSpent: 0,
          jobsCompleted: 0,
          jobsCreated: 0,
          jobsApplied: 0,
          jobsAccepted: 0,
          rating: 5,
          bio: '',
          skills: [],
          experience: '',
          portfolioUrl: '',
          photoUrl: (params.photoURL || '').slice(0, 500),
          createdAt: ts,
          updatedAt: ts,
        };
        tx.set(userRef, userData);
        if (hasValidEmailKey) {
          tx.set(doc(db, 'email_directory', emailKey), {
            uid: params.uid,
            username,
            fullName,
          });
        }
        tx.set(doc(db, 'usernames', username), {
          uid: params.uid,
          username,
          fullName,
        });
      } else {
        userData = userSnap.data() as UserAccount;
        // Keep lookup directory synced
        if (hasValidEmailKey) {
          tx.set(
            doc(db, 'email_directory', emailKey),
            { uid: userData.uid, username: userData.username, fullName: userData.fullName },
            { merge: true },
          );
        }
      }

      if (!creditSnap.exists()) {
        creditData = {
          userId: params.uid,
          availableCredits: SIGNUP_FREE_CREDITS,
          adLockedCredits: 0,
          totalReceived: SIGNUP_FREE_CREDITS,
          totalPurchased: 0,
          totalUsed: 0,
          totalUsedApplications: 0,
          totalUsedPosting: 0,
          totalUsedAds: 0,
          lastMonthlyGrantMonth: currentMonth,
          updatedAt: ts,
        };
        tx.set(creditRef, creditData);
        tx.set(doc(db, 'credit_transactions', makeId('cr')), {
          userId: params.uid,
          transactionType: 'NEW_ACCOUNT_CREDIT',
          amount: SIGNUP_FREE_CREDITS,
          valueKsh: SIGNUP_FREE_CREDITS * CREDIT_VALUE_KSH,
          status: 'COMPLETED',
          reference: `WELCOME_${params.uid.slice(0, 6).toUpperCase()}`,
          createdAt: ts,
        });
        tx.set(doc(db, 'notifications', makeId('ntf')), {
          userId: params.uid,
          title: 'Welcome to KaziSphere',
          body: `Your KSH wallet and credit wallet are ready. You received ${SIGNUP_FREE_CREDITS} free credits (KSh ${SIGNUP_FREE_CREDITS * CREDIT_VALUE_KSH}).`,
          category: 'CREDITS',
          read: false,
          createdAt: ts,
        });
      } else {
        creditData = creditSnap.data() as CreditWallet;
        // Monthly free credit grant (deduplicated by lastMonthlyGrantMonth)
        if (creditData.lastMonthlyGrantMonth !== currentMonth) {
          const nextCredits = roundKsh(new Decimal(creditData.availableCredits).plus(MONTHLY_FREE_CREDITS));
          const nextReceived = roundKsh(new Decimal(creditData.totalReceived).plus(MONTHLY_FREE_CREDITS));
          creditData = {
            ...creditData,
            availableCredits: nextCredits,
            totalReceived: nextReceived,
            lastMonthlyGrantMonth: currentMonth,
            updatedAt: ts,
          };
          tx.update(creditRef, {
            availableCredits: nextCredits,
            totalReceived: nextReceived,
            lastMonthlyGrantMonth: currentMonth,
            updatedAt: ts,
          });
          tx.set(doc(db, 'credit_transactions', makeId('cr')), {
            userId: params.uid,
            transactionType: 'FREE_MONTHLY_CREDIT',
            amount: MONTHLY_FREE_CREDITS,
            valueKsh: MONTHLY_FREE_CREDITS * CREDIT_VALUE_KSH,
            status: 'COMPLETED',
            reference: `MONTHLY_${currentMonth}`,
            createdAt: ts,
          });
        }
      }

      return { user: userData, creditWallet: creditData };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${params.uid}`);
  }
}

export async function updateUserProfile(
  uid: string,
  patch: {
    fullName: string;
    bio: string;
    skills: string[];
    experience: string;
    location?: string;
    portfolioUrl: string;
  },
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      fullName: patch.fullName.trim().slice(0, 120),
      bio: patch.bio.trim().slice(0, 1000),
      skills: patch.skills.slice(0, 20),
      experience: patch.experience.trim().slice(0, 1000),
      location: (patch.location || '').trim().slice(0, 100),
      portfolioUrl: patch.portfolioUrl.trim().slice(0, 300),
      updatedAt: nowIso(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function purchaseCreditsAtomic(uid: string, creditsCount: number): Promise<void> {
  const qty = Math.floor(creditsCount);
  if (!Number.isFinite(qty) || qty <= 0) {
    throw new Error('Enter a valid number of credits to purchase.');
  }
  const costKsh = roundKsh(new Decimal(qty).mul(CREDIT_VALUE_KSH));
  const ts = nowIso();
  const refCode = makeId('crp').toUpperCase();

  try {
    await runTransaction(db, async (tx) => {
      const userRef = doc(db, 'users', uid);
      const creditRef = doc(db, 'credit_wallets', uid);
      const [userSnap, creditSnap] = await Promise.all([tx.get(userRef), tx.get(creditRef)]);
      if (!userSnap.exists() || !creditSnap.exists()) throw new Error('Account not initialized.');

      const user = userSnap.data() as UserAccount;
      const cw = creditSnap.data() as CreditWallet;
      if (new Decimal(user.kshBalance).lt(costKsh)) {
        throw new Error(
          `Insufficient KSH balance. Buying ${qty} credits requires KSH ${costKsh.toLocaleString()}.`,
        );
      }

      const nextKsh = roundKsh(new Decimal(user.kshBalance).minus(costKsh));
      const nextSpent = roundKsh(new Decimal(user.totalSpent || 0).plus(costKsh));
      const nextCredits = roundKsh(new Decimal(cw.availableCredits).plus(qty));
      const nextPurchased = roundKsh(new Decimal(cw.totalPurchased).plus(qty));

      tx.update(userRef, { kshBalance: nextKsh, totalSpent: nextSpent, updatedAt: ts });
      tx.update(creditRef, {
        availableCredits: nextCredits,
        totalPurchased: nextPurchased,
        updatedAt: ts,
      });

      tx.set(doc(db, 'credit_transactions', makeId('cr')), {
        userId: uid,
        transactionType: 'CREDIT_PURCHASE',
        amount: qty,
        valueKsh: costKsh,
        status: 'COMPLETED',
        reference: refCode,
        createdAt: ts,
      });

      tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
        ownerId: uid,
        counterpartyId: 'PLATFORM',
        counterpartyName: 'KaziSphere Credit Pool',
        type: 'CREDIT_PURCHASE',
        amount: costKsh,
        fee: 0,
        feeType: 'CREDIT_SALES',
        netAmount: costKsh,
        direction: 'DEBIT',
        reference: refCode,
        description: `Purchased ${qty} credits (KSh ${CREDIT_VALUE_KSH} each)`,
        status: 'COMPLETED',
        createdAt: ts,
      });

      tx.set(doc(db, 'revenue_transactions', makeId('rev')), {
        feeType: 'CREDIT_SALES',
        amountKsh: costKsh,
        creditsCount: qty,
        reference: refCode,
        sourceUserId: uid,
        withdrawn: false,
        createdAt: ts,
      });

      tx.set(doc(db, 'explorer_records', makeId('exp')), {
        txId: refCode,
        type: 'CREDIT_PURCHASE',
        reference: refCode,
        senderLabel: user.username,
        recipientLabel: 'Platform Revenue (CREDIT_SALES)',
        amount: costKsh,
        fee: 0,
        feeType: 'CREDIT_SALES',
        currency: 'KSH',
        status: 'COMPLETED',
        createdBy: uid,
        createdAt: ts,
      });

      tx.set(doc(db, 'notifications', makeId('ntf')), {
        userId: uid,
        title: 'Credits Purchased',
        body: `Added ${qty} credits (KSh ${costKsh.toLocaleString()}) to your shared credit wallet.`,
        category: 'CREDITS',
        read: false,
        createdAt: ts,
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Insufficient')) throw err;
    handleFirestoreError(err, OperationType.WRITE, 'credit_wallets');
  }
}

export interface PublishJobInput {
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
  deadline: string;
  applicationDeadline: string;
  requirements: string;
  evidenceRequirements: string;
  requiredAttachmentsNote?: string;
  imageUrl: string;
  attachments: UnifiedAttachment[];
  asDraft?: boolean;
}

function sanitizeAttachments(attachments?: UnifiedAttachment[]): UnifiedAttachment[] {
  if (!Array.isArray(attachments)) return [];
  return attachments.slice(0, 10).map((att) => {
    const clean: UnifiedAttachment = {
      id: att.id || makeId('att'),
      name: String(att.name || 'attachment').slice(0, 200),
      kind: att.kind || 'DOCUMENT',
      mimeType: String(att.mimeType || 'application/octet-stream').slice(0, 120),
      sizeBytes: Number.isFinite(att.sizeBytes) ? att.sizeBytes : 0,
      format: String(att.format || 'file').slice(0, 32),
      uploadedBy: String(att.uploadedBy || '').slice(0, 120),
      uploadedAt: String(att.uploadedAt || nowIso()),
    };
    if (att.fileId) clean.fileId = String(att.fileId).slice(0, 128);
    if (att.fileUrl) clean.fileUrl = String(att.fileUrl).slice(0, 2000);
    if (att.thumbnailUrl) clean.thumbnailUrl = String(att.thumbnailUrl).slice(0, 2000);
    if (att.uploadType === 'requirement' || att.uploadType === 'proof') {
      clean.uploadType = att.uploadType;
    }
    if (att.scanStatus === 'CLEAN') clean.scanStatus = 'CLEAN';
    if (att.jobId) clean.jobId = String(att.jobId).slice(0, 128);
    if (att.width !== undefined && Number.isFinite(att.width)) clean.width = att.width;
    if (att.height !== undefined && Number.isFinite(att.height)) clean.height = att.height;
    if (att.durationSec !== undefined && Number.isFinite(att.durationSec)) {
      clean.durationSec = att.durationSec;
    }
    if (att.bitrateKbps !== undefined && Number.isFinite(att.bitrateKbps)) {
      clean.bitrateKbps = att.bitrateKbps;
    }
    if (att.sampleRateHz !== undefined && Number.isFinite(att.sampleRateHz)) {
      clean.sampleRateHz = att.sampleRateHz;
    }
    if (Array.isArray(att.waveform) && att.waveform.length > 0) {
      clean.waveform = att.waveform.filter((n) => Number.isFinite(n)).slice(0, 64);
    }
    // Never store large base64 dataUrl when server fileUrl exists
    if (!clean.fileUrl && typeof att.dataUrl === 'string' && att.dataUrl.length > 0 && att.dataUrl.length < 320_000) {
      clean.dataUrl = att.dataUrl;
    }
    return clean;
  });
}

async function notifyMatchingAiWorkers(jobId: string, creatorUid: string, input: PublishJobInput): Promise<void> {
  if (input.asDraft || input.category !== AI_CATEGORY_NAME) return;
  try {
    const snap = await getDocs(query(collection(db, 'ai_worker_profiles'), limit(40)));
    if (snap.empty) return;

    const jobTokens = new Set(
      [
        ...(input.requiredSkills || []),
        ...(input.aiToolsRequired || []),
        input.subcategory,
        input.title,
      ]
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s.length >= 2),
    );

    const matchedWorkers = snap.docs
      .map((d) => d.data() as AiWorkerProfile)
      .filter((w) => w.worker_id !== creatorUid && w.availability !== 'UNAVAILABLE')
      .map((w) => {
        const wTokens = [...(w.ai_skills || []), ...(w.ai_tools || [])].map((t) => t.toLowerCase());
        const overlap = wTokens.filter(
          (wt) => jobTokens.has(wt) || Array.from(jobTokens).some((jt) => jt.includes(wt) || wt.includes(jt)),
        ).length;
        return { w, overlap };
      })
      .sort((a, b) => b.overlap - a.overlap || (b.w.rating || 0) - (a.w.rating || 0))
      .slice(0, 15);

    if (matchedWorkers.length === 0) return;
    const ts = nowIso();
    const batch = writeBatch(db);
    for (const { w, overlap } of matchedWorkers) {
      batch.set(doc(db, 'notifications', makeId('ntf')), {
        userId: w.worker_id,
        title: overlap > 0 ? 'Matching AI Job Posted' : 'New AI & Automation Opportunity',
        body: `"${input.title.trim().slice(0, 90)}" in ${input.subcategory} (${roundKsh(input.paymentPerWorker).toLocaleString()} KSH/worker) matches your AI profile.`,
        category: 'AI_JOB_MATCH',
        read: false,
        createdAt: ts,
      });
    }
    await batch.commit();
  } catch (err) {
    console.warn('Could not dispatch AI worker match notifications:', err);
  }
}

export async function publishJobAtomic(uid: string, input: PublishJobInput): Promise<string> {
  const econ = calculateJobEconomics(input.paymentPerWorker, input.workersRequired);
  if (input.paymentPerWorker <= 0 || input.workersRequired <= 0) {
    throw new Error('Payment per worker and number of workers must be greater than zero.');
  }

  const isAiCategory = input.category === AI_CATEGORY_NAME;
  const isPremiumAi = Boolean(isAiCategory && input.isPremiumAiListing);
  const premiumListingFee = !input.asDraft && isPremiumAi ? AI_REVENUE_PRICING.premiumAiListingFeeKsh : 0;
  const totalWalletDebitWithAi = roundKsh(new Decimal(econ.totalWalletDebit).plus(premiumListingFee));

  const jobId = makeId('job');
  const escrowId = makeId('esc');
  const ts = nowIso();
  const refCode = jobId.toUpperCase();

  try {
    await runTransaction(db, async (tx) => {
      const userRef = doc(db, 'users', uid);
      const creditRef = doc(db, 'credit_wallets', uid);
      const [userSnap, creditSnap] = await Promise.all([tx.get(userRef), tx.get(creditRef)]);
      if (!userSnap.exists() || !creditSnap.exists()) throw new Error('Account not initialized.');

      const user = userSnap.data() as UserAccount;
      const cw = creditSnap.data() as CreditWallet;

      if (!input.asDraft) {
        if (cw.availableCredits < 1) {
          throw new Error('You need 1 credit to post a job. Please purchase credits to continue.');
        }
        if (new Decimal(user.kshBalance).lt(totalWalletDebitWithAi)) {
          throw new Error(
            `Insufficient KSH balance. You need KSH ${totalWalletDebitWithAi.toLocaleString()} to fund this job (KSH ${econ.totalEscrow.toLocaleString()} job budget + KSH ${econ.postingFee.toLocaleString()} posting fee${premiumListingFee > 0 ? ` + KSH ${premiumListingFee.toLocaleString()} Premium AI Listing` : ''}).`,
          );
        }

        const nextBalance = roundKsh(new Decimal(user.kshBalance).minus(totalWalletDebitWithAi));
        const nextEscrow = roundKsh(new Decimal(user.jobEscrowTotal || 0).plus(econ.totalEscrow));
        const nextSpent = roundKsh(new Decimal(user.totalSpent || 0).plus(totalWalletDebitWithAi));

        tx.update(userRef, {
          kshBalance: nextBalance,
          jobEscrowTotal: nextEscrow,
          totalSpent: nextSpent,
          jobsCreated: (user.jobsCreated || 0) + 1,
          updatedAt: ts,
        });

        tx.update(creditRef, {
          availableCredits: roundKsh(new Decimal(cw.availableCredits).minus(1)),
          totalUsed: roundKsh(new Decimal(cw.totalUsed).plus(1)),
          totalUsedPosting: roundKsh(new Decimal(cw.totalUsedPosting || 0).plus(1)),
          updatedAt: ts,
        });

        tx.set(doc(db, 'credit_transactions', makeId('cr')), {
          userId: uid,
          transactionType: 'JOB_POSTING_DEDUCTION',
          amount: -1,
          valueKsh: -CREDIT_VALUE_KSH,
          status: 'COMPLETED',
          reference: refCode,
          createdAt: ts,
        });

        tx.set(doc(db, 'credit_transactions', makeId('cr')), {
          userId: uid,
          transactionType: 'PLATFORM_RETURN',
          amount: 1,
          valueKsh: CREDIT_VALUE_KSH,
          status: 'COMPLETED',
          reference: `${refCode}_POOL`,
          createdAt: ts,
        });

        tx.set(doc(db, 'job_escrows', escrowId), {
          jobId,
          creatorId: uid,
          totalAmount: econ.totalEscrow,
          assignedAmount: 0,
          unassignedAmount: econ.totalEscrow,
          releasedAmount: 0,
          disputedAmount: 0,
          refundedAmount: 0,
          postingFee: econ.postingFee,
          status: 'FUNDED',
          createdAt: ts,
          updatedAt: ts,
        });

        // Create N independent per-worker allocations with 5% completion fee pre-calculated
        for (let i = 1; i <= Math.floor(input.workersRequired); i++) {
          const allocId = makeId(`alc${i}`);
          tx.set(doc(db, 'job_escrow_allocations', allocId), {
            escrowId,
            jobId,
            jobTitle: input.title.trim().slice(0, 140),
            creatorId: uid,
            workerId: '',
            workerName: '',
            slotIndex: i,
            grossAmount: roundKsh(input.paymentPerWorker),
            platformFee: econ.workerCompletionFee,
            netAmount: econ.workerNetPayment,
            status: 'AVAILABLE',
            assignedAt: '',
            submittedAt: '',
            approvedAt: '',
            releasedAt: '',
            updatedAt: ts,
          });
        }

        tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
          ownerId: uid,
          counterpartyId: escrowId,
          counterpartyName: 'Job Escrow',
          type: 'JOB_ESCROW_FUNDED',
          amount: econ.totalEscrow,
          fee: econ.postingFee,
          feeType: 'JOB_POSTING_FEE',
          netAmount: econ.totalWalletDebit,
          direction: 'DEBIT',
          reference: refCode,
          description: `Escrow funded for ${input.title.slice(0, 80)} (${input.workersRequired} workers × KSH ${input.paymentPerWorker}) + 2% posting fee`,
          status: 'LOCKED',
          createdAt: ts,
        });

        tx.set(doc(db, 'revenue_transactions', makeId('rev')), {
          feeType: 'JOB_POSTING_FEE',
          amountKsh: econ.postingFee,
          creditsCount: 1,
          reference: refCode,
          sourceUserId: uid,
          withdrawn: false,
          createdAt: ts,
        });

        if (premiumListingFee > 0) {
          tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
            ownerId: uid,
            counterpartyId: 'KAZISPHERE_AI',
            counterpartyName: 'KaziSphere AI Marketplace',
            type: 'PREMIUM_AI_LISTING',
            amount: premiumListingFee,
            fee: premiumListingFee,
            feeType: 'PREMIUM_AI_LISTING_FEE',
            netAmount: premiumListingFee,
            direction: 'DEBIT',
            reference: `${refCode}_PREM`,
            description: `Premium AI Listing upgrade for "${input.title.slice(0, 70)}"`,
            status: 'COMPLETED',
            createdAt: ts,
          });

          tx.set(doc(db, 'revenue_transactions', makeId('rev')), {
            feeType: 'PREMIUM_AI_LISTING_FEE',
            amountKsh: premiumListingFee,
            creditsCount: 0,
            reference: `${refCode}_PREM`,
            sourceUserId: uid,
            withdrawn: false,
            createdAt: ts,
          });
        }

        tx.set(doc(db, 'explorer_records', makeId('exp')), {
          txId: refCode,
          type: 'JOB_ESCROW_FUNDED',
          reference: refCode,
          senderLabel: user.username,
          recipientLabel: `Job Escrow (${escrowId.slice(0, 10)})`,
          amount: econ.totalEscrow,
          fee: roundKsh(new Decimal(econ.postingFee).plus(premiumListingFee)),
          feeType: 'JOB_POSTING_FEE',
          currency: 'KSH',
          status: 'FUNDED',
          createdBy: uid,
          createdAt: ts,
        });
      }

      const aiFields: Record<string, unknown> = {};
      if (input.aiProjectType) aiFields.aiProjectType = input.aiProjectType;
      if (input.aiDifficultyLevel) aiFields.aiDifficultyLevel = input.aiDifficultyLevel;
      if (Array.isArray(input.aiToolsRequired) && input.aiToolsRequired.length > 0) {
        aiFields.aiToolsRequired = input.aiToolsRequired.map((t) => t.trim()).filter(Boolean).slice(0, 15);
      }
      if (isAiCategory) {
        aiFields.isPremiumAiListing = isPremiumAi;
      }

      tx.set(doc(db, 'jobs', jobId), {
        creatorId: uid,
        creatorName: user.fullName || '',
        title: (input.title || '').trim().slice(0, 140),
        category: (input.category || '').trim().slice(0, 80),
        subcategory: (input.subcategory || input.category || '').trim().slice(0, 80),
        jobType: (input.jobType || input.subcategory || input.category || '').trim().slice(0, 120),
        workMode: input.workMode,
        locationType:
          input.locationType ||
          (input.workMode === 'OFFLINE' ? 'PHYSICAL' : input.workMode === 'HYBRID' ? 'HYBRID' : 'REMOTE'),
        description: (input.description || '').trim().slice(0, 4000),
        instructions: (input.instructions || '').trim().slice(0, 3000),
        requiredSkills: (input.requiredSkills || []).map((s) => s.trim()).filter(Boolean).slice(0, 15),
        experienceLevel: input.experienceLevel || 'ANY',
        requiredTools: (input.requiredTools || '').trim().slice(0, 500),
        location: (input.location || '').trim().slice(0, 100),
        expectedCompletionTime: (input.expectedCompletionTime || '').trim().slice(0, 60),
        paymentType: (input.paymentType || 'Fixed Escrow (Per Worker)').trim().slice(0, 80),
        urgency: input.urgency || 'STANDARD',
        ...aiFields,
        paymentPerWorker: roundKsh(input.paymentPerWorker),
        workersRequired: Math.floor(input.workersRequired),
        acceptedCount: 0,
        completedCount: 0,
        remainingPositions: Math.floor(input.workersRequired),
        totalEscrow: econ.totalEscrow,
        remainingEscrow: input.asDraft ? 0 : econ.totalEscrow,
        postingFee: econ.postingFee,
        deadline: input.deadline || '',
        applicationDeadline: input.applicationDeadline || input.deadline || '',
        requirements: (input.requirements || '').trim().slice(0, 1500),
        evidenceRequirements: (input.evidenceRequirements || '').trim().slice(0, 1500),
        requiredAttachmentsNote: (input.requiredAttachmentsNote || '').trim().slice(0, 500),
        imageUrl: input.imageUrl || '',
        attachments: sanitizeAttachments(input.attachments),
        status: input.asDraft ? 'DRAFT' : 'PUBLISHED',
        isPromoted: isPremiumAi,
        promotionScore: isPremiumAi ? 100 : 0,
        promotionExpiry: isPremiumAi ? new Date(Date.now() + 14 * 86400_000).toISOString() : '',
        createdAt: ts,
        updatedAt: ts,
      });
    });

    if (!input.asDraft && isAiCategory) {
      void notifyMatchingAiWorkers(jobId, uid, input);
    }
    return jobId;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('credit') || err.message.includes('Insufficient'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'jobs');
  }
}

export async function applyToJobAtomic(uid: string, job: Job, coverNote: string): Promise<void> {
  if (job.creatorId === uid) throw new Error('You cannot apply to your own job.');
  if (job.status !== 'PUBLISHED' || job.remainingPositions <= 0) {
    throw new Error('This job is no longer accepting applications.');
  }
  const appId = makeId('app');
  const ts = nowIso();

  try {
    await runTransaction(db, async (tx) => {
      const userRef = doc(db, 'users', uid);
      const creditRef = doc(db, 'credit_wallets', uid);
      const [userSnap, creditSnap] = await Promise.all([tx.get(userRef), tx.get(creditRef)]);
      if (!userSnap.exists() || !creditSnap.exists()) throw new Error('Account not initialized.');

      const user = userSnap.data() as UserAccount;
      const cw = creditSnap.data() as CreditWallet;
      if (cw.availableCredits < 1) {
        throw new Error('You need 1 credit to apply for this job. Purchase credits to continue.');
      }

      tx.update(creditRef, {
        availableCredits: roundKsh(new Decimal(cw.availableCredits).minus(1)),
        totalUsed: roundKsh(new Decimal(cw.totalUsed).plus(1)),
        totalUsedApplications: roundKsh(new Decimal(cw.totalUsedApplications || 0).plus(1)),
        updatedAt: ts,
      });
      tx.update(userRef, {
        jobsApplied: (user.jobsApplied || 0) + 1,
        updatedAt: ts,
      });

      tx.set(doc(db, 'job_applications', appId), {
        jobId: job.id,
        jobTitle: job.title,
        creatorId: job.creatorId,
        applicantId: uid,
        applicantName: user.fullName,
        coverNote: coverNote.trim().slice(0, 1500),
        status: 'PENDING',
        allocationId: '',
        tokensUsed: 1,
        tokenRefunded: false,
        createdAt: ts,
        updatedAt: ts,
      });

      tx.set(doc(db, 'credit_transactions', makeId('cr')), {
        userId: uid,
        transactionType: 'JOB_APPLICATION_DEDUCTION',
        amount: -1,
        valueKsh: -CREDIT_VALUE_KSH,
        status: 'COMPLETED',
        reference: job.id.toUpperCase(),
        applicationId: appId,
        jobTitle: job.title.slice(0, 140),
        originalDeduction: 1,
        createdAt: ts,
      });

      tx.set(doc(db, 'notifications', makeId('ntf')), {
        userId: job.creatorId,
        title: 'New Job Application',
        body: `${user.fullName} applied to "${job.title}".`,
        category: 'JOB',
        read: false,
        createdAt: ts,
      });
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('credit') || err.message.includes('own job'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'job_applications');
  }
}

export async function acceptApplicantAtomic(
  creatorUid: string,
  app: JobApplication,
  job: Job,
): Promise<void> {
  // Fetch an AVAILABLE allocation for this job first
  const allocQ = query(
    collection(db, 'job_escrow_allocations'),
    where('jobId', '==', job.id),
    where('creatorId', '==', creatorUid),
    where('status', '==', 'AVAILABLE'),
    limit(1),
  );
  const allocDocs = await getDocs(allocQ);
  if (allocDocs.empty) throw new Error('No unassigned escrow positions remain for this job.');
  const allocRef = allocDocs.docs[0].ref;
  const escrowQ = query(collection(db, 'job_escrows'), where('jobId', '==', job.id), where('creatorId', '==', creatorUid), limit(1));
  const escrowDocs = await getDocs(escrowQ);
  if (escrowDocs.empty) throw new Error('Job escrow record not found.');
  const escrowRef = escrowDocs.docs[0].ref;
  const ts = nowIso();

  try {
    await runTransaction(db, async (tx) => {
      const [appSnap, allocSnap, jobSnap, escSnap] = await Promise.all([
        tx.get(doc(db, 'job_applications', app.id)),
        tx.get(allocRef),
        tx.get(doc(db, 'jobs', job.id)),
        tx.get(escrowRef),
      ]);
      if (!appSnap.exists() || !allocSnap.exists() || !jobSnap.exists() || !escSnap.exists()) {
        throw new Error('Job or allocation missing.');
      }
      const alloc = allocSnap.data() as JobEscrowAllocation;
      const jobData = jobSnap.data() as Job;
      const escData = escSnap.data();

      if (alloc.status !== 'AVAILABLE') throw new Error('Escrow allocation already assigned.');

      tx.update(allocRef, {
        workerId: app.applicantId,
        workerName: app.applicantName,
        status: 'ACTIVE',
        assignedAt: ts,
        updatedAt: ts,
      });

      tx.update(doc(db, 'job_applications', app.id), {
        status: 'ACCEPTED',
        allocationId: allocRef.id,
        updatedAt: ts,
      });

      const nextAccepted = (jobData.acceptedCount || 0) + 1;
      const nextRemaining = Math.max(0, jobData.workersRequired - nextAccepted);
      tx.update(doc(db, 'jobs', job.id), {
        acceptedCount: nextAccepted,
        remainingPositions: nextRemaining,
        updatedAt: ts,
      });

      tx.update(escrowRef, {
        assignedAmount: roundKsh(new Decimal(escData.assignedAmount || 0).plus(alloc.grossAmount)),
        unassignedAmount: roundKsh(
          Decimal.max(0, new Decimal(escData.unassignedAmount || 0).minus(alloc.grossAmount)),
        ),
        updatedAt: ts,
      });

      tx.set(doc(db, 'notifications', makeId('ntf')), {
        userId: app.applicantId,
        title: 'Application Accepted',
        body: `You were accepted for "${jobData.title}". Allocation of ${alloc.grossAmount.toLocaleString()} KSH is reserved.`,
        category: 'JOB',
        read: false,
        createdAt: ts,
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `job_applications/${app.id}`);
  }
}

export async function rejectApplicant(
  appId: string,
  applicantId: string,
  jobTitle: string,
): Promise<number> {
  const ts = nowIso();
  const refundTxId = `cr_ref_${appId}`;
  let refundedTokens = 1;

  try {
    await runTransaction(db, async (tx) => {
      const appRef = doc(db, 'job_applications', appId);
      const appSnap = await tx.get(appRef);
      if (!appSnap.exists()) throw new Error('Application not found.');

      const appData = appSnap.data() as JobApplication;
      if (appData.status !== 'PENDING') {
        throw new Error('This application has already been reviewed.');
      }
      if (appData.tokenRefunded) {
        throw new Error('Application token has already been refunded.');
      }

      const tokensToRefund = Number(appData.tokensUsed ?? 1);
      if (!Number.isFinite(tokensToRefund) || tokensToRefund <= 0 || tokensToRefund > 10) {
        throw new Error('Invalid application token count.');
      }
      refundedTokens = tokensToRefund;
      const safeTitle = (appData.jobTitle || jobTitle || 'Job Application').slice(0, 140);
      const refCode = (appData.jobId || appId).toUpperCase().slice(0, 160);
      const targetApplicantId = appData.applicantId || applicantId;

      tx.update(appRef, {
        status: 'REJECTED',
        tokenRefunded: true,
        refundAmount: tokensToRefund,
        refundedAt: ts,
        updatedAt: ts,
      });

      // Use FieldValue.increment so the job creator can credit the applicant atomically
      // without requiring read access to the applicant's private credit wallet.
      tx.update(doc(db, 'credit_wallets', targetApplicantId), {
        availableCredits: increment(tokensToRefund),
        totalUsed: increment(-tokensToRefund),
        totalUsedApplications: increment(-tokensToRefund),
        lastRefundAppId: appId,
        updatedAt: ts,
      });

      tx.set(doc(db, 'credit_transactions', refundTxId), {
        userId: targetApplicantId,
        transactionType: 'JOB_APPLICATION_REFUND',
        amount: tokensToRefund,
        valueKsh: roundKsh(tokensToRefund * CREDIT_VALUE_KSH),
        status: 'COMPLETED',
        reference: refCode,
        applicationId: appId,
        jobTitle: safeTitle,
        originalDeduction: tokensToRefund,
        statusNote: 'Refunded due to application rejection',
        createdAt: ts,
      });

      tx.set(doc(db, 'notifications', makeId('ntf')), {
        userId: targetApplicantId,
        title: 'Application Rejected · Token Refunded',
        body: `Your application for "${safeTitle}" was not selected. ${tokensToRefund} application token${tokensToRefund === 1 ? ' has' : 's have'} been refunded to your available balance.`,
        category: 'JOB',
        read: false,
        createdAt: ts,
      });
    });
    return refundedTokens;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('already been') ||
        err.message.includes('not found') ||
        err.message.includes('Invalid application token'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `job_applications/${appId}`);
  }
}

export async function submitDeliverableAtomic(
  worker: UserAccount,
  allocation: JobEscrowAllocation,
  description: string,
  links: string,
  attachments: UnifiedAttachment[],
): Promise<string> {
  if (!description.trim()) throw new Error('Please describe your completed work before submitting.');
  const ts = nowIso();
  const delivId = makeId('dlv');
  try {
    await runTransaction(db, async (tx) => {
      const allocRef = doc(db, 'job_escrow_allocations', allocation.id);
      const allocSnap = await tx.get(allocRef);
      if (!allocSnap.exists()) throw new Error('Allocation not found.');
      const cur = allocSnap.data() as JobEscrowAllocation;
      if (cur.workerId !== worker.uid) throw new Error('Not assigned to this allocation.');
      if (!['ASSIGNED', 'ACTIVE'].includes(cur.status)) {
        throw new Error('This allocation cannot accept new submissions.');
      }

      tx.set(doc(db, 'job_deliverables', delivId), {
        jobId: allocation.jobId,
        allocationId: allocation.id,
        creatorId: allocation.creatorId,
        workerId: worker.uid,
        workerName: worker.fullName,
        description: description.trim().slice(0, 2500),
        links: links.trim().slice(0, 1000),
        attachments: sanitizeAttachments(attachments),
        status: 'AWAITING_APPROVAL',
        createdAt: ts,
        updatedAt: ts,
      });

      tx.update(allocRef, {
        status: 'AWAITING_APPROVAL',
        submittedAt: ts,
        updatedAt: ts,
      });

      const hasAudio = attachments.some((a) => a.kind === 'AUDIO');
      tx.set(doc(db, 'notifications', makeId('ntf')), {
        userId: allocation.creatorId,
        title: hasAudio ? 'Audio Proof Submitted' : 'Work Submitted for Review',
        body: `${worker.fullName} submitted deliverables for "${allocation.jobTitle}". Please review and approve.`,
        category: 'JOB',
        read: false,
        createdAt: ts,
      });
    });
    return delivId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'job_deliverables');
  }
}

// Per-worker payment release with 5% JOB_COMPLETION_FEE (never releases full escrow!)
export async function approveAndReleaseWorkerAtomic(
  creatorUid: string,
  allocation: JobEscrowAllocation,
  deliverable?: JobDeliverable,
): Promise<void> {
  const gross = new Decimal(allocation.grossAmount);
  const fee = roundKsh(gross.mul(JOB_COMPLETION_FEE_RATE)); // 5% completion fee
  const net = roundKsh(gross.minus(fee));
  const ts = nowIso();
  const refCode = makeId('rel').toUpperCase();

  try {
    await runTransaction(db, async (tx) => {
      const allocRef = doc(db, 'job_escrow_allocations', allocation.id);
      const jobRef = doc(db, 'jobs', allocation.jobId);
      const escRef = doc(db, 'job_escrows', allocation.escrowId);
      const workerRef = doc(db, 'users', allocation.workerId);
      const creatorRef = doc(db, 'users', creatorUid);

      const [allocSnap, jobSnap, escSnap, workerSnap, creatorSnap] = await Promise.all([
        tx.get(allocRef),
        tx.get(jobRef),
        tx.get(escRef),
        tx.get(workerRef),
        tx.get(creatorRef),
      ]);
      if (!allocSnap.exists() || !jobSnap.exists() || !escSnap.exists() || !workerSnap.exists() || !creatorSnap.exists()) {
        throw new Error('Required records missing.');
      }

      const alloc = allocSnap.data() as JobEscrowAllocation;
      if (alloc.status === 'RELEASED') throw new Error('This allocation was already released.');
      if (alloc.status !== 'AWAITING_APPROVAL' && alloc.status !== 'SUBMITTED') {
        throw new Error('Worker must submit deliverables before payment can be released.');
      }

      const job = jobSnap.data() as Job;
      const esc = escSnap.data();
      const worker = workerSnap.data() as UserAccount;
      const creator = creatorSnap.data() as UserAccount;

      tx.update(allocRef, {
        platformFee: fee,
        netAmount: net,
        status: 'RELEASED',
        approvedAt: ts,
        releasedAt: ts,
        updatedAt: ts,
      });

      if (deliverable) {
        tx.update(doc(db, 'job_deliverables', deliverable.id), {
          status: 'APPROVED',
          updatedAt: ts,
        });
      }

      tx.update(workerRef, {
        kshBalance: roundKsh(new Decimal(worker.kshBalance).plus(net)),
        totalEarningsGross: roundKsh(new Decimal(worker.totalEarningsGross || 0).plus(alloc.grossAmount)),
        totalFeesPaid: roundKsh(new Decimal(worker.totalFeesPaid || 0).plus(fee)),
        totalEarningsNet: roundKsh(new Decimal(worker.totalEarningsNet || 0).plus(net)),
        jobsCompleted: (worker.jobsCompleted || 0) + 1,
        updatedAt: ts,
      });

      tx.update(creatorRef, {
        jobEscrowTotal: roundKsh(Decimal.max(0, new Decimal(creator.jobEscrowTotal || 0).minus(alloc.grossAmount))),
        updatedAt: ts,
      });

      const nextReleased = roundKsh(new Decimal(esc.releasedAmount || 0).plus(alloc.grossAmount));
      const allDone = nextReleased >= esc.totalAmount;
      tx.update(escRef, {
        releasedAmount: nextReleased,
        assignedAmount: roundKsh(Decimal.max(0, new Decimal(esc.assignedAmount || 0).minus(alloc.grossAmount))),
        status: allDone ? 'RELEASED' : 'PARTIAL',
        updatedAt: ts,
      });

      const nextCompleted = (job.completedCount || 0) + 1;
      const nextRemEscrow = roundKsh(Decimal.max(0, new Decimal(job.remainingEscrow || 0).minus(alloc.grossAmount)));
      tx.update(jobRef, {
        completedCount: nextCompleted,
        remainingEscrow: nextRemEscrow,
        status: nextCompleted >= job.workersRequired ? 'CLOSED' : job.status,
        updatedAt: ts,
      });

      tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
        ownerId: allocation.workerId,
        counterpartyId: creatorUid,
        counterpartyName: creator.fullName,
        type: 'JOB_PAYMENT_RELEASED',
        amount: alloc.grossAmount,
        fee,
        feeType: 'JOB_COMPLETION_FEE',
        netAmount: net,
        direction: 'CREDIT',
        reference: refCode,
        description: `Completed "${job.title}" — Gross KSH ${alloc.grossAmount}, 5% fee KSH ${fee}`,
        status: 'RELEASED',
        createdAt: ts,
      });

      tx.set(doc(db, 'revenue_transactions', makeId('rev')), {
        feeType: 'JOB_COMPLETION_FEE',
        amountKsh: fee,
        creditsCount: 0,
        reference: refCode,
        sourceUserId: creatorUid,
        withdrawn: false,
        createdAt: ts,
      });

      tx.set(doc(db, 'explorer_records', makeId('exp')), {
        txId: refCode,
        type: 'WORKER_PAYMENT_RELEASED',
        reference: refCode,
        senderLabel: `Job Escrow (${allocation.jobId.slice(0, 8)})`,
        recipientLabel: worker.username,
        amount: net,
        fee,
        feeType: 'JOB_COMPLETION_FEE',
        currency: 'KSH',
        status: 'RELEASED',
        createdBy: creatorUid,
        createdAt: ts,
      });

      tx.set(doc(db, 'notifications', makeId('ntf')), {
        userId: allocation.workerId,
        title: 'KSH payment released to your wallet.',
        body: `You received KSH ${net.toLocaleString()} net for "${job.title}" (5% completion fee KSH ${fee}).`,
        category: 'PAYMENT',
        read: false,
        createdAt: ts,
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'job_escrow_allocations');
  }
}

export async function cancelJobAtomic(creatorUid: string, job: Job): Promise<number> {
  const availQ = query(
    collection(db, 'job_escrow_allocations'),
    where('jobId', '==', job.id),
    where('creatorId', '==', creatorUid),
    where('status', '==', 'AVAILABLE'),
  );
  const availDocs = await getDocs(availQ);
  const refundAmt = availDocs.docs.reduce(
    (sum, d) => roundKsh(new Decimal(sum).plus((d.data() as JobEscrowAllocation).grossAmount)),
    0,
  );
  const escQ = query(collection(db, 'job_escrows'), where('jobId', '==', job.id), where('creatorId', '==', creatorUid), limit(1));
  const escDocs = await getDocs(escQ);
  const ts = nowIso();
  const refCode = makeId('ref').toUpperCase();

  try {
    await runTransaction(db, async (tx) => {
      const creatorRef = doc(db, 'users', creatorUid);
      const creatorSnap = await tx.get(creatorRef);
      if (!creatorSnap.exists()) throw new Error('Account not found.');
      const creator = creatorSnap.data() as UserAccount;

      availDocs.docs.forEach((d) => {
        tx.update(d.ref, { status: 'REFUNDED', updatedAt: ts });
      });

      if (refundAmt > 0) {
        tx.update(creatorRef, {
          kshBalance: roundKsh(new Decimal(creator.kshBalance).plus(refundAmt)),
          jobEscrowTotal: roundKsh(Decimal.max(0, new Decimal(creator.jobEscrowTotal || 0).minus(refundAmt))),
          updatedAt: ts,
        });
        tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
          ownerId: creatorUid,
          counterpartyId: job.id,
          counterpartyName: 'Job Escrow Refund',
          type: 'JOB_ESCROW_REFUND',
          amount: refundAmt,
          fee: 0,
          feeType: '',
          netAmount: refundAmt,
          direction: 'CREDIT',
          reference: refCode,
          description: `Refund of unassigned escrow for "${job.title}" (2% posting fee non-refundable)`,
          status: 'REFUNDED',
          createdAt: ts,
        });
        tx.set(doc(db, 'explorer_records', makeId('exp')), {
          txId: refCode,
          type: 'JOB_REFUND',
          reference: refCode,
          senderLabel: `Job Escrow (${job.id.slice(0, 8)})`,
          recipientLabel: creator.username,
          amount: refundAmt,
          fee: 0,
          feeType: '',
          currency: 'KSH',
          status: 'REFUNDED',
          createdBy: creatorUid,
          createdAt: ts,
        });
      }

      if (!escDocs.empty) {
        const escRef = escDocs.docs[0].ref;
        const escSnap = await tx.get(escRef);
        const esc = escSnap.data();
        tx.update(escRef, {
          unassignedAmount: 0,
          refundedAmount: roundKsh(new Decimal(esc?.refundedAmount || 0).plus(refundAmt)),
          status: 'CANCELLED',
          updatedAt: ts,
        });
      }

      tx.update(doc(db, 'jobs', job.id), {
        status: 'CANCELLED',
        remainingPositions: 0,
        remainingEscrow: roundKsh(Decimal.max(0, new Decimal(job.remainingEscrow || 0).minus(refundAmt))),
        updatedAt: ts,
      });
    });
    return refundAmt;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `jobs/${job.id}`);
  }
}

// Bug Fix #1: Atomic User-to-User Wallet Transfer (credits receiver immediately!)
export async function transferKshAtomic(
  senderUid: string,
  recipientIdentifier: string,
  amount: number,
  idempotencyKey: string,
): Promise<{ recipientName: string; amount: number; fee: number }> {
  const cleanId = recipientIdentifier.trim().toLowerCase();
  if (!cleanId) throw new Error('Enter a recipient email or username.');
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Amount must be greater than zero.');

  const isEmail = cleanId.includes('@');
  const dirSnap = await getDoc(
    doc(db, isEmail ? 'email_directory' : 'usernames', cleanId),
  );
  if (!dirSnap.exists()) {
    throw new Error('Recipient account not found. Check the email or username and try again.');
  }
  const recipient = dirSnap.data() as { uid: string; username: string; fullName: string };
  if (recipient.uid === senderUid) throw new Error('You cannot transfer KSH to your own wallet.');

  const econ = calculateTransferEconomics(amount);
  const ts = nowIso();
  const refCode = idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || makeId('trf');

  try {
    await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'idempotency_keys', refCode);
      const senderRef = doc(db, 'users', senderUid);
      const receiverRef = doc(db, 'users', recipient.uid);
      const [idemSnap, senderSnap, receiverSnap] = await Promise.all([
        tx.get(idemRef),
        tx.get(senderRef),
        tx.get(receiverRef),
      ]);
      if (idemSnap.exists()) throw new Error('Duplicate transfer prevented.');
      if (!senderSnap.exists() || !receiverSnap.exists()) throw new Error('Account missing.');

      const sender = senderSnap.data() as UserAccount;
      const receiver = receiverSnap.data() as UserAccount;
      if (new Decimal(sender.kshBalance).lt(econ.totalDebit)) {
        throw new Error(
          `Insufficient KSH balance. Sending KSH ${econ.principal.toLocaleString()} requires KSH ${econ.totalDebit.toLocaleString()} (includes 1% transfer fee of KSH ${econ.fee.toLocaleString()}).`,
        );
      }

      tx.set(idemRef, { ownerId: senderUid, action: 'WALLET_TRANSFER', createdAt: ts });

      // Both wallets updated atomically in the exact same transaction
      tx.update(senderRef, {
        kshBalance: roundKsh(new Decimal(sender.kshBalance).minus(econ.totalDebit)),
        totalSpent: roundKsh(new Decimal(sender.totalSpent || 0).plus(econ.totalDebit)),
        updatedAt: ts,
      });
      tx.update(receiverRef, {
        kshBalance: roundKsh(new Decimal(receiver.kshBalance).plus(econ.principal)),
        updatedAt: ts,
      });

      // Both users' transaction histories updated
      tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
        ownerId: senderUid,
        counterpartyId: recipient.uid,
        counterpartyName: receiver.fullName,
        type: 'WALLET_TRANSFER_SENT',
        amount: econ.principal,
        fee: econ.fee,
        feeType: 'WALLET_TRANSFER_FEE',
        netAmount: econ.totalDebit,
        direction: 'DEBIT',
        reference: refCode,
        description: `Sent to ${receiver.username} (+ 1% fee KSH ${econ.fee})`,
        status: 'COMPLETED',
        createdAt: ts,
      });
      tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
        ownerId: recipient.uid,
        counterpartyId: senderUid,
        counterpartyName: sender.fullName,
        type: 'WALLET_TRANSFER_RECEIVED',
        amount: econ.principal,
        fee: 0,
        feeType: '',
        netAmount: econ.principal,
        direction: 'CREDIT',
        reference: refCode,
        description: `Received from ${sender.username}`,
        status: 'COMPLETED',
        createdAt: ts,
      });

      tx.set(doc(db, 'revenue_transactions', makeId('rev')), {
        feeType: 'WALLET_TRANSFER_FEE',
        amountKsh: econ.fee,
        creditsCount: 0,
        reference: refCode,
        sourceUserId: senderUid,
        withdrawn: false,
        createdAt: ts,
      });

      tx.set(doc(db, 'explorer_records', makeId('exp')), {
        txId: refCode,
        type: 'WALLET_TRANSFER',
        reference: refCode,
        senderLabel: sender.username,
        recipientLabel: receiver.username,
        amount: econ.principal,
        fee: econ.fee,
        feeType: 'WALLET_TRANSFER_FEE',
        currency: 'KSH',
        status: 'COMPLETED',
        createdBy: senderUid,
        createdAt: ts,
      });

      tx.set(doc(db, 'notifications', makeId('ntf')), {
        userId: recipient.uid,
        title: 'KSH Received',
        body: `You received KSH ${econ.principal.toLocaleString()} from ${sender.fullName}.`,
        category: 'WALLET',
        read: false,
        createdAt: ts,
      });
    });
    return { recipientName: recipient.fullName, amount: econ.principal, fee: econ.fee };
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Insufficient') ||
        err.message.includes('Duplicate') ||
        err.message.includes('own wallet'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'wallet_transfers');
  }
}

// Funding Provider Application (KSH 5,000 fee + KSH 5,000 locked collateral = KSH 10,000 at application time)
export interface ProviderApplicationInput {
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
}

export async function applyAsFundingProviderAtomic(
  uid: string,
  form: ProviderApplicationInput,
): Promise<void> {
  const appId = makeId('papp');
  const ts = nowIso();
  const refCode = appId.toUpperCase();
  try {
    await runTransaction(db, async (tx) => {
      const userRef = doc(db, 'users', uid);
      const snap = await tx.get(userRef);
      if (!snap.exists()) throw new Error('Account not found.');
      const user = snap.data() as UserAccount;
      if (new Decimal(user.kshBalance).lt(PROVIDER_TOTAL_APPLICATION_COST)) {
        throw new Error(
          'Insufficient KSH balance. You need KSH 10,000 (KSH 5,000 application fee + KSH 5,000 collateral) to apply as a Funding Provider.',
        );
      }

      tx.update(userRef, {
        kshBalance: roundKsh(new Decimal(user.kshBalance).minus(PROVIDER_TOTAL_APPLICATION_COST)),
        lockedKsh: roundKsh(new Decimal(user.lockedKsh || 0).plus(PROVIDER_INITIAL_COLLATERAL)),
        totalSpent: roundKsh(new Decimal(user.totalSpent || 0).plus(PROVIDER_APPLICATION_FEE)),
        updatedAt: ts,
      });

      tx.set(doc(db, 'provider_applications', appId), {
        userId: uid,
        applicantName: user.fullName,
        applicantEmail: user.email,
        businessName: form.businessName.trim().slice(0, 120),
        proposedCashInRate: roundKsh(form.proposedCashInRate || 1),
        proposedCashOutRate: roundKsh(form.proposedCashOutRate || 1),
        dailyLimit: roundKsh(form.dailyLimit || 100000),
        floatLinkEmail: form.floatLinkEmail.trim().slice(0, 160),
        floatLinkAccountName: form.floatLinkAccountName.trim().slice(0, 120),
        mpesaPhone: form.mpesaPhone.trim().slice(0, 40),
        bankName: form.bankName.trim().slice(0, 100),
        bankAccountName: form.bankAccountName.trim().slice(0, 120),
        bankAccountNumber: form.bankAccountNumber.trim().slice(0, 60),
        bankBranch: form.bankBranch.trim().slice(0, 100),
        applicationFee: PROVIDER_APPLICATION_FEE,
        collateralAmount: PROVIDER_INITIAL_COLLATERAL,
        status: 'PENDING_REVIEW',
        adminNote: '',
        createdAt: ts,
        updatedAt: ts,
      });

      tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
        ownerId: uid,
        counterpartyId: 'PLATFORM',
        counterpartyName: 'Funding Provider Application',
        type: 'PROVIDER_APPLICATION_FEE',
        amount: PROVIDER_APPLICATION_FEE,
        fee: 0,
        feeType: 'PROVIDER_APPLICATION_FEE',
        netAmount: PROVIDER_APPLICATION_FEE,
        direction: 'DEBIT',
        reference: refCode,
        description: 'Non-refundable Funding Provider application fee',
        status: 'COMPLETED',
        createdAt: ts,
      });

      tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
        ownerId: uid,
        counterpartyId: 'COLLATERAL',
        counterpartyName: 'Provider Collateral Vault',
        type: 'PROVIDER_COLLATERAL_LOCKED',
        amount: PROVIDER_INITIAL_COLLATERAL,
        fee: 0,
        feeType: '',
        netAmount: PROVIDER_INITIAL_COLLATERAL,
        direction: 'DEBIT',
        reference: `${refCode}_COL`,
        description: 'Standing collateral locked for provider application',
        status: 'LOCKED',
        createdAt: ts,
      });

      tx.set(doc(db, 'revenue_transactions', makeId('rev')), {
        feeType: 'PROVIDER_APPLICATION_FEE',
        amountKsh: PROVIDER_APPLICATION_FEE,
        creditsCount: 0,
        reference: refCode,
        sourceUserId: uid,
        withdrawn: false,
        createdAt: ts,
      });

      tx.set(doc(db, 'explorer_records', makeId('exp')), {
        txId: refCode,
        type: 'PROVIDER_APPLICATION_FEE',
        reference: refCode,
        senderLabel: user.username,
        recipientLabel: 'Platform Revenue & Collateral Vault',
        amount: PROVIDER_TOTAL_APPLICATION_COST,
        fee: PROVIDER_APPLICATION_FEE,
        feeType: 'PROVIDER_APPLICATION_FEE',
        currency: 'KSH',
        status: 'PENDING_REVIEW',
        createdBy: uid,
        createdAt: ts,
      });

      tx.set(doc(db, 'notifications', makeId('ntf')), {
        userId: uid,
        title: 'Provider Application Submitted',
        body: 'Your Funding Provider application has been submitted and is awaiting admin review.',
        category: 'PROVIDER',
        read: false,
        createdAt: ts,
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Insufficient')) throw err;
    handleFirestoreError(err, OperationType.WRITE, 'provider_applications');
  }
}

export async function reviewProviderApplicationAtomic(
  adminUid: string,
  app: ProviderApplication,
  decision: 'APPROVED' | 'REJECTED',
  adminNote: string,
): Promise<void> {
  const ts = nowIso();
  const refCode = makeId('prv').toUpperCase();
  try {
    await runTransaction(db, async (tx) => {
      const appRef = doc(db, 'provider_applications', app.id);
      const userRef = doc(db, 'users', app.userId);
      const [appSnap, userSnap] = await Promise.all([tx.get(appRef), tx.get(userRef)]);
      if (!appSnap.exists() || !userSnap.exists()) throw new Error('Application or user missing.');
      const user = userSnap.data() as UserAccount;

      tx.update(appRef, { status: decision, adminNote: adminNote.slice(0, 500), updatedAt: ts });

      if (decision === 'APPROVED') {
        const nextRoles = user.roles.includes('FUNDING_PROVIDER')
          ? user.roles
          : [...user.roles, 'FUNDING_PROVIDER'];
        tx.update(userRef, {
          roles: nextRoles,
          providerStatus: 'APPROVED',
          updatedAt: ts,
        });
        tx.set(doc(db, 'funding_providers', app.userId), {
          userId: app.userId,
          businessName: app.businessName,
          cashInRate: app.proposedCashInRate || 1,
          cashOutRate: app.proposedCashOutRate || 1,
          dailyLimit: app.dailyLimit || 100000,
          capacity: app.dailyLimit || 100000,
          availability: 'AVAILABLE',
          rating: 5,
          successRate: 100,
          completedCount: 0,
          collateralLocked: 0,
          collateralAvailable: app.collateralAmount,
          collateralReserved: 0,
          floatKsh: 0,
          floatLinkBalance: 0,
          commissionTotal: 0,
          commissionAvailable: 0,
          commissionWithdrawn: 0,
          floatLinkEmail: app.floatLinkEmail || '',
          floatLinkAccountName: app.floatLinkAccountName || app.businessName,
          mpesaPhone: app.mpesaPhone || '',
          bankName: app.bankName || '',
          bankAccountName: app.bankAccountName || '',
          bankAccountNumber: app.bankAccountNumber || '',
          bankBranch: app.bankBranch || '',
          status: 'APPROVED',
          createdAt: ts,
          updatedAt: ts,
        });
        tx.set(doc(db, 'notifications', makeId('ntf')), {
          userId: app.userId,
          title: 'Approved Funding Provider',
          body: `Your application for "${app.businessName}" is approved! Your Provider Dashboard is now live.`,
          category: 'PROVIDER',
          read: false,
          createdAt: ts,
        });
      } else {
        // Reject: refund collateral ONLY (fee is non-refundable)
        tx.update(userRef, {
          providerStatus: 'REJECTED',
          kshBalance: roundKsh(new Decimal(user.kshBalance).plus(app.collateralAmount)),
          lockedKsh: roundKsh(Decimal.max(0, new Decimal(user.lockedKsh || 0).minus(app.collateralAmount))),
          updatedAt: ts,
        });
        tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
          ownerId: app.userId,
          counterpartyId: 'COLLATERAL',
          counterpartyName: 'Collateral Refund',
          type: 'PROVIDER_COLLATERAL_REFUND',
          amount: app.collateralAmount,
          fee: 0,
          feeType: '',
          netAmount: app.collateralAmount,
          direction: 'CREDIT',
          reference: refCode,
          description: 'Provider collateral refunded (KSH 5,000 fee is non-refundable)',
          status: 'REFUNDED',
          createdAt: ts,
        });
        tx.set(doc(db, 'notifications', makeId('ntf')), {
          userId: app.userId,
          title: 'Provider Application Reviewed',
          body: `Your application was rejected. KSH ${app.collateralAmount.toLocaleString()} collateral was refunded to your wallet.`,
          category: 'PROVIDER',
          read: false,
          createdAt: ts,
        });
      }

      tx.set(doc(db, 'explorer_records', makeId('exp')), {
        txId: refCode,
        type: decision === 'APPROVED' ? 'PROVIDER_APPROVED' : 'PROVIDER_REJECTED',
        reference: app.id.toUpperCase(),
        senderLabel: 'Admin',
        recipientLabel: app.businessName,
        amount: app.collateralAmount,
        fee: 0,
        feeType: '',
        currency: 'KSH',
        status: decision,
        createdBy: adminUid,
        createdAt: ts,
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'provider_applications');
  }
}

// Bug Fix #3: Provider Rates & Payment Details update
export async function updateProviderSettings(
  providerId: string,
  updates: Partial<
    Pick<
      FundingProvider,
      | 'businessName'
      | 'cashInRate'
      | 'cashOutRate'
      | 'dailyLimit'
      | 'availability'
      | 'floatLinkEmail'
      | 'floatLinkAccountName'
      | 'mpesaPhone'
      | 'bankName'
      | 'bankAccountName'
      | 'bankAccountNumber'
      | 'bankBranch'
    >
  >,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'funding_providers', providerId), {
      ...updates,
      updatedAt: nowIso(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `funding_providers/${providerId}`);
  }
}

export function getProviderCollateral(prov: Pick<FundingProvider, 'collateralAvailable' | 'collateralLocked' | 'collateralReserved'>) {
  const available = roundKsh(
    new Decimal(prov.collateralAvailable || 0).plus(prov.collateralLocked || 0),
  );
  const reserved = roundKsh(new Decimal(prov.collateralReserved || 0));
  const total = roundKsh(new Decimal(available).plus(reserved));
  return { available, reserved, total };
}

export async function manageProviderCollateralAtomic(
  uid: string,
  providerId: string,
  mode: 'ADD' | 'PURCHASE_DISCOUNT' | 'WITHDRAW',
  amount: number,
): Promise<void> {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter a valid amount.');
  const ts = nowIso();
  const refCode = makeId('col').toUpperCase();
  try {
    await runTransaction(db, async (tx) => {
      const userRef = doc(db, 'users', uid);
      const provRef = doc(db, 'funding_providers', providerId);
      const [uSnap, pSnap] = await Promise.all([tx.get(userRef), tx.get(provRef)]);
      if (!uSnap.exists() || !pSnap.exists()) throw new Error('Provider account missing.');
      const user = uSnap.data() as UserAccount;
      const prov = pSnap.data() as FundingProvider;
      const col = getProviderCollateral(prov);

      if (mode === 'WITHDRAW') {
        if (new Decimal(amount).gt(col.available)) {
          throw new Error(
            `Insufficient available Collateral Balance. Available: KSH ${col.available.toLocaleString()} (KSH ${col.reserved.toLocaleString()} reserved for pending requests).`,
          );
        }
        const nextAvail = roundKsh(new Decimal(col.available).minus(amount));
        tx.update(provRef, {
          collateralAvailable: nextAvail,
          collateralLocked: 0,
          collateralReserved: col.reserved,
          updatedAt: ts,
        });
        tx.update(userRef, {
          kshBalance: roundKsh(new Decimal(user.kshBalance).plus(amount)),
          lockedKsh: roundKsh(Decimal.max(0, new Decimal(user.lockedKsh || 0).minus(amount))),
          updatedAt: ts,
        });
        tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
          ownerId: uid,
          counterpartyId: providerId,
          counterpartyName: prov.businessName,
          type: 'COLLATERAL_WITHDRAWN',
          amount: roundKsh(amount),
          fee: 0,
          feeType: '',
          netAmount: roundKsh(amount),
          direction: 'CREDIT',
          reference: refCode,
          description: `Withdrew KSH ${roundKsh(amount).toLocaleString()} from Collateral Balance to wallet`,
          status: 'COMPLETED',
          createdAt: ts,
        });
      } else {
        const payCost =
          mode === 'PURCHASE_DISCOUNT'
            ? roundKsh(new Decimal(amount).mul(1 - COLLATERAL_DISCOUNT_RATE))
            : roundKsh(amount);
        if (new Decimal(user.kshBalance).lt(payCost)) {
          throw new Error(`Insufficient KSH balance. You need KSH ${payCost.toLocaleString()}.`);
        }
        const nextAvail = roundKsh(new Decimal(col.available).plus(amount));
        tx.update(userRef, {
          kshBalance: roundKsh(new Decimal(user.kshBalance).minus(payCost)),
          lockedKsh: roundKsh(new Decimal(user.lockedKsh || 0).plus(amount)),
          updatedAt: ts,
        });
        tx.update(provRef, {
          collateralAvailable: nextAvail,
          collateralLocked: 0,
          collateralReserved: col.reserved,
          updatedAt: ts,
        });
        tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
          ownerId: uid,
          counterpartyId: providerId,
          counterpartyName: prov.businessName,
          type: mode === 'PURCHASE_DISCOUNT' ? 'COLLATERAL_PURCHASED' : 'COLLATERAL_ADDED',
          amount: roundKsh(amount),
          fee: 0,
          feeType: '',
          netAmount: payCost,
          direction: 'DEBIT',
          reference: refCode,
          description:
            mode === 'PURCHASE_DISCOUNT'
              ? `Purchased KSH ${roundKsh(amount).toLocaleString()} Collateral Balance (10% discount, paid KSH ${payCost.toLocaleString()})`
              : `Added KSH ${roundKsh(amount).toLocaleString()} to Collateral Balance`,
          status: 'COMPLETED',
          createdAt: ts,
        });
      }

      tx.set(doc(db, 'explorer_records', makeId('exp')), {
        txId: refCode,
        type: `COLLATERAL_${mode}`,
        reference: refCode,
        senderLabel: user.username,
        recipientLabel: prov.businessName,
        amount: roundKsh(amount),
        fee: 0,
        feeType: '',
        currency: 'KSH',
        status: 'COMPLETED',
        createdBy: uid,
        createdAt: ts,
      });
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('Insufficient') || err.message.includes('locked'))) throw err;
    handleFirestoreError(err, OperationType.WRITE, `funding_providers/${providerId}`);
  }
}

export async function withdrawProviderCommissionAtomic(
  uid: string,
  providerId: string,
  amount: number,
): Promise<void> {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter a valid amount.');
  const ts = nowIso();
  const refCode = makeId('pcm').toUpperCase();
  try {
    await runTransaction(db, async (tx) => {
      const userRef = doc(db, 'users', uid);
      const provRef = doc(db, 'funding_providers', providerId);
      const [uSnap, pSnap] = await Promise.all([tx.get(userRef), tx.get(provRef)]);
      if (!uSnap.exists() || !pSnap.exists()) throw new Error('Provider not found.');
      const user = uSnap.data() as UserAccount;
      const prov = pSnap.data() as FundingProvider;
      if (amount > (prov.commissionAvailable || 0)) {
        throw new Error('Amount exceeds available commission revenue.');
      }
      tx.update(provRef, {
        commissionAvailable: roundKsh(new Decimal(prov.commissionAvailable).minus(amount)),
        commissionWithdrawn: roundKsh(new Decimal(prov.commissionWithdrawn || 0).plus(amount)),
        updatedAt: ts,
      });
      tx.update(userRef, {
        kshBalance: roundKsh(new Decimal(user.kshBalance).plus(amount)),
        updatedAt: ts,
      });
      tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
        ownerId: uid,
        counterpartyId: providerId,
        counterpartyName: 'Provider Commission Wallet',
        type: 'PROVIDER_COMMISSION_TRANSFER',
        amount: roundKsh(amount),
        fee: 0,
        feeType: '',
        netAmount: roundKsh(amount),
        direction: 'CREDIT',
        reference: refCode,
        description: 'Transferred commission earnings to KaziSphere wallet',
        status: 'COMPLETED',
        createdAt: ts,
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `funding_providers/${providerId}`);
  }
}

// Cash In / Cash Out Marketplace
export async function createCashRequestAtomic(
  uid: string,
  provider: FundingProvider,
  params: {
    type: 'CASH_IN' | 'CASH_OUT';
    amount: number;
    floatLinkEmail: string;
    proofName: string;
    referenceCode: string;
  },
): Promise<void> {
  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    throw new Error('Enter a valid amount.');
  }
  if (params.type === 'CASH_OUT' && !params.floatLinkEmail.trim()) {
    throw new Error('FloatLink email is required for Cash Out.');
  }
  const econ = calculateCashEconomics(params.amount);
  const reqAmount = roundKsh(params.amount);
  const txId = makeId('csh');
  const ts = nowIso();
  const refCode = params.referenceCode.trim() || txId.toUpperCase();

  try {
    await runTransaction(db, async (tx) => {
      const userRef = doc(db, 'users', uid);
      const provRef = doc(db, 'funding_providers', provider.id);
      const [uSnap, pSnap] = await Promise.all([tx.get(userRef), tx.get(provRef)]);
      if (!uSnap.exists()) throw new Error('Account not found.');
      if (!pSnap.exists()) throw new Error('Selected Funding Provider not found.');
      const user = uSnap.data() as UserAccount;
      const liveProv = pSnap.data() as FundingProvider;

      if (liveProv.status !== 'APPROVED') {
        throw new Error('This Funding Provider is not currently active.');
      }

      if (params.type === 'CASH_IN') {
        // Reserve provider Collateral Balance upfront for Cash-In requests
        const col = getProviderCollateral(liveProv);
        if (new Decimal(col.available).lt(reqAmount)) {
          throw new Error(
            `Insufficient provider Collateral Balance. ${liveProv.businessName} currently has KSH ${col.available.toLocaleString()} available.`,
          );
        }
        tx.update(provRef, {
          collateralAvailable: roundKsh(new Decimal(col.available).minus(reqAmount)),
          collateralLocked: 0,
          collateralReserved: roundKsh(new Decimal(col.reserved).plus(reqAmount)),
          updatedAt: ts,
        });
      } else {
        // CASH_OUT: deduct from user wallet into Reserved Funds (Escrow); leave provider Collateral Balance untouched
        if (new Decimal(user.kshBalance).lt(reqAmount)) {
          throw new Error(`Insufficient KSH balance for Cash Out of KSH ${reqAmount.toLocaleString()}.`);
        }
        tx.update(userRef, {
          kshBalance: roundKsh(new Decimal(user.kshBalance).minus(reqAmount)),
          fundingEscrowTotal: roundKsh(new Decimal(user.fundingEscrowTotal || 0).plus(reqAmount)),
          updatedAt: ts,
        });
        tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
          ownerId: uid,
          counterpartyId: provider.id,
          counterpartyName: liveProv.businessName,
          type: 'CASHOUT_ESCROW_LOCKED',
          amount: reqAmount,
          fee: econ.totalFee,
          feeType: 'FUNDING_PLATFORM_FEE',
          netAmount: econ.netAmount,
          direction: 'DEBIT',
          reference: refCode,
          description: `Cash Out moved to Reserved Funds (Escrow) — net payout KSH ${econ.netAmount.toLocaleString()} to ${params.floatLinkEmail}`,
          status: 'LOCKED',
          createdAt: ts,
        });
      }

      tx.set(doc(db, 'cash_transactions', txId), {
        type: params.type,
        userId: uid,
        userName: user.fullName,
        providerId: provider.id,
        providerOwnerId: liveProv.userId,
        providerName: liveProv.businessName,
        amount: reqAmount,
        totalFee: econ.totalFee,
        platformFee: econ.platformFee,
        providerCommission: econ.providerCommission,
        netAmount: econ.netAmount,
        reservedAmount: params.type === 'CASH_IN' ? reqAmount : 0,
        floatLinkEmail: params.floatLinkEmail.trim().slice(0, 160),
        proofName: params.proofName.trim().slice(0, 200),
        referenceCode: refCode.slice(0, 100),
        status: 'WAITING_PROVIDER',
        reason: '',
        approvedAt: '',
        createdAt: ts,
        updatedAt: ts,
      });

      tx.set(doc(db, 'notifications', makeId('ntf')), {
        userId: liveProv.userId,
        title: `New ${params.type === 'CASH_IN' ? 'Cash In' : 'Cash Out'} Request`,
        body:
          params.type === 'CASH_IN'
            ? `${user.fullName} requested Cash In of KSH ${reqAmount.toLocaleString()}. KSH ${reqAmount.toLocaleString()} reserved from your Collateral Balance.`
            : `${user.fullName} requested Cash Out of KSH ${reqAmount.toLocaleString()}. Funds are held in the user’s Reserved Funds (Escrow) until you approve or reject.`,
        category: 'FUNDING',
        read: false,
        createdAt: ts,
      });
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Insufficient') ||
        err.message.includes('FloatLink') ||
        err.message.includes('not currently active'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'cash_transactions');
  }
}

export async function processCashRequestAtomic(
  actorUid: string,
  cashTx: CashTransaction,
  provider: FundingProvider,
  decision: 'COMPLETED' | 'REJECTED',
  reason: string,
): Promise<void> {
  if (decision === 'REJECTED' && !reason.trim()) {
    throw new Error('A reason is required when rejecting a Cash In / Cash Out request.');
  }
  const ts = nowIso();
  const refCode = cashTx.referenceCode || cashTx.id.toUpperCase();

  try {
    await runTransaction(db, async (tx) => {
      const cashRef = doc(db, 'cash_transactions', cashTx.id);
      const userRef = doc(db, 'users', cashTx.userId);
      const provRef = doc(db, 'funding_providers', provider.id);
      const isSelfRequest = provider.userId === cashTx.userId;
      const provUserRef = doc(db, 'users', provider.userId);

      const snaps = isSelfRequest
        ? await Promise.all([tx.get(cashRef), tx.get(userRef), tx.get(provRef)])
        : await Promise.all([tx.get(cashRef), tx.get(userRef), tx.get(provRef), tx.get(provUserRef)]);

      const [cSnap, uSnap, pSnap] = snaps;
      const puSnap = isSelfRequest ? uSnap : snaps[3];
      if (!cSnap.exists() || !uSnap.exists() || !pSnap.exists() || !puSnap?.exists()) {
        throw new Error('Records not found.');
      }

      const curCash = cSnap.data() as CashTransaction;
      if (curCash.status !== 'WAITING_PROVIDER') throw new Error('Request already processed.');

      const user = uSnap.data() as UserAccount;
      const prov = pSnap.data() as FundingProvider;
      const provUser = puSnap.data() as UserAccount;
      const col = getProviderCollateral(prov);
      const reservedAmt = roundKsh(new Decimal(curCash.reservedAmount || 0));
      const txAmount = roundKsh(new Decimal(curCash.amount));

      tx.update(cashRef, {
        status: decision,
        reason: reason.trim().slice(0, 500),
        approvedAt: decision === 'COMPLETED' ? ts : '',
        reservedAmount: 0,
        updatedAt: ts,
      });

      if (decision === 'COMPLETED') {
        if (curCash.type === 'CASH_IN') {
          // CASH_IN approved: deduct from reserved collateral (or available for legacy unreserved requests)
          const nextReserved = roundKsh(Decimal.max(0, new Decimal(col.reserved).minus(reservedAmt)));
          const unreservedShortfall = roundKsh(Decimal.max(0, new Decimal(txAmount).minus(reservedAmt)));
          if (unreservedShortfall > 0 && new Decimal(col.available).lt(unreservedShortfall)) {
            throw new Error(
              `Insufficient Collateral Balance to complete this request. Available: KSH ${col.available.toLocaleString()}.`,
            );
          }
          const nextAvailable = roundKsh(Decimal.max(0, new Decimal(col.available).minus(unreservedShortfall)));
          const nextLockedKsh = roundKsh(Decimal.max(0, new Decimal(provUser.lockedKsh || 0).minus(txAmount)));

          if (isSelfRequest) {
            tx.update(userRef, {
              kshBalance: roundKsh(new Decimal(user.kshBalance).plus(curCash.netAmount)),
              lockedKsh: nextLockedKsh,
              updatedAt: ts,
            });
          } else {
            tx.update(userRef, {
              kshBalance: roundKsh(new Decimal(user.kshBalance).plus(curCash.netAmount)),
              updatedAt: ts,
            });
            tx.update(provUserRef, {
              lockedKsh: nextLockedKsh,
              updatedAt: ts,
            });
          }
          tx.update(provRef, {
            collateralAvailable: nextAvailable,
            collateralLocked: 0,
            collateralReserved: nextReserved,
            floatLinkBalance: roundKsh(new Decimal(prov.floatLinkBalance || 0).plus(curCash.amount)),
            commissionTotal: roundKsh(new Decimal(prov.commissionTotal || 0).plus(curCash.providerCommission)),
            commissionAvailable: roundKsh(new Decimal(prov.commissionAvailable || 0).plus(curCash.providerCommission)),
            completedCount: (prov.completedCount || 0) + 1,
            updatedAt: ts,
          });
          tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
            ownerId: curCash.userId,
            counterpartyId: provider.id,
            counterpartyName: prov.businessName,
            type: 'CASH_IN_COMPLETED',
            amount: curCash.amount,
            fee: curCash.totalFee,
            feeType: 'FUNDING_PLATFORM_FEE',
            netAmount: curCash.netAmount,
            direction: 'CREDIT',
            reference: refCode,
            description: `Cash In approved (2% fee: 1% platform + 1% provider)`,
            status: 'COMPLETED',
            createdAt: ts,
          });
          tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
            ownerId: prov.userId,
            counterpartyId: curCash.userId,
            counterpartyName: curCash.userName || 'User',
            type: 'COLLATERAL_DEDUCTED_CASH_IN',
            amount: txAmount,
            fee: 0,
            feeType: '',
            netAmount: curCash.providerCommission,
            direction: 'DEBIT',
            reference: refCode,
            description: `Cash In approved for ${curCash.userName || 'user'} — KSH ${txAmount.toLocaleString()} deducted from Collateral Balance (+ KSH ${curCash.providerCommission.toLocaleString()} commission)`,
            status: 'COMPLETED',
            createdAt: ts,
          });
        } else {
          // CASH_OUT approved: release user's Reserved Funds (Escrow) and ADD to provider's Collateral Balance
          // (Also restore any premature reservedAmt left by legacy pending Cash-Out requests created prior to this fix.)
          const nextReserved = roundKsh(Decimal.max(0, new Decimal(col.reserved).minus(reservedAmt)));
          const nextAvailable = roundKsh(new Decimal(col.available).plus(reservedAmt).plus(txAmount));
          const nextLockedKsh = roundKsh(new Decimal(provUser.lockedKsh || 0).plus(reservedAmt).plus(txAmount));

          if (isSelfRequest) {
            tx.update(userRef, {
              fundingEscrowTotal: roundKsh(Decimal.max(0, new Decimal(user.fundingEscrowTotal || 0).minus(curCash.amount))),
              lockedKsh: nextLockedKsh,
              updatedAt: ts,
            });
          } else {
            tx.update(userRef, {
              fundingEscrowTotal: roundKsh(Decimal.max(0, new Decimal(user.fundingEscrowTotal || 0).minus(curCash.amount))),
              updatedAt: ts,
            });
            tx.update(provUserRef, {
              lockedKsh: nextLockedKsh,
              updatedAt: ts,
            });
          }
          tx.update(provRef, {
            collateralAvailable: nextAvailable,
            collateralLocked: 0,
            collateralReserved: nextReserved,
            floatKsh: roundKsh(new Decimal(prov.floatKsh || 0).plus(curCash.netAmount)),
            floatLinkBalance: roundKsh(Decimal.max(0, new Decimal(prov.floatLinkBalance || 0).minus(curCash.netAmount))),
            commissionTotal: roundKsh(new Decimal(prov.commissionTotal || 0).plus(curCash.providerCommission)),
            commissionAvailable: roundKsh(new Decimal(prov.commissionAvailable || 0).plus(curCash.providerCommission)),
            completedCount: (prov.completedCount || 0) + 1,
            updatedAt: ts,
          });
          tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
            ownerId: curCash.userId,
            counterpartyId: provider.id,
            counterpartyName: prov.businessName,
            type: 'CASH_OUT_COMPLETED',
            amount: curCash.amount,
            fee: curCash.totalFee,
            feeType: 'FUNDING_PLATFORM_FEE',
            netAmount: curCash.netAmount,
            direction: 'DEBIT',
            reference: refCode,
            description: `Cash Out approved — KSH ${curCash.netAmount.toLocaleString()} sent to ${curCash.floatLinkEmail}`,
            status: 'COMPLETED',
            createdAt: ts,
          });
          tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
            ownerId: prov.userId,
            counterpartyId: curCash.userId,
            counterpartyName: curCash.userName || 'User',
            type: 'COLLATERAL_ADDED_CASH_OUT',
            amount: txAmount,
            fee: 0,
            feeType: '',
            netAmount: txAmount,
            direction: 'CREDIT',
            reference: refCode,
            description: `Cash Out approved for ${curCash.userName || 'user'} — KSH ${txAmount.toLocaleString()} added to Collateral Balance (+ KSH ${curCash.providerCommission.toLocaleString()} commission)`,
            status: 'COMPLETED',
            createdAt: ts,
          });
        }

        tx.set(doc(db, 'revenue_transactions', makeId('rev')), {
          feeType: 'FUNDING_PLATFORM_FEE',
          amountKsh: curCash.platformFee,
          creditsCount: 0,
          reference: refCode,
          sourceUserId: actorUid,
          withdrawn: false,
          createdAt: ts,
        });

        tx.set(doc(db, 'explorer_records', makeId('exp')), {
          txId: refCode,
          type: `${curCash.type}_COMPLETED`,
          reference: refCode,
          senderLabel: curCash.type === 'CASH_IN' ? prov.businessName : curCash.userName,
          recipientLabel: curCash.type === 'CASH_IN' ? curCash.userName : curCash.floatLinkEmail,
          amount: curCash.netAmount,
          fee: curCash.totalFee,
          feeType: 'FUNDING_PLATFORM_FEE',
          currency: 'KSH',
          status: 'COMPLETED',
          createdBy: actorUid,
          createdAt: ts,
        });

        tx.set(doc(db, 'notifications', makeId('ntf')), {
          userId: curCash.userId,
          title: `${curCash.type === 'CASH_IN' ? 'Cash In' : 'Cash Out'} Completed`,
          body: `Your ${curCash.type === 'CASH_IN' ? 'Cash In' : 'Cash Out'} of KSH ${curCash.amount.toLocaleString()} was approved. Net: KSH ${curCash.netAmount.toLocaleString()}.`,
          category: 'FUNDING',
          read: false,
          createdAt: ts,
        });
      } else {
        // Rejected:
        // - For CASH_IN (or legacy CASH_OUT with reservedAmount > 0), release reserved collateral back to provider.
        // - For new CASH_OUT (reservedAmount === 0), provider Collateral Balance remains completely unchanged.
        if (reservedAmt > 0) {
          tx.update(provRef, {
            collateralAvailable: roundKsh(new Decimal(col.available).plus(reservedAmt)),
            collateralLocked: 0,
            collateralReserved: roundKsh(Decimal.max(0, new Decimal(col.reserved).minus(reservedAmt))),
            updatedAt: ts,
          });
          tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
            ownerId: prov.userId,
            counterpartyId: curCash.userId,
            counterpartyName: curCash.userName || 'User',
            type: 'COLLATERAL_RELEASED',
            amount: reservedAmt,
            fee: 0,
            feeType: '',
            netAmount: reservedAmt,
            direction: 'CREDIT',
            reference: refCode,
            description: `${curCash.type === 'CASH_IN' ? 'Cash In' : 'Cash Out'} rejected — KSH ${reservedAmt.toLocaleString()} released back to Collateral Balance`,
            status: 'RELEASED',
            createdAt: ts,
          });
        }
        if (curCash.type === 'CASH_OUT') {
          tx.update(userRef, {
            kshBalance: roundKsh(new Decimal(user.kshBalance).plus(curCash.amount)),
            fundingEscrowTotal: roundKsh(Decimal.max(0, new Decimal(user.fundingEscrowTotal || 0).minus(curCash.amount))),
            updatedAt: ts,
          });
          tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
            ownerId: curCash.userId,
            counterpartyId: provider.id,
            counterpartyName: prov.businessName,
            type: 'CASH_OUT_REFUNDED',
            amount: curCash.amount,
            fee: 0,
            feeType: '',
            netAmount: curCash.amount,
            direction: 'CREDIT',
            reference: refCode,
            description: `Cash Out rejected & refunded: ${reason.slice(0, 120)}`,
            status: 'REFUNDED',
            createdAt: ts,
          });
        }
        tx.set(doc(db, 'notifications', makeId('ntf')), {
          userId: curCash.userId,
          title: `${curCash.type === 'CASH_IN' ? 'Cash In' : 'Cash Out'} Rejected`,
          body: `Reason: ${reason.slice(0, 200)}`,
          category: 'FUNDING',
          read: false,
          createdAt: ts,
        });
      }
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('reason') ||
        err.message.includes('Insufficient') ||
        err.message.includes('already processed'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `cash_transactions/${cashTx.id}`);
  }
}

// Ad Manager & Promoted Jobs (KSh 200 / 40 credits per 1,000 impressions)
export async function createAdCampaignAtomic(
  uid: string,
  job: Job,
  budgetCredits: number,
  durationDays: number,
  targetAudience: string,
): Promise<void> {
  const credits = Math.floor(budgetCredits);
  if (credits < 40) throw new Error('Minimum campaign budget is 40 credits (1,000 impressions).');
  const campId = makeId('adm');
  const ts = nowIso();
  const expiry = new Date(Date.now() + durationDays * 86400_000).toISOString();
  const impressionsTarget = credits * AD_IMPRESSIONS_PER_CREDIT;

  try {
    await runTransaction(db, async (tx) => {
      const creditRef = doc(db, 'credit_wallets', uid);
      const userRef = doc(db, 'users', uid);
      const [cSnap, uSnap] = await Promise.all([tx.get(creditRef), tx.get(userRef)]);
      if (!cSnap.exists() || !uSnap.exists()) throw new Error('Account not initialized.');
      const cw = cSnap.data() as CreditWallet;
      const user = uSnap.data() as UserAccount;
      if (cw.availableCredits < credits) {
        throw new Error(`Insufficient credits. You need ${credits} credits to launch this campaign.`);
      }

      tx.update(creditRef, {
        availableCredits: roundKsh(new Decimal(cw.availableCredits).minus(credits)),
        adLockedCredits: roundKsh(new Decimal(cw.adLockedCredits || 0).plus(credits)),
        totalUsed: roundKsh(new Decimal(cw.totalUsed).plus(credits)),
        totalUsedAds: roundKsh(new Decimal(cw.totalUsedAds || 0).plus(credits)),
        updatedAt: ts,
      });

      tx.set(doc(db, 'ad_campaigns', campId), {
        jobId: job.id,
        jobTitle: job.title,
        employerId: uid,
        employerName: user.fullName,
        targetAudience: targetAudience.trim().slice(0, 160) || 'All Kenyan seekers',
        budgetCredits: credits,
        spentCredits: 0,
        remainingCredits: credits,
        impressionsTarget,
        impressionsReceived: 0,
        clicks: 0,
        applications: 0,
        durationDays,
        startDate: ts,
        expiryDate: expiry,
        refundedCredits: 0,
        status: 'ACTIVE',
        createdAt: ts,
        updatedAt: ts,
      });

      tx.update(doc(db, 'jobs', job.id), {
        isPromoted: true,
        promotionScore: credits,
        promotionExpiry: expiry,
        updatedAt: ts,
      });

      tx.set(doc(db, 'credit_transactions', makeId('cr')), {
        userId: uid,
        transactionType: 'AD_CAMPAIGN_FUNDING',
        amount: -credits,
        valueKsh: -(credits * CREDIT_VALUE_KSH),
        status: 'COMPLETED',
        reference: campId.toUpperCase(),
        createdAt: ts,
      });

      tx.set(doc(db, 'revenue_transactions', makeId('rev')), {
        feeType: 'AD_REVENUE',
        amountKsh: 0, // Credit sales already counted once as CREDIT_SALES to avoid double counting!
        creditsCount: credits,
        reference: campId.toUpperCase(),
        sourceUserId: uid,
        withdrawn: false,
        createdAt: ts,
      });
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('credits') || err.message.includes('Minimum'))) throw err;
    handleFirestoreError(err, OperationType.WRITE, 'ad_campaigns');
  }
}

export async function extendAdCampaignAtomic(
  uid: string,
  campaign: AdCampaign,
  addCredits: number,
): Promise<void> {
  const extra = Math.floor(addCredits);
  if (extra <= 0) throw new Error('Enter credits to add.');
  const ts = nowIso();
  try {
    await runTransaction(db, async (tx) => {
      const cRef = doc(db, 'credit_wallets', uid);
      const campRef = doc(db, 'ad_campaigns', campaign.id);
      const [cSnap, campSnap] = await Promise.all([tx.get(cRef), tx.get(campRef)]);
      if (!cSnap.exists() || !campSnap.exists()) throw new Error('Records not found.');
      const cw = cSnap.data() as CreditWallet;
      const camp = campSnap.data() as AdCampaign;
      if (cw.availableCredits < extra) throw new Error('Insufficient credits.');

      const newBudget = roundKsh(new Decimal(camp.budgetCredits).plus(extra));
      const newRemaining = roundKsh(new Decimal(camp.remainingCredits).plus(extra));
      const newTarget = camp.impressionsTarget + extra * AD_IMPRESSIONS_PER_CREDIT;

      tx.update(cRef, {
        availableCredits: roundKsh(new Decimal(cw.availableCredits).minus(extra)),
        adLockedCredits: roundKsh(new Decimal(cw.adLockedCredits || 0).plus(extra)),
        totalUsed: roundKsh(new Decimal(cw.totalUsed).plus(extra)),
        totalUsedAds: roundKsh(new Decimal(cw.totalUsedAds || 0).plus(extra)),
        updatedAt: ts,
      });
      tx.update(campRef, {
        budgetCredits: newBudget,
        remainingCredits: newRemaining,
        impressionsTarget: newTarget,
        status: 'ACTIVE',
        updatedAt: ts,
      });
      tx.update(doc(db, 'jobs', camp.jobId), { isPromoted: true, promotionScore: newRemaining, updatedAt: ts });
      tx.set(doc(db, 'credit_transactions', makeId('cr')), {
        userId: uid,
        transactionType: 'CAMPAIGN_EXTENSION',
        amount: -extra,
        valueKsh: -(extra * CREDIT_VALUE_KSH),
        status: 'COMPLETED',
        reference: campaign.id.toUpperCase(),
        createdAt: ts,
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `ad_campaigns/${campaign.id}`);
  }
}

export async function refundAdCampaignAtomic(uid: string, campaign: AdCampaign): Promise<void> {
  if (campaign.remainingCredits <= 0) throw new Error('No unused credits left to refund.');
  const ts = nowIso();
  try {
    await runTransaction(db, async (tx) => {
      const cRef = doc(db, 'credit_wallets', uid);
      const campRef = doc(db, 'ad_campaigns', campaign.id);
      const [cSnap, campSnap] = await Promise.all([tx.get(cRef), tx.get(campRef)]);
      if (!cSnap.exists() || !campSnap.exists()) throw new Error('Records missing.');
      const cw = cSnap.data() as CreditWallet;
      const camp = campSnap.data() as AdCampaign;
      const refund = roundKsh(camp.remainingCredits);
      if (refund <= 0) throw new Error('No remaining credits to refund.');

      tx.update(cRef, {
        availableCredits: roundKsh(new Decimal(cw.availableCredits).plus(refund)),
        adLockedCredits: roundKsh(Decimal.max(0, new Decimal(cw.adLockedCredits || 0).minus(refund))),
        updatedAt: ts,
      });
      tx.update(campRef, {
        remainingCredits: 0,
        refundedCredits: roundKsh(new Decimal(camp.refundedCredits || 0).plus(refund)),
        status: 'REFUNDED',
        updatedAt: ts,
      });
      tx.update(doc(db, 'jobs', camp.jobId), { isPromoted: false, promotionScore: 0, updatedAt: ts });
      tx.set(doc(db, 'credit_transactions', makeId('cr')), {
        userId: uid,
        transactionType: 'AD_CREDIT_REFUND',
        amount: refund,
        valueKsh: refund * CREDIT_VALUE_KSH,
        status: 'COMPLETED',
        reference: campaign.id.toUpperCase(),
        createdAt: ts,
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `ad_campaigns/${campaign.id}`);
  }
}

export async function recordAdEngagement(campaign: AdCampaign, impressionsDelta: number, click = false): Promise<void> {
  if (campaign.status !== 'ACTIVE') return;
  const cost = roundKsh(new Decimal(impressionsDelta).mul(0.04));
  const actualCost = Math.min(cost, campaign.remainingCredits);
  const nextRem = roundKsh(Decimal.max(0, new Decimal(campaign.remainingCredits).minus(actualCost)));
  const nextSpent = roundKsh(new Decimal(campaign.spentCredits).plus(actualCost));
  const nextImp = campaign.impressionsReceived + impressionsDelta;
  const finished = nextRem <= 0 || nextImp >= campaign.impressionsTarget;
  const ts = nowIso();
  try {
    await updateDoc(doc(db, 'ad_campaigns', campaign.id), {
      impressionsReceived: nextImp,
      clicks: (campaign.clicks || 0) + (click ? 1 : 0),
      spentCredits: nextSpent,
      remainingCredits: nextRem,
      status: finished ? 'EXPIRED' : 'ACTIVE',
      updatedAt: ts,
    });
    if (finished) {
      await updateDoc(doc(db, 'jobs', campaign.jobId), {
        isPromoted: false,
        promotionScore: 0,
        updatedAt: ts,
      });
    }
  } catch (err) {
    console.warn('Ad tracking skipped:', err);
  }
}

// Disputes
export async function openDisputeAtomic(
  user: UserAccount,
  params: {
    scope: 'JOB' | 'CASH';
    targetId: string;
    jobId?: string;
    creatorId?: string;
    workerId?: string;
    providerOwnerId?: string;
    amount: number;
    reason: string;
  },
): Promise<void> {
  if (!params.reason.trim()) throw new Error('Describe the reason for opening a dispute.');
  const ts = nowIso();
  const dispId = makeId('dsp');
  try {
    await runTransaction(db, async (tx) => {
      tx.set(doc(db, 'disputes', dispId), {
        scope: params.scope,
        targetId: params.targetId,
        jobId: params.jobId || '',
        openedBy: user.uid,
        openedByName: user.fullName,
        creatorId: params.creatorId || '',
        workerId: params.workerId || '',
        providerOwnerId: params.providerOwnerId || '',
        amount: roundKsh(params.amount),
        reason: params.reason.trim().slice(0, 1500),
        resolutionNote: '',
        resolutionType: 'NONE',
        status: 'OPEN',
        createdAt: ts,
        updatedAt: ts,
      });
      if (params.scope === 'JOB') {
        tx.update(doc(db, 'job_escrow_allocations', params.targetId), {
          status: 'DISPUTED',
          updatedAt: ts,
        });
      } else {
        tx.update(doc(db, 'cash_transactions', params.targetId), {
          status: 'DISPUTED',
          reason: params.reason.trim().slice(0, 400),
          updatedAt: ts,
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'disputes');
  }
}

export async function resolveDisputeAtomic(
  adminUid: string,
  dispute: Dispute,
  resolutionType: 'RELEASE_TO_WORKER' | 'REFUND_CREATOR',
  note: string,
): Promise<void> {
  const ts = nowIso();
  const refCode = makeId('dr').toUpperCase();
  try {
    await runTransaction(db, async (tx) => {
      tx.update(doc(db, 'disputes', dispute.id), {
        status: 'RESOLVED',
        resolutionType,
        resolutionNote: note.trim().slice(0, 1000),
        updatedAt: ts,
      });

      if (dispute.scope === 'JOB' && dispute.workerId && dispute.creatorId) {
        const fee = roundKsh(new Decimal(dispute.amount).mul(JOB_COMPLETION_FEE_RATE));
        const net = roundKsh(new Decimal(dispute.amount).minus(fee));
        const recipientUid = resolutionType === 'RELEASE_TO_WORKER' ? dispute.workerId : dispute.creatorId;
        const recipientRef = doc(db, 'users', recipientUid);
        const recSnap = await tx.get(recipientRef);
        if (recSnap.exists()) {
          const rec = recSnap.data() as UserAccount;
          const creditAmt = resolutionType === 'RELEASE_TO_WORKER' ? net : dispute.amount;
          tx.update(recipientRef, {
            kshBalance: roundKsh(new Decimal(rec.kshBalance).plus(creditAmt)),
            updatedAt: ts,
          });
          if (resolutionType === 'RELEASE_TO_WORKER') {
            tx.set(doc(db, 'revenue_transactions', makeId('rev')), {
              feeType: 'JOB_COMPLETION_FEE',
              amountKsh: fee,
              creditsCount: 0,
              reference: refCode,
              sourceUserId: adminUid,
              withdrawn: false,
              createdAt: ts,
            });
          }
          tx.set(doc(db, 'notifications', makeId('ntf')), {
            userId: recipientUid,
            title: 'Dispute Resolved',
            body: `Admin resolved dispute ${dispute.id.slice(0, 8)}. KSH ${creditAmt.toLocaleString()} credited.`,
            category: 'DISPUTE',
            read: false,
            createdAt: ts,
          });
        }
        tx.update(doc(db, 'job_escrow_allocations', dispute.targetId), {
          status: resolutionType === 'RELEASE_TO_WORKER' ? 'RELEASED' : 'REFUNDED',
          updatedAt: ts,
        });
      }

      tx.set(doc(db, 'explorer_records', makeId('exp')), {
        txId: refCode,
        type: `DISPUTE_${resolutionType}`,
        reference: dispute.id.toUpperCase(),
        senderLabel: 'Escrow Vault',
        recipientLabel: resolutionType === 'RELEASE_TO_WORKER' ? 'Worker' : 'Creator',
        amount: dispute.amount,
        fee: 0,
        feeType: '',
        currency: 'KSH',
        status: 'RESOLVED',
        createdBy: adminUid,
        createdAt: ts,
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `disputes/${dispute.id}`);
  }
}

// Admin KSH Supply Release / Burn (strictly capped at 1 trillion KSH)
export async function adminSupplyActionAtomic(
  adminUid: string,
  action: 'SUPPLY_RELEASE' | 'KSH_BURN',
  amount: number,
  reason: string,
): Promise<void> {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Amount must be greater than zero.');
  if (!reason.trim()) throw new Error('Provide an authorization reason.');
  const ts = nowIso();
  const refCode = makeId('sup').toUpperCase();

  try {
    await runTransaction(db, async (tx) => {
      const stateRef = doc(db, 'platform_state', 'global');
      const adminRef = doc(db, 'users', adminUid);
      const [sSnap, aSnap] = await Promise.all([tx.get(stateRef), tx.get(adminRef)]);
      if (!aSnap.exists()) throw new Error('Admin user missing.');

      const cur: PlatformPublicState = sSnap.exists()
        ? (sSnap.data() as PlatformPublicState)
        : {
            maxSupply: MAX_KSH_SUPPLY,
            currentSupply: 0,
            circulatingSupply: 0,
            lockedSupply: 0,
            escrowSupply: 0,
            treasurySupply: 0,
            reserveSupply: MAX_KSH_SUPPLY,
            burnedSupply: 0,
            totalCreditsIssued: 0,
            totalCreditsPurchased: 0,
            totalCreditsUsedApplications: 0,
            totalCreditsUsedPosting: 0,
            totalCreditsUsedAds: 0,
            totalCreditsReturned: 0,
            updatedAt: ts,
          };

      const adminUser = aSnap.data() as UserAccount;
      let nextSupply = cur.currentSupply;
      let nextBurned = cur.burnedSupply;
      let nextCirc = cur.circulatingSupply;
      let nextReserve = cur.reserveSupply;

      if (action === 'SUPPLY_RELEASE') {
        const candidate = new Decimal(cur.currentSupply).plus(amount);
        if (candidate.gt(MAX_KSH_SUPPLY)) {
          throw new Error('Supply release denied: would exceed the KSH 1 trillion maximum supply cap.');
        }
        nextSupply = roundKsh(candidate);
        nextCirc = roundKsh(new Decimal(cur.circulatingSupply).plus(amount));
        nextReserve = roundKsh(Decimal.max(0, new Decimal(MAX_KSH_SUPPLY).minus(nextSupply)));
        tx.update(adminRef, {
          kshBalance: roundKsh(new Decimal(adminUser.kshBalance).plus(amount)),
          updatedAt: ts,
        });
      } else {
        if (new Decimal(adminUser.kshBalance).lt(amount)) {
          throw new Error('Admin wallet balance is lower than the requested burn amount.');
        }
        nextSupply = roundKsh(Decimal.max(0, new Decimal(cur.currentSupply).minus(amount)));
        nextBurned = roundKsh(new Decimal(cur.burnedSupply).plus(amount));
        nextCirc = roundKsh(Decimal.max(0, new Decimal(cur.circulatingSupply).minus(amount)));
        nextReserve = roundKsh(Decimal.max(0, new Decimal(MAX_KSH_SUPPLY).minus(nextSupply)));
        tx.update(adminRef, {
          kshBalance: roundKsh(new Decimal(adminUser.kshBalance).minus(amount)),
          updatedAt: ts,
        });
      }

      tx.set(stateRef, {
        ...cur,
        maxSupply: MAX_KSH_SUPPLY,
        currentSupply: nextSupply,
        circulatingSupply: nextCirc,
        reserveSupply: nextReserve,
        burnedSupply: nextBurned,
        updatedAt: ts,
      });

      tx.set(doc(db, 'supply_records', makeId('sr')), {
        action,
        amount: roundKsh(amount),
        previousSupply: cur.currentSupply,
        newSupply: nextSupply,
        reason: reason.trim().slice(0, 400),
        adminId: adminUid,
        createdAt: ts,
      });

      tx.set(doc(db, 'explorer_records', makeId('exp')), {
        txId: refCode,
        type: action,
        reference: refCode,
        senderLabel: action === 'SUPPLY_RELEASE' ? 'KSH Supply Reserve' : 'Admin Wallet',
        recipientLabel: action === 'SUPPLY_RELEASE' ? 'Admin Wallet' : 'Burn Ledger',
        amount: roundKsh(amount),
        fee: 0,
        feeType: '',
        currency: 'KSH',
        status: 'COMPLETED',
        createdBy: adminUid,
        createdAt: ts,
      });
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('trillion') || err.message.includes('balance'))) throw err;
    handleFirestoreError(err, OperationType.WRITE, 'supply_records');
  }
}

// Admin withdraws accumulated unwithdrawn revenue into Admin Wallet
export async function adminWithdrawRevenueAtomic(
  adminUid: string,
  unwithdrawn: RevenueTransaction[],
  feeTypeFilter: FeeType | 'ALL',
): Promise<number> {
  const targets = unwithdrawn.filter(
    (r) => !r.withdrawn && r.amountKsh > 0 && (feeTypeFilter === 'ALL' || r.feeType === feeTypeFilter),
  );
  if (targets.length === 0) throw new Error('No unwithdrawn KSH revenue available for this source.');
  const total = targets.reduce((s, r) => roundKsh(new Decimal(s).plus(r.amountKsh)), 0);
  const ts = nowIso();
  const refCode = makeId('rwd').toUpperCase();

  try {
    const batch = writeBatch(db);
    targets.slice(0, 40).forEach((t) => {
      batch.update(doc(db, 'revenue_transactions', t.id), { withdrawn: true });
    });
    const adminRef = doc(db, 'users', adminUid);
    const adminSnap = await getDoc(adminRef);
    const adminCur = adminSnap.exists() ? (adminSnap.data() as UserAccount).kshBalance : 0;
    batch.update(adminRef, {
      kshBalance: roundKsh(new Decimal(adminCur).plus(total)),
      updatedAt: ts,
    });
    batch.set(doc(db, 'wallet_transactions', makeId('wtx')), {
      ownerId: adminUid,
      counterpartyId: 'PLATFORM_REVENUE',
      counterpartyName: `Platform Revenue (${feeTypeFilter})`,
      type: 'REVENUE_WITHDRAWAL',
      amount: total,
      fee: 0,
      feeType: feeTypeFilter === 'ALL' ? 'MIXED' : feeTypeFilter,
      netAmount: total,
      direction: 'CREDIT',
      reference: refCode,
      description: `Withdrew ${targets.length} revenue records (${feeTypeFilter}) to Admin wallet`,
      status: 'COMPLETED',
      createdAt: ts,
    });
    batch.set(doc(db, 'explorer_records', makeId('exp')), {
      txId: refCode,
      type: 'REVENUE_WITHDRAWAL',
      reference: refCode,
      senderLabel: 'Platform Revenue',
      recipientLabel: 'Admin Wallet',
      amount: total,
      fee: 0,
      feeType: '',
      currency: 'KSH',
      status: 'COMPLETED',
      createdBy: adminUid,
      createdAt: ts,
    });
    await batch.commit();
    return total;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'revenue_transactions');
  }
}

export async function sendPrivateMessage(
  sender: UserAccount,
  recipientUid: string,
  body: string,
): Promise<void> {
  if (!body.trim()) return;
  const participants = [sender.uid, recipientUid].sort();
  const conversationId = participants.join('__');
  const ts = nowIso();
  try {
    await setDoc(doc(db, 'messages', makeId('msg')), {
      conversationId,
      participants,
      senderId: sender.uid,
      senderName: sender.fullName,
      body: body.trim().slice(0, 2000),
      createdAt: ts,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'messages');
  }
}

export async function markNotificationRead(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', id), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
  }
}

// Exact signatures of launch/testing demo jobs created by the removed bootstrap helper
const LAUNCH_DEMO_JOB_SIGNATURES: ReadonlyArray<{ title: string; description: string }> = [
  {
    title: 'Swahili Podcast Voice-Over Narration',
    description:
      'Record a crisp 3-minute Swahili narration from the provided script and upload the WAV or MP3 deliverable directly via the audio uploader.',
  },
  {
    title: 'Responsive Landing Page for Nairobi Logistics Brand',
    description:
      'Build a clean mobile-first React landing page featuring shipment tracking form, regional rates table, and accessible navigation.',
  },
  {
    title: 'Westlands Document & Parcel Delivery Run',
    description:
      'Complete 3 scheduled office document deliveries across Westlands and Upper Hill. Submit signed delivery confirmation photos.',
  },
  {
    title: 'Short Product Reels & Brand Content Creation',
    description:
      'Produce 2 authentic 30-second vertical reels showcasing artisanal coffee packaging for our official brand page. No spam or fake engagement.',
  },
];

export function isLaunchDemoJob(job: Pick<Job, 'title' | 'description'>): boolean {
  const title = (job.title || '').trim();
  const description = (job.description || '').trim();
  return LAUNCH_DEMO_JOB_SIGNATURES.some(
    (sig) => sig.title === title && sig.description === description,
  );
}

export async function countLaunchDemoJobs(): Promise<number> {
  const snap = await getDocs(query(collection(db, 'jobs'), limit(100)));
  return snap.docs.filter((d) => isLaunchDemoJob(d.data() as Pick<Job, 'title' | 'description'>))
    .length;
}

export async function deleteLaunchDemoJobs(): Promise<{
  jobsDeleted: number;
  relatedDocsDeleted: number;
}> {
  try {
    const snap = await getDocs(query(collection(db, 'jobs'), limit(100)));
    const demoDocs = snap.docs.filter((d) =>
      isLaunchDemoJob(d.data() as Pick<Job, 'title' | 'description'>),
    );
    if (demoDocs.length === 0) {
      return { jobsDeleted: 0, relatedDocsDeleted: 0 };
    }

    const refsToDelete = demoDocs.map((d) => d.ref);
    let relatedDocsDeleted = 0;

    const relatedCollections = [
      'job_escrows',
      'job_escrow_allocations',
      'job_applications',
      'job_deliverables',
      'ad_campaigns',
    ] as const;

    for (const demoDoc of demoDocs) {
      const results = await Promise.all(
        relatedCollections.map((colName) =>
          getDocs(query(collection(db, colName), where('jobId', '==', demoDoc.id), limit(100))),
        ),
      );
      for (const relSnap of results) {
        for (const docSnap of relSnap.docs) {
          refsToDelete.push(docSnap.ref);
          relatedDocsDeleted += 1;
        }
      }
    }

    // Commit in Firestore-safe batches of up to 400 deletes
    for (let i = 0; i < refsToDelete.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of refsToDelete.slice(i, i + 400)) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    return { jobsDeleted: demoDocs.length, relatedDocsDeleted };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'jobs');
  }
}

export async function syncJobCategoriesCatalog(): Promise<number> {
  try {
    const ts = nowIso();
    const batch = writeBatch(db);
    for (const cat of JOB_CATEGORIES) {
      const ref = doc(db, 'job_categories', cat.id);
      const record: JobCategoryRecord = {
        id: cat.id,
        category: cat.name,
        group: cat.defaultWorkMode,
        subcategories: cat.subcategories.map((s) => s.name),
        defaultWorkMode: cat.defaultWorkMode,
        defaultLocationType: cat.defaultLocationType,
        updatedAt: ts,
      };
      batch.set(ref, record, { merge: true });
    }
    await batch.commit();
    return JOB_CATEGORIES.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'job_categories');
  }
}

export async function syncAiCatalogToFirestore(): Promise<{
  categoriesSynced: number;
  skillsSynced: number;
}> {
  try {
    const ts = nowIso();
    const batch = writeBatch(db);
    for (const sub of AI_SUBCATEGORIES) {
      const catRec: AiCategoryRecord = {
        id: sub.id,
        name: sub.name,
        description: sub.description,
        icon: sub.icon,
        status: 'ACTIVE',
        jobsList: [...sub.jobs],
        defaultTools: [...sub.tools],
        defaultSkills: [...sub.skills],
        created_at: ts,
      };
      batch.set(doc(db, 'ai_categories', sub.id), catRec, { merge: true });
    }
    for (const skillName of AI_WORKER_SKILLS) {
      const slug = skillName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 48);
      const skillId = `skill_${slug}`;
      const matchedSub =
        AI_SUBCATEGORIES.find((s) =>
          [...s.skills, ...s.tools].some((item) => item.toLowerCase() === skillName.toLowerCase()),
        ) || AI_SUBCATEGORIES[0];
      const skillRec: AiSkillRecord = {
        id: skillId,
        category_id: matchedSub.id,
        skill_name: skillName,
        tool_name: AI_TOOLS_CATALOG.includes(skillName as (typeof AI_TOOLS_CATALOG)[number])
          ? skillName
          : matchedSub.tools[0] || skillName,
      };
      batch.set(doc(db, 'ai_skills', skillId), skillRec, { merge: true });
    }
    await batch.commit();
    return {
      categoriesSynced: AI_SUBCATEGORIES.length,
      skillsSynced: AI_WORKER_SKILLS.length,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'ai_categories');
  }
}

export async function saveAiWorkerProfileAtomic(
  user: UserAccount,
  payload: {
    headline: string;
    bio: string;
    ai_skills: string[];
    ai_tools: string[];
    ai_experience_level: AiDifficultyLevel;
    location: string;
    availability: 'AVAILABLE' | 'BUSY' | 'UNAVAILABLE';
    hourly_rate_ksh: number;
  },
): Promise<AiWorkerProfile> {
  const ts = nowIso();
  const cleanSkills = Array.from(new Set(payload.ai_skills.map((s) => s.trim()).filter(Boolean))).slice(0, 25);
  const cleanTools = Array.from(new Set(payload.ai_tools.map((s) => s.trim()).filter(Boolean))).slice(0, 25);
  const profileRef = doc(db, 'ai_worker_profiles', user.uid);
  const userRef = doc(db, 'users', user.uid);

  try {
    const [existingProfSnap, portSnap] = await Promise.all([
      getDoc(profileRef),
      getDocs(query(collection(db, 'ai_portfolios'), where('worker_id', '==', user.uid), limit(50))),
    ]);
    const existingProf = existingProfSnap.exists() ? (existingProfSnap.data() as AiWorkerProfile) : null;

    const record: AiWorkerProfile = {
      worker_id: user.uid,
      display_name: user.fullName,
      username: user.username,
      headline: payload.headline.trim().slice(0, 160),
      bio: payload.bio.trim().slice(0, 1000),
      ai_skills: cleanSkills,
      ai_tools: cleanTools,
      ai_experience_level: payload.ai_experience_level,
      badge_level: (user.aiBadgeLevel || existingProf?.badge_level || 'NONE') as AiWorkerProfile['badge_level'],
      location: (payload.location || user.location || 'Remote (Kenya)').trim().slice(0, 100),
      availability: payload.availability,
      hourly_rate_ksh: Math.max(0, roundKsh(payload.hourly_rate_ksh || 0)),
      rating: user.rating ?? existingProf?.rating ?? 5,
      jobs_completed: user.jobsCompleted ?? existingProf?.jobs_completed ?? 0,
      previous_ai_projects: existingProf?.previous_ai_projects ?? (user.jobsCompleted || 0),
      portfolio_count: portSnap.size,
      is_featured: Boolean(user.isFeaturedAiPro || existingProf?.is_featured),
      ...(existingProf?.featured_until ? { featured_until: existingProf.featured_until } : {}),
      updated_at: ts,
    };

    const batch = writeBatch(db);
    batch.set(profileRef, record, { merge: true });
    batch.update(userRef, {
      aiExperienceLevel: payload.ai_experience_level,
      skills: Array.from(new Set([...(user.skills || []), ...cleanSkills])).slice(0, 25),
      location: record.location,
      updatedAt: ts,
    });

    // Keep worker_ai_skills collection synchronized for normalized skill queries
    for (const sk of cleanSkills.slice(0, 21)) {
      const slug = sk.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32);
      const recId = `wsk_${user.uid.slice(0, 16)}_${slug}`.slice(0, 80);
      const workerSkill: WorkerAiSkillRecord = {
        id: recId,
        worker_id: user.uid,
        skill_id: `skill_${slug}`,
        skill_name: sk.slice(0, 80),
        experience_level: payload.ai_experience_level,
        verification_status: record.badge_level !== 'NONE' ? 'VERIFIED' : 'SELF_REPORTED',
        updated_at: ts,
      };
      batch.set(doc(db, 'worker_ai_skills', recId), workerSkill, { merge: true });
    }

    await batch.commit();
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'ai_worker_profiles');
  }
}

export async function addAiPortfolioItem(
  user: UserAccount,
  payload: {
    title: string;
    description: string;
    category: string;
    completion_date: string;
    file_url: string;
    file_type: AiPortfolioItem['file_type'];
    tools_used: string[];
    external_url?: string;
    attachment?: UnifiedAttachment;
  },
): Promise<AiPortfolioItem> {
  const ts = nowIso();
  const id = makeId('aip');
  const resolvedFileUrl = (payload.attachment?.fileUrl || payload.file_url || payload.external_url || '').trim().slice(0, 2000);
  if (!resolvedFileUrl) {
    throw new Error('Please upload a project file or provide a demo/repository URL.');
  }

  const item: AiPortfolioItem = {
    id,
    worker_id: user.uid,
    worker_name: user.fullName,
    title: payload.title.trim().slice(0, 140),
    description: payload.description.trim().slice(0, 2000),
    category: payload.category.trim().slice(0, 80),
    completion_date: (payload.completion_date || ts.slice(0, 10)).slice(0, 40),
    file_url: resolvedFileUrl,
    file_type: payload.file_type,
    tools_used: Array.from(new Set(payload.tools_used.map((t) => t.trim()).filter(Boolean))).slice(0, 15),
    ...(payload.external_url?.trim() ? { external_url: payload.external_url.trim().slice(0, 1000) } : {}),
    ...(payload.attachment ? { attachment: sanitizeAttachments([payload.attachment])[0] } : {}),
    created_at: ts,
  };

  try {
    await setDoc(doc(db, 'ai_portfolios', id), item);
    const profRef = doc(db, 'ai_worker_profiles', user.uid);
    const profSnap = await getDoc(profRef);
    if (profSnap.exists()) {
      await updateDoc(profRef, {
        portfolio_count: increment(1),
        updated_at: ts,
      });
    }
    return item;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'ai_portfolios');
  }
}

export async function deleteAiPortfolioItem(userUid: string, itemId: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'ai_portfolios', itemId));
    const profRef = doc(db, 'ai_worker_profiles', userUid);
    const profSnap = await getDoc(profRef);
    if (profSnap.exists()) {
      const curCount = Number((profSnap.data() as AiWorkerProfile).portfolio_count || 0);
      batch.update(profRef, {
        portfolio_count: Math.max(0, curCount - 1),
        updated_at: nowIso(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `ai_portfolios/${itemId}`);
  }
}

export async function submitAiVerificationAtomic(
  user: UserAccount,
  badgeLevel: AiBadgeLevel,
  testScore: number,
): Promise<AiVerificationRecord> {
  const badgeSpec = AI_VERIFICATION_BADGES[badgeLevel];
  const feeKsh = badgeSpec.feeKsh;
  const ts = nowIso();
  const verId = makeId('aiver');
  const refCode = verId.toUpperCase();

  try {
    await runTransaction(db, async (tx) => {
      const userRef = doc(db, 'users', user.uid);
      const profRef = doc(db, 'ai_worker_profiles', user.uid);
      const [userSnap, profSnap] = await Promise.all([tx.get(userRef), tx.get(profRef)]);
      if (!userSnap.exists()) throw new Error('User account not found.');
      const uData = userSnap.data() as UserAccount;

      if (feeKsh > 0 && new Decimal(uData.kshBalance).lt(feeKsh)) {
        throw new Error(`Insufficient wallet balance. ${badgeSpec.label} verification costs KSH ${feeKsh.toLocaleString()}.`);
      }

      if (feeKsh > 0) {
        tx.update(userRef, {
          kshBalance: roundKsh(new Decimal(uData.kshBalance).minus(feeKsh)),
          totalSpent: roundKsh(new Decimal(uData.totalSpent || 0).plus(feeKsh)),
          aiBadgeLevel: badgeLevel,
          updatedAt: ts,
        });

        tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
          ownerId: user.uid,
          counterpartyId: 'KAZISPHERE_AI',
          counterpartyName: 'KaziSphere AI Certification',
          type: 'AI_CERTIFICATION_FEE',
          amount: feeKsh,
          fee: feeKsh,
          feeType: 'AI_CERTIFICATION_FEE',
          netAmount: feeKsh,
          direction: 'DEBIT',
          reference: refCode,
          description: `${badgeSpec.label} certification assessment (${testScore}%)`,
          status: 'COMPLETED',
          createdAt: ts,
        });

        tx.set(doc(db, 'revenue_transactions', makeId('rev')), {
          feeType: 'AI_CERTIFICATION_FEE',
          amountKsh: feeKsh,
          creditsCount: 0,
          reference: refCode,
          sourceUserId: user.uid,
          withdrawn: false,
          createdAt: ts,
        });

        tx.set(doc(db, 'explorer_records', makeId('exp')), {
          txId: refCode,
          type: 'AI_CERTIFICATION_FEE',
          reference: refCode,
          senderLabel: uData.username,
          recipientLabel: 'KaziSphere AI Certification',
          amount: feeKsh,
          fee: feeKsh,
          feeType: 'AI_CERTIFICATION_FEE',
          currency: 'KSH',
          status: 'COMPLETED',
          createdBy: user.uid,
          createdAt: ts,
        });
      } else {
        tx.update(userRef, {
          aiBadgeLevel: badgeLevel,
          updatedAt: ts,
        });
      }

      const verRec: AiVerificationRecord = {
        id: verId,
        worker_id: user.uid,
        worker_name: user.fullName,
        test_score: Math.min(100, Math.max(0, Math.round(testScore))),
        badge_level: badgeLevel,
        verification_date: ts,
      };
      tx.set(doc(db, 'ai_verifications', verId), verRec);

      if (profSnap.exists()) {
        tx.update(profRef, {
          badge_level: badgeLevel,
          updated_at: ts,
        });
      } else {
        const starterProfile: AiWorkerProfile = {
          worker_id: user.uid,
          display_name: user.fullName,
          username: user.username,
          headline: badgeSpec.label,
          bio: user.bio || '',
          ai_skills: (user.skills || []).slice(0, 20),
          ai_tools: [],
          ai_experience_level: user.aiExperienceLevel || 'BEGINNER',
          badge_level: badgeLevel,
          location: user.location || 'Remote (Kenya)',
          availability: 'AVAILABLE',
          hourly_rate_ksh: 1000,
          rating: user.rating ?? 5,
          jobs_completed: user.jobsCompleted ?? 0,
          previous_ai_projects: user.jobsCompleted ?? 0,
          portfolio_count: 0,
          is_featured: Boolean(user.isFeaturedAiPro),
          updated_at: ts,
        };
        tx.set(profRef, starterProfile);
      }

      tx.set(doc(db, 'notifications', makeId('ntf')), {
        userId: user.uid,
        title: `${badgeSpec.label} Earned`,
        body: `Congratulations! You scored ${testScore}% and earned the ${badgeSpec.label} credential on KaziSphere.`,
        category: 'SYSTEM',
        read: false,
        createdAt: ts,
      });
    });

    return {
      id: verId,
      worker_id: user.uid,
      worker_name: user.fullName,
      test_score: Math.min(100, Math.max(0, Math.round(testScore))),
      badge_level: badgeLevel,
      verification_date: ts,
    };
  } catch (err) {
    if (err instanceof Error && err.message.includes('Insufficient')) throw err;
    handleFirestoreError(err, OperationType.WRITE, 'ai_verifications');
  }
}

export async function purchaseFeaturedAiProAtomic(user: UserAccount): Promise<string> {
  const feeKsh = AI_REVENUE_PRICING.featuredProFeeKsh;
  const ts = nowIso();
  const featuredUntil = new Date(Date.now() + AI_REVENUE_PRICING.featuredProDays * 86400_000).toISOString();
  const refCode = makeId('aipro').toUpperCase();

  try {
    await runTransaction(db, async (tx) => {
      const userRef = doc(db, 'users', user.uid);
      const profRef = doc(db, 'ai_worker_profiles', user.uid);
      const [userSnap, profSnap] = await Promise.all([tx.get(userRef), tx.get(profRef)]);
      if (!userSnap.exists()) throw new Error('Account not initialized.');
      const uData = userSnap.data() as UserAccount;
      if (new Decimal(uData.kshBalance).lt(feeKsh)) {
        throw new Error(`Insufficient balance. Featured AI Professional boost costs KSH ${feeKsh.toLocaleString()}.`);
      }

      tx.update(userRef, {
        kshBalance: roundKsh(new Decimal(uData.kshBalance).minus(feeKsh)),
        totalSpent: roundKsh(new Decimal(uData.totalSpent || 0).plus(feeKsh)),
        isFeaturedAiPro: true,
        updatedAt: ts,
      });

      if (profSnap.exists()) {
        tx.update(profRef, {
          is_featured: true,
          featured_until: featuredUntil,
          updated_at: ts,
        });
      }

      tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
        ownerId: user.uid,
        counterpartyId: 'KAZISPHERE_AI',
        counterpartyName: 'KaziSphere AI Spotlight',
        type: 'AI_PRO_PROMOTION',
        amount: feeKsh,
        fee: feeKsh,
        feeType: 'AI_PRO_PROMOTION_FEE',
        netAmount: feeKsh,
        direction: 'DEBIT',
        reference: refCode,
        description: '30-day Featured AI Professional spotlight placement',
        status: 'COMPLETED',
        createdAt: ts,
      });

      tx.set(doc(db, 'revenue_transactions', makeId('rev')), {
        feeType: 'AI_PRO_PROMOTION_FEE',
        amountKsh: feeKsh,
        creditsCount: 0,
        reference: refCode,
        sourceUserId: user.uid,
        withdrawn: false,
        createdAt: ts,
      });

      tx.set(doc(db, 'explorer_records', makeId('exp')), {
        txId: refCode,
        type: 'AI_PRO_PROMOTION_FEE',
        reference: refCode,
        senderLabel: uData.username,
        recipientLabel: 'KaziSphere AI Spotlight',
        amount: feeKsh,
        fee: feeKsh,
        feeType: 'AI_PRO_PROMOTION_FEE',
        currency: 'KSH',
        status: 'COMPLETED',
        createdBy: user.uid,
        createdAt: ts,
      });
    });
    return featuredUntil;
  } catch (err) {
    if (err instanceof Error && err.message.includes('Insufficient')) throw err;
    handleFirestoreError(err, OperationType.WRITE, 'users');
  }
}

export async function purchaseAiBusinessSubscriptionAtomic(user: UserAccount): Promise<void> {
  const feeKsh = AI_REVENUE_PRICING.businessProSubKsh;
  const ts = nowIso();
  const refCode = makeId('aisub').toUpperCase();

  try {
    await runTransaction(db, async (tx) => {
      const userRef = doc(db, 'users', user.uid);
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) throw new Error('Account not initialized.');
      const uData = userSnap.data() as UserAccount;
      if (new Decimal(uData.kshBalance).lt(feeKsh)) {
        throw new Error(`Insufficient balance. AI Business Pro costs KSH ${feeKsh.toLocaleString()}/month.`);
      }

      tx.update(userRef, {
        kshBalance: roundKsh(new Decimal(uData.kshBalance).minus(feeKsh)),
        totalSpent: roundKsh(new Decimal(uData.totalSpent || 0).plus(feeKsh)),
        aiSubscriptionTier: 'PRO_BUSINESS',
        updatedAt: ts,
      });

      tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
        ownerId: user.uid,
        counterpartyId: 'KAZISPHERE_AI',
        counterpartyName: 'KaziSphere AI Business Pro',
        type: 'AI_BUSINESS_SUBSCRIPTION',
        amount: feeKsh,
        fee: feeKsh,
        feeType: 'AI_SUBSCRIPTION_FEE',
        netAmount: feeKsh,
        direction: 'DEBIT',
        reference: refCode,
        description: 'AI Business Pro monthly subscription (Priority AI talent matching)',
        status: 'COMPLETED',
        createdAt: ts,
      });

      tx.set(doc(db, 'revenue_transactions', makeId('rev')), {
        feeType: 'AI_SUBSCRIPTION_FEE',
        amountKsh: feeKsh,
        creditsCount: 0,
        reference: refCode,
        sourceUserId: user.uid,
        withdrawn: false,
        createdAt: ts,
      });

      tx.set(doc(db, 'explorer_records', makeId('exp')), {
        txId: refCode,
        type: 'AI_SUBSCRIPTION_FEE',
        reference: refCode,
        senderLabel: uData.username,
        recipientLabel: 'KaziSphere AI Business Pro',
        amount: feeKsh,
        fee: feeKsh,
        feeType: 'AI_SUBSCRIPTION_FEE',
        currency: 'KSH',
        status: 'COMPLETED',
        createdBy: user.uid,
        createdAt: ts,
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('Insufficient')) throw err;
    handleFirestoreError(err, OperationType.WRITE, 'users');
  }
}

export async function createAiTrainingCourse(
  user: UserAccount,
  payload: {
    title: string;
    description: string;
    category: string;
    tools_covered: string[];
    price_ksh: number;
    format: AiTrainingCourse['format'];
  },
): Promise<AiTrainingCourse> {
  const id = makeId('aicrs');
  const ts = nowIso();
  const course: AiTrainingCourse = {
    id,
    instructor_id: user.uid,
    instructor_name: user.fullName,
    title: payload.title.trim().slice(0, 140),
    description: payload.description.trim().slice(0, 1500),
    category: payload.category.trim().slice(0, 80),
    tools_covered: Array.from(new Set(payload.tools_covered.map((t) => t.trim()).filter(Boolean))).slice(0, 15),
    price_ksh: Math.max(0, roundKsh(payload.price_ksh || 0)),
    format: payload.format,
    enrolled_count: 0,
    created_at: ts,
  };
  try {
    await setDoc(doc(db, 'ai_training_courses', id), course);
    return course;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'ai_training_courses');
  }
}

export async function enrollAiTrainingCourseAtomic(
  student: UserAccount,
  course: AiTrainingCourse,
): Promise<void> {
  if (course.instructor_id === student.uid) {
    throw new Error('You cannot enroll in your own training course.');
  }
  const price = Math.max(0, roundKsh(course.price_ksh));
  const platformFee = roundKsh(new Decimal(price).mul(0.1));
  const instructorNet = roundKsh(new Decimal(price).minus(platformFee));
  const ts = nowIso();
  const refCode = makeId('aic').toUpperCase();

  try {
    await runTransaction(db, async (tx) => {
      const studentRef = doc(db, 'users', student.uid);
      const courseRef = doc(db, 'ai_training_courses', course.id);
      const [studentSnap, courseSnap] = await Promise.all([tx.get(studentRef), tx.get(courseRef)]);
      if (!studentSnap.exists() || !courseSnap.exists()) throw new Error('Account or course not found.');

      const stData = studentSnap.data() as UserAccount;
      if (price > 0 && new Decimal(stData.kshBalance).lt(price)) {
        throw new Error(`Insufficient balance. Course enrollment costs KSH ${price.toLocaleString()}.`);
      }

      if (price > 0) {
        tx.update(studentRef, {
          kshBalance: roundKsh(new Decimal(stData.kshBalance).minus(price)),
          totalSpent: roundKsh(new Decimal(stData.totalSpent || 0).plus(price)),
          updatedAt: ts,
        });

        tx.update(doc(db, 'users', course.instructor_id), {
          kshBalance: increment(instructorNet),
          totalEarningsGross: increment(price),
          totalFeesPaid: increment(platformFee),
          totalEarningsNet: increment(instructorNet),
          updatedAt: ts,
        });

        tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
          ownerId: student.uid,
          counterpartyId: course.instructor_id,
          counterpartyName: course.instructor_name,
          type: 'AI_TRAINING_ENROLLMENT',
          amount: price,
          fee: platformFee,
          feeType: 'AI_TRAINING_FEE',
          netAmount: price,
          direction: 'DEBIT',
          reference: refCode,
          description: `Enrolled in "${course.title.slice(0, 80)}"`,
          status: 'COMPLETED',
          createdAt: ts,
        });

        tx.set(doc(db, 'wallet_transactions', makeId('wtx')), {
          ownerId: course.instructor_id,
          counterpartyId: student.uid,
          counterpartyName: student.fullName,
          type: 'AI_TRAINING_PAYOUT',
          amount: price,
          fee: platformFee,
          feeType: 'AI_TRAINING_FEE',
          netAmount: instructorNet,
          direction: 'CREDIT',
          reference: refCode,
          description: `Training sale: "${course.title.slice(0, 75)}" (10% platform fee)`,
          status: 'RELEASED',
          createdAt: ts,
        });

        tx.set(doc(db, 'revenue_transactions', makeId('rev')), {
          feeType: 'AI_TRAINING_FEE',
          amountKsh: platformFee,
          creditsCount: 0,
          reference: refCode,
          sourceUserId: student.uid,
          withdrawn: false,
          createdAt: ts,
        });

        tx.set(doc(db, 'explorer_records', makeId('exp')), {
          txId: refCode,
          type: 'AI_TRAINING_ENROLLMENT',
          reference: refCode,
          senderLabel: stData.username,
          recipientLabel: course.instructor_name,
          amount: price,
          fee: platformFee,
          feeType: 'AI_TRAINING_FEE',
          currency: 'KSH',
          status: 'COMPLETED',
          createdBy: student.uid,
          createdAt: ts,
        });
      }

      tx.update(courseRef, {
        enrolled_count: Number((courseSnap.data() as AiTrainingCourse).enrolled_count || 0) + 1,
      });

      tx.set(doc(db, 'notifications', makeId('ntf')), {
        userId: course.instructor_id,
        title: 'New AI Training Enrollment',
        body: `${student.fullName} enrolled in "${course.title}"${price > 0 ? ` (+KSH ${instructorNet.toLocaleString()} net)` : ''}.`,
        category: 'SYSTEM',
        read: false,
        createdAt: ts,
      });
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('Insufficient') || err.message.includes('own training'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'ai_training_courses');
  }
}

export function isBootstrapAdminEmail(email?: string | null, verified?: boolean): boolean {
  return Boolean(email && verified && email.toLowerCase() === ADMIN_EMAIL.toLowerCase());
}

export { serverTimestamp };

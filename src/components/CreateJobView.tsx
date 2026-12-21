import React, { useMemo, useState } from 'react';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  formatKsh,
  getCategoryImage,
  KENYAN_LOCATIONS,
  OFFLINE_CATEGORIES,
  ONLINE_CATEGORIES,
  SOCIAL_MEDIA_CATEGORIES,
} from '../lib/constants.ts';
import { calculateJobEconomics, publishJobAtomic } from '../lib/ledger.ts';
import { bindMediaFiles } from '../lib/upload.ts';
import type { AppRoute, UnifiedAttachment, WorkMode } from '../lib/types.ts';
import { UnifiedAttachmentUploader } from './AudioModule.tsx';
import { InlineNotice, Modal, SectionHeader } from './ui.tsx';

export const CreateJobView: React.FC<{ onNavigate: (route: AppRoute) => void }> = ({ onNavigate }) => {
  const { account, creditWallet } = useAuth();
  const [title, setTitle] = useState('');
  const [workMode, setWorkMode] = useState<WorkMode>('ONLINE');
  const [category, setCategory] = useState(ONLINE_CATEGORIES[0]);
  const [location, setLocation] = useState('Remote (Kenya)');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [skillsInput, setSkillsInput] = useState('');
  const [requirements, setRequirements] = useState('');
  const [evidenceRequirements, setEvidenceRequirements] = useState('');
  const [paymentPerWorker, setPaymentPerWorker] = useState(500);
  const [workersRequired, setWorkersRequired] = useState(5);
  const [deadline, setDeadline] = useState(
    new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10),
  );
  const [attachments, setAttachments] = useState<UnifiedAttachment[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const categories =
    workMode === 'ONLINE'
      ? ONLINE_CATEGORIES
      : workMode === 'OFFLINE'
        ? OFFLINE_CATEGORIES
        : SOCIAL_MEDIA_CATEGORIES;

  const econ = useMemo(
    () => calculateJobEconomics(Number(paymentPerWorker), Number(workersRequired)),
    [paymentPerWorker, workersRequired],
  );

  const availableKsh = account?.kshBalance ?? 0;
  const availableCredits = creditWallet?.availableCredits ?? 0;
  const remainingAfter = availableKsh - econ.totalWalletDebit;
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
      const jobId = await publishJobAtomic(account.uid, {
        title,
        category,
        subcategory: category,
        workMode,
        description,
        instructions,
        requiredSkills: skillsInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        location,
        paymentPerWorker: Number(paymentPerWorker),
        workersRequired: Math.floor(Number(workersRequired)),
        deadline,
        applicationDeadline: deadline,
        requirements,
        evidenceRequirements,
        imageUrl: getCategoryImage(category, workMode),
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
          : `Job published! ${formatKsh(econ.totalEscrow)} locked in escrow, ${formatKsh(econ.postingFee)} posting fee (2%) and 1 credit charged.`,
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
        description="Full job budget plus the 2% posting fee and 1 credit are deducted atomically when publishing."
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
                placeholder="e.g. Social Media Promotion Task or Voice-Over Recording"
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-[#047857]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Work Type</label>
              <select
                value={workMode}
                onChange={(e) => {
                  const m = e.target.value as WorkMode;
                  setWorkMode(m);
                  setCategory(
                    m === 'ONLINE'
                      ? ONLINE_CATEGORIES[0]
                      : m === 'OFFLINE'
                        ? OFFLINE_CATEGORIES[0]
                        : SOCIAL_MEDIA_CATEGORIES[0],
                  );
                }}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="ONLINE">Online Freelance</option>
                <option value="SOCIAL_MEDIA">Social Media (Legitimate Only)</option>
                <option value="OFFLINE">Offline Short Task</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Location</label>
              <select
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {KENYAN_LOCATIONS.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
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
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Required Skills (comma separated)</label>
              <input
                type="text"
                value={skillsInput}
                onChange={(e) => setSkillsInput(e.target.value)}
                placeholder="React, Swahili, Audio editing"
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Evidence Requirements</label>
              <input
                type="text"
                value={evidenceRequirements}
                onChange={(e) => setEvidenceRequirements(e.target.value)}
                placeholder="MP3 audio, screenshots, live URL"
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
            <div className="flex justify-between pt-2 border-t border-slate-100 font-semibold">
              <span className="font-sans text-slate-900">Total wallet debit</span>
              <span className="text-slate-900">{formatKsh(econ.totalWalletDebit)}</span>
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
            Your {formatKsh(econ.totalEscrow)} job budget will be locked in escrow when you publish this job. A {formatKsh(econ.postingFee)} posting fee and 1 credit will also be charged.
          </p>

          {insufficientKsh && (
            <InlineNotice
              kind="error"
              message={`Insufficient KSH balance. You need ${formatKsh(econ.totalWalletDebit)} to fund this job (${formatKsh(econ.totalEscrow)} job budget + ${formatKsh(econ.postingFee)} posting fee).`}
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
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Posting credit</span>
              <span>1 credit</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-slate-200 font-semibold">
              <span className="font-sans text-slate-900">Total wallet debit</span>
              <span>{formatKsh(econ.totalWalletDebit)}</span>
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

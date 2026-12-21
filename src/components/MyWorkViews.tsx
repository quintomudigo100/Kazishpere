import React, { useEffect, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext.tsx';
import { formatDateShort, formatKsh } from '../lib/constants.ts';
import { db } from '../lib/firebase.ts';
import {
  acceptApplicantAtomic,
  approveAndReleaseWorkerAtomic,
  cancelJobAtomic,
  isLaunchDemoJob,
  openDisputeAtomic,
  rejectApplicant,
  submitDeliverableAtomic,
} from '../lib/ledger.ts';
import { bindMediaFiles } from '../lib/upload.ts';
import type {
  AppRoute,
  Job,
  JobApplication,
  JobDeliverable,
  JobEscrowAllocation,
  UnifiedAttachment,
} from '../lib/types.ts';
import { AttachmentList, UnifiedAttachmentUploader } from './AudioModule.tsx';
import { EmptyState, InlineNotice, Modal, SectionHeader, StatusText } from './ui.tsx';

export const MyApplicationsView: React.FC<{ onNavigate: (r: AppRoute) => void }> = ({ onNavigate }) => {
  const { account } = useAuth();
  const [apps, setApps] = useState<JobApplication[]>([]);
  const [allocs, setAllocs] = useState<JobEscrowAllocation[]>([]);
  const [myDelivs, setMyDelivs] = useState<JobDeliverable[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitTarget, setSubmitTarget] = useState<JobEscrowAllocation | null>(null);
  const [viewProofTarget, setViewProofTarget] = useState<{ alloc: JobEscrowAllocation; deliv: JobDeliverable } | null>(null);
  const [description, setDescription] = useState('');
  const [links, setLinks] = useState('');
  const [attachments, setAttachments] = useState<UnifiedAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const load = async () => {
    if (!account) return;
    setLoading(true);
    try {
      const [aSnap, alSnap, dSnap] = await Promise.all([
        getDocs(query(collection(db, 'job_applications'), where('applicantId', '==', account.uid), limit(60))),
        getDocs(query(collection(db, 'job_escrow_allocations'), where('workerId', '==', account.uid), limit(60))),
        getDocs(query(collection(db, 'job_deliverables'), where('workerId', '==', account.uid), limit(60))),
      ]);
      setApps(
        aSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as JobApplication)
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      );
      setAllocs(alSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobEscrowAllocation));
      setMyDelivs(dSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobDeliverable));
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to load applications.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [account?.uid]);

  const handleSubmitWork = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account || !submitTarget) return;
    setBusy(true);
    setNotice(null);
    try {
      const delivId = await submitDeliverableAtomic(account, submitTarget, description, links, attachments);
      if (attachments.length > 0) {
        await bindMediaFiles(attachments, {
          jobId: submitTarget.jobId,
          deliverableId: delivId,
          creatorId: submitTarget.creatorId,
          workerId: account.uid,
          accessScope: 'PRIVATE_SUBMISSION',
        });
      }
      setNotice({ kind: 'success', text: 'Work submitted! Status moved to Awaiting Approval.' });
      setSubmitTarget(null);
      setDescription('');
      setLinks('');
      setAttachments([]);
      await load();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Submission failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDispute = async (al: JobEscrowAllocation) => {
    if (!account) return;
    setBusy(true);
    try {
      await openDisputeAtomic(account, {
        scope: 'JOB',
        targetId: al.id,
        jobId: al.jobId,
        creatorId: al.creatorId,
        workerId: account.uid,
        amount: al.grossAmount,
        reason: 'Worker requested admin review of escrow allocation.',
      });
      setNotice({ kind: 'success', text: 'Dispute opened. Escrow allocation is frozen pending admin review.' });
      await load();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to open dispute.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="My Applications & Active Work"
        description="Track submitted applications, reserved escrow allocations, and submit deliverables including audio proof."
        action={
          <button
            type="button"
            onClick={() => onNavigate('jobs')}
            className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer"
          >
            Find Jobs
          </button>
        }
      />

      {notice && <InlineNotice kind={notice.kind} message={notice.text} onDismiss={() => setNotice(null)} />}

      {/* Assigned Escrow Allocations */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Assigned Escrow Allocations</h2>
        {loading ? (
          <div className="h-28 bg-white border border-slate-200 rounded-lg animate-pulse" />
        ) : allocs.length === 0 ? (
          <EmptyState
            title="No assigned jobs yet"
            description="When a job creator accepts your application, an isolated KSH escrow slot appears here."
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-medium px-4 py-3">Job</th>
                  <th className="text-right font-medium px-4 py-3">Gross</th>
                  <th className="text-right font-medium px-4 py-3">5% Fee</th>
                  <th className="text-right font-medium px-4 py-3">Net Payout</th>
                  <th className="text-left font-medium px-4 py-3">Status</th>
                  <th className="text-right font-medium px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allocs.map((al) => {
                  const submitted = myDelivs.find((d) => d.allocationId === al.id);
                  return (
                    <tr key={al.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-medium text-slate-900">{al.jobTitle || al.jobId}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{formatKsh(al.grossAmount)}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">{formatKsh(al.platformFee)}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#047857]">{formatKsh(al.netAmount)}</td>
                      <td className="px-4 py-3"><StatusText status={al.status} /></td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        {submitted && (
                          <button
                            type="button"
                            onClick={() => setViewProofTarget({ alloc: al, deliv: submitted })}
                            className="text-xs font-medium text-slate-700 border border-slate-200 px-2.5 py-1.5 rounded-md hover:bg-slate-50 cursor-pointer"
                          >
                            View Proof{submitted.attachments?.length ? ` (${submitted.attachments.length})` : ''}
                          </button>
                        )}
                        {['ACTIVE', 'ASSIGNED'].includes(al.status) && (
                          <button
                            type="button"
                            onClick={() => setSubmitTarget(al)}
                            className="text-xs font-medium text-white bg-[#047857] px-3 py-1.5 rounded-md hover:bg-[#065F46] cursor-pointer"
                          >
                            Mark Job Completed
                          </button>
                        )}
                        {['AWAITING_APPROVAL', 'SUBMITTED'].includes(al.status) && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDispute(al)}
                            className="text-xs font-medium text-[#B91C1C] hover:underline cursor-pointer"
                          >
                            Open Dispute
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Applications Table */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Application History</h2>
        {apps.length === 0 && !loading ? (
          <EmptyState title="No applications submitted" description="Apply to any open job using 1 credit." />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-medium px-4 py-3">Job</th>
                  <th className="text-left font-medium px-4 py-3">Note</th>
                  <th className="text-left font-medium px-4 py-3">Applied</th>
                  <th className="text-left font-medium px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {apps.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-medium text-slate-900">{a.jobTitle}</td>
                    <td className="px-4 py-3 text-slate-600 max-w-xs truncate">{a.coverNote || '—'}</td>
                    <td className="px-4 py-3 font-mono tabular-nums text-xs text-slate-500">{formatDateShort(a.createdAt)}</td>
                    <td className="px-4 py-3">
                      <StatusText status={a.status} />
                      {a.status === 'REJECTED' && a.tokenRefunded && (
                        <p className="text-[11px] font-medium text-[#047857] mt-0.5">
                          +{a.refundAmount ?? 1} token refunded
                        </p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal open={Boolean(submitTarget)} onClose={() => setSubmitTarget(null)} title="Submit Completed Work">
        {submitTarget && (
          <form onSubmit={handleSubmitWork} className="space-y-4">
            <p className="text-xs text-slate-600">
              Job: <span className="font-semibold text-slate-900">{submitTarget.jobTitle}</span> · Net payout after 5% fee:{' '}
              <span className="font-mono font-semibold text-[#047857]">{formatKsh(submitTarget.netAmount)}</span>
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">Completion Description</label>
              <textarea
                rows={3}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe what you completed and how the creator can verify it."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">Links / References (optional)</label>
              <input
                type="text"
                value={links}
                onChange={(e) => setLinks(e.target.value)}
                placeholder="https://..."
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">Completion Proof & Deliverables</label>
              <UnifiedAttachmentUploader
                uploaderName={account?.fullName || 'Worker'}
                uploadType="proof"
                jobId={submitTarget.jobId}
                creatorId={submitTarget.creatorId}
                workerId={account?.uid}
                attachments={attachments}
                onChange={setAttachments}
                label="Upload proof of work (PDF reports, before/after photos, video, audio)"
                helperText="Visible only to you, the job creator, and KaziSphere admin for dispute resolution"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button type="button" onClick={() => setSubmitTarget(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer disabled:opacity-60">
                {busy ? 'Submitting...' : 'Submit for Approval'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(viewProofTarget)} onClose={() => setViewProofTarget(null)} title="Submitted Proof">
        {viewProofTarget && (
          <div className="space-y-4">
            <div>
              <p className="text-sm font-semibold text-slate-900">{viewProofTarget.alloc.jobTitle}</p>
              <p className="text-xs text-slate-500 mt-0.5">
                Status: {viewProofTarget.deliv.status} · Submitted {formatDateShort(viewProofTarget.deliv.createdAt)}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-800">Completion Description</p>
              <p className="text-sm text-slate-600 mt-1 whitespace-pre-line">{viewProofTarget.deliv.description}</p>
            </div>
            {viewProofTarget.deliv.links && (
              <p className="text-xs text-[#047857] break-all">{viewProofTarget.deliv.links}</p>
            )}
            <AttachmentList attachments={viewProofTarget.deliv.attachments || []} />
          </div>
        )}
      </Modal>
    </div>
  );
};

export const MyJobsCreatorView: React.FC<{ onNavigate: (r: AppRoute) => void }> = ({ onNavigate }) => {
  const { account } = useAuth();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [apps, setApps] = useState<JobApplication[]>([]);
  const [allocs, setAllocs] = useState<JobEscrowAllocation[]>([]);
  const [delivs, setDelivs] = useState<JobDeliverable[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [reviewItem, setReviewItem] = useState<{ alloc: JobEscrowAllocation; deliv?: JobDeliverable } | null>(null);

  const load = async () => {
    if (!account) return;
    setLoading(true);
    try {
      const [jSnap, aSnap, alSnap, dSnap] = await Promise.all([
        getDocs(query(collection(db, 'jobs'), where('creatorId', '==', account.uid), limit(50))),
        getDocs(query(collection(db, 'job_applications'), where('creatorId', '==', account.uid), limit(50))),
        getDocs(query(collection(db, 'job_escrow_allocations'), where('creatorId', '==', account.uid), limit(60))),
        getDocs(query(collection(db, 'job_deliverables'), where('creatorId', '==', account.uid), limit(50))),
      ]);
      setJobs(
        jSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as Job)
          .filter((job) => !isLaunchDemoJob(job))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      );
      setApps(aSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobApplication));
      setAllocs(alSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobEscrowAllocation));
      setDelivs(dSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobDeliverable));
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to load creator dashboard.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [account?.uid]);

  const handleAccept = async (app: JobApplication) => {
    if (!account) return;
    const job = jobs.find((j) => j.id === app.jobId);
    if (!job) return;
    setBusy(true);
    try {
      await acceptApplicantAtomic(account.uid, app, job);
      setNotice({ kind: 'success', text: `Accepted ${app.applicantName} and assigned an escrow slot.` });
      await load();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Accept failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async (app: JobApplication) => {
    setBusy(true);
    setNotice(null);
    try {
      const refunded = await rejectApplicant(app.id, app.applicantId, app.jobTitle);
      setNotice({
        kind: 'success',
        text: `Rejected ${app.applicantName}. Refunded ${refunded} application token${refunded === 1 ? '' : 's'} to their available balance.`,
      });
      await load();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Reject failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleApproveRelease = async (alloc: JobEscrowAllocation, deliv?: JobDeliverable) => {
    if (!account) return;
    setBusy(true);
    try {
      await approveAndReleaseWorkerAtomic(account.uid, alloc, deliv);
      setNotice({
        kind: 'success',
        text: `Approved! Released ${formatKsh(alloc.netAmount)} to ${alloc.workerName} and recorded 5% fee (${formatKsh(alloc.platformFee)}).`,
      });
      setReviewItem(null);
      await load();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Release failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCancelJob = async (job: Job) => {
    if (!account) return;
    setBusy(true);
    try {
      const refunded = await cancelJobAtomic(account.uid, job);
      setNotice({
        kind: 'success',
        text: `Job cancelled. Unassigned escrow of ${formatKsh(refunded)} refunded (2% posting fee is non-refundable).`,
      });
      await load();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Cancel failed.' });
    } finally {
      setBusy(false);
    }
  };

  const pendingApprovals = allocs.filter((a) => ['AWAITING_APPROVAL', 'SUBMITTED'].includes(a.status));
  const pendingApps = apps.filter((a) => a.status === 'PENDING');

  return (
    <div className="space-y-6">
      <SectionHeader
        title="My Jobs & Escrow Review"
        description="Manage applicants, review audio and file deliverables, and release independent per-worker escrow allocations (5% completion fee)."
        action={
          <button
            type="button"
            onClick={() => onNavigate('create-job')}
            className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer"
          >
            Create Job
          </button>
        }
      />

      {notice && <InlineNotice kind={notice.kind} message={notice.text} onDismiss={() => setNotice(null)} />}

      {/* Pending Deliverable Approvals */}
      {pendingApprovals.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Pending Approvals ({pendingApprovals.length})</h2>
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {pendingApprovals.map((al) => {
              const d = delivs.find((x) => x.allocationId === al.id);
              return (
                <div key={al.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{al.jobTitle}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Worker: {al.workerName} · Gross {formatKsh(al.grossAmount)} · 5% fee {formatKsh(al.platformFee)} · Net {formatKsh(al.netAmount)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReviewItem({ alloc: al, deliv: d })}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer"
                  >
                    Review Deliverable
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Pending Applicants */}
      {pendingApps.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Pending Applicants ({pendingApps.length})</h2>
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {pendingApps.map((a) => (
              <div key={a.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{a.applicantName} · {a.jobTitle}</p>
                  <p className="text-xs text-slate-600 mt-0.5">{a.coverNote || 'No cover note provided.'}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAccept(a)}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-[#047857] rounded-md hover:bg-[#065F46] cursor-pointer"
                  >
                    Accept & Assign Slot
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleReject(a)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Created Jobs List */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Published & Draft Jobs</h2>
        {loading ? (
          <div className="h-32 bg-white border border-slate-200 rounded-lg animate-pulse" />
        ) : jobs.length === 0 ? (
          <EmptyState
            title="You haven't posted any jobs yet"
            description="Create a job to fund its escrow budget and hire workers across Kenya."
            action={
              <button
                type="button"
                onClick={() => onNavigate('create-job')}
                className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg cursor-pointer"
              >
                Create Job
              </button>
            }
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-medium px-4 py-3">Job</th>
                  <th className="text-right font-medium px-4 py-3">Workers</th>
                  <th className="text-right font-medium px-4 py-3">Total Escrow</th>
                  <th className="text-right font-medium px-4 py-3">Remaining</th>
                  <th className="text-left font-medium px-4 py-3">Status</th>
                  <th className="text-right font-medium px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobs.map((j) => (
                  <tr key={j.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{j.title}</p>
                      <p className="text-xs text-slate-500">{j.category} · {formatKsh(j.paymentPerWorker)} / worker</p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                      {j.acceptedCount}/{j.workersRequired} acc · {j.completedCount} done
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatKsh(j.totalEscrow)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatKsh(j.remainingEscrow)}</td>
                    <td className="px-4 py-3"><StatusText status={j.status} /></td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                      {j.status === 'PUBLISHED' && (
                        <button
                          type="button"
                          onClick={() => onNavigate('ads')}
                          className="text-xs font-medium text-[#047857] hover:underline cursor-pointer"
                        >
                          Promote
                        </button>
                      )}
                      {j.status === 'PUBLISHED' && j.remainingPositions > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCancelJob(j)}
                          className="text-xs font-medium text-[#B91C1C] hover:underline cursor-pointer"
                        >
                          Cancel Unassigned
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Review Deliverable Modal */}
      <Modal
        open={Boolean(reviewItem)}
        onClose={() => setReviewItem(null)}
        title="Review Worker Deliverable"
      >
        {reviewItem && (
          <div className="space-y-4">
            <div className="text-sm">
              <p className="font-semibold text-slate-900">{reviewItem.alloc.jobTitle}</p>
              <p className="text-xs text-slate-500 mt-0.5">
                Worker: {reviewItem.alloc.workerName} · Slot #{reviewItem.alloc.slotIndex}
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2 border border-slate-200 rounded-lg p-3 bg-slate-50 text-center text-xs font-mono tabular-nums">
              <div>
                <p className="font-sans text-slate-500">Gross Allocation</p>
                <p className="font-semibold text-slate-900 mt-0.5">{formatKsh(reviewItem.alloc.grossAmount)}</p>
              </div>
              <div>
                <p className="font-sans text-slate-500">5% Platform Fee</p>
                <p className="font-semibold text-slate-900 mt-0.5">{formatKsh(reviewItem.alloc.platformFee)}</p>
              </div>
              <div>
                <p className="font-sans text-slate-500">Worker Receives</p>
                <p className="font-semibold text-[#047857] mt-0.5">{formatKsh(reviewItem.alloc.netAmount)}</p>
              </div>
            </div>

            {reviewItem.deliv ? (
              <div className="space-y-3">
                <div>
                  <p className="text-xs font-semibold text-slate-800">Submitted Notes</p>
                  <p className="text-sm text-slate-600 mt-1 whitespace-pre-line">{reviewItem.deliv.description}</p>
                </div>
                {reviewItem.deliv.links && (
                  <p className="text-xs text-[#047857] break-all">{reviewItem.deliv.links}</p>
                )}
                <AttachmentList attachments={reviewItem.deliv.attachments || []} />
              </div>
            ) : (
              <p className="text-xs text-slate-500">No attached deliverable metadata found.</p>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-slate-200 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (!account) return;
                  void openDisputeAtomic(account, {
                    scope: 'JOB',
                    targetId: reviewItem.alloc.id,
                    jobId: reviewItem.alloc.jobId,
                    creatorId: account.uid,
                    workerId: reviewItem.alloc.workerId,
                    amount: reviewItem.alloc.grossAmount,
                    reason: 'Creator opened dispute during deliverable review.',
                  }).then(() => {
                    setReviewItem(null);
                    setNotice({ kind: 'success', text: 'Dispute opened and allocation frozen.' });
                    void load();
                  });
                }}
                className="px-3.5 py-2 text-xs font-medium text-[#B91C1C] border border-[#FECACA] rounded-lg hover:bg-[#FEF2F2] cursor-pointer"
              >
                Open Dispute
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleApproveRelease(reviewItem.alloc, reviewItem.deliv)}
                className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer disabled:opacity-60"
              >
                {busy ? 'Releasing...' : `Approve & Release ${formatKsh(reviewItem.alloc.netAmount)}`}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { collection, doc, getDoc, getDocs, limit, orderBy, query } from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { formatDateTime, formatKsh, MAX_KSH_SUPPLY } from '../lib/constants.ts';
import { db } from '../lib/firebase.ts';
import {
  adminSupplyActionAtomic,
  adminWithdrawRevenueAtomic,
  countLaunchDemoJobs,
  deleteLaunchDemoJobs,
  resolveDisputeAtomic,
  reviewProviderApplicationAtomic,
} from '../lib/ledger.ts';
import type {
  Dispute,
  ExplorerRecord,
  FeeType,
  JobDeliverable,
  PlatformPublicState,
  ProviderApplication,
  RevenueTransaction,
  SupplyRecord,
} from '../lib/types.ts';
import { AttachmentList } from './AudioModule.tsx';
import { EmptyState, InlineNotice, SectionHeader, StatCell, StatusText } from './ui.tsx';

export const ExplorerView: React.FC = () => {
  const [records, setRecords] = useState<ExplorerRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getDocs(query(collection(db, 'explorer_records'), orderBy('createdAt', 'desc'), limit(80)))
      .then((s) => setRecords(s.docs.map((d) => ({ id: d.id, ...d.data() }) as ExplorerRecord)))
      .catch(() => setRecords([]))
      .finally(() => setLoading(false));
  }, []);

  const filtered = records.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${r.txId} ${r.type} ${r.reference} ${r.senderLabel} ${r.recipientLabel} ${r.feeType}`.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Transaction Explorer"
        description="Centralized double-entry KSH ledger log (not blockchain). Search by transaction ID, reference, user, provider, or fee type."
      />
      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search tx ID, type, sender, recipient..."
          className="w-full h-10 pl-9 pr-3 bg-white border border-slate-300 rounded-lg text-sm"
        />
      </div>
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
            <tr>
              <th className="text-left font-medium px-4 py-3">Time</th>
              <th className="text-left font-medium px-4 py-3">Tx ID</th>
              <th className="text-left font-medium px-4 py-3">Type</th>
              <th className="text-left font-medium px-4 py-3">From → To</th>
              <th className="text-right font-medium px-4 py-3">Amount</th>
              <th className="text-right font-medium px-4 py-3">Fee</th>
              <th className="text-left font-medium px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr><td colSpan={7} className="p-8 text-center text-sm text-slate-500">Loading ledger...</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={7} className="p-8 text-center text-sm text-slate-500">No ledger transactions found.</td></tr>
            ) : (
              filtered.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-800">{r.txId.slice(0, 14)}</td>
                  <td className="px-4 py-3 text-xs font-medium text-slate-800 whitespace-nowrap">{r.type.replace(/_/g, ' ')}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{r.senderLabel} → {r.recipientLabel}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">{formatKsh(r.amount)}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-slate-500">
                    {r.fee > 0 ? `${formatKsh(r.fee)}${r.feeType ? ` (${r.feeType})` : ''}` : '—'}
                  </td>
                  <td className="px-4 py-3"><StatusText status={r.status} /></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// Bug Fix #5 & #6: STRICTLY ADMIN-ONLY Revenue Page
export const RevenueView: React.FC = () => {
  const { account, isAdmin } = useAuth();
  const [rows, setRows] = useState<RevenueTransaction[]>([]);
  const [sourceFilter, setSourceFilter] = useState<FeeType | 'ALL'>('ALL');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const load = async () => {
    if (!isAdmin) return;
    try {
      const snap = await getDocs(
        query(collection(db, 'revenue_transactions'), orderBy('createdAt', 'desc'), limit(200)),
      );
      setRows(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as RevenueTransaction));
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to load revenue.' });
    }
  };

  useEffect(() => {
    void load();
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <EmptyState
        title="Admin Access Required"
        description="The Platform Revenue page and financial APIs are strictly restricted to administrators."
      />
    );
  }

  const bySource = (ft: FeeType) =>
    rows.filter((r) => r.feeType === ft).reduce((s, r) => s + r.amountKsh, 0);
  const creditsBySource = (ft: FeeType) =>
    rows.filter((r) => r.feeType === ft).reduce((s, r) => s + (r.creditsCount || 0), 0);

  const postingFee = bySource('JOB_POSTING_FEE');
  const completionFee = bySource('JOB_COMPLETION_FEE');
  const transferFee = bySource('WALLET_TRANSFER_FEE');
  const fundingFee = bySource('FUNDING_PLATFORM_FEE');
  const providerAppFee = bySource('PROVIDER_APPLICATION_FEE');
  const creditSales = bySource('CREDIT_SALES');
  const totalLifetime = postingFee + completionFee + transferFee + fundingFee + providerAppFee + creditSales;
  const unwithdrawnTotal = rows.filter((r) => !r.withdrawn).reduce((s, r) => s + r.amountKsh, 0);

  const chartData = [
    { source: 'Posting 2%', ksh: postingFee },
    { source: 'Completion 5%', ksh: completionFee },
    { source: 'Transfer 1%', ksh: transferFee },
    { source: 'Cash 1%', ksh: fundingFee },
    { source: 'Provider Fee', ksh: providerAppFee },
    { source: 'Credit Sales', ksh: creditSales },
  ];

  const handleWithdraw = async () => {
    if (!account) return;
    setBusy(true);
    try {
      const moved = await adminWithdrawRevenueAtomic(account.uid, rows, sourceFilter);
      setNotice({ kind: 'success', text: `Transferred ${formatKsh(moved)} into the Admin Wallet.` });
      await load();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Withdrawal failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Platform Revenue (Admin Only)"
        description="Distinguishes 2% Job Posting Fee from 5% Job Completion Fee, plus wallet transfers, Cash In/Out, provider fees, and credit sales (counted once without double counting)."
        action={
          <div className="flex items-center gap-2">
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as FeeType | 'ALL')}
              className="h-9 px-3 border border-slate-300 rounded-lg text-xs bg-white"
            >
              <option value="ALL">All Sources</option>
              <option value="JOB_POSTING_FEE">Job Posting Fee (2%)</option>
              <option value="JOB_COMPLETION_FEE">Job Completion Fee (5%)</option>
              <option value="WALLET_TRANSFER_FEE">Wallet Transfer Fee (1%)</option>
              <option value="FUNDING_PLATFORM_FEE">Cash In/Out Fee (1%)</option>
              <option value="PROVIDER_APPLICATION_FEE">Provider Application Fee</option>
              <option value="CREDIT_SALES">Credit Sales</option>
            </select>
            <button
              type="button"
              disabled={busy || unwithdrawnTotal <= 0}
              onClick={() => void handleWithdraw()}
              className="h-9 px-4 text-xs font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer disabled:bg-slate-300 whitespace-nowrap"
            >
              Withdraw to Admin Wallet
            </button>
          </div>
        }
      />

      {notice && <InlineNotice kind={notice.kind} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCell label="Lifetime Revenue" value={formatKsh(totalLifetime)} tone="brand" />
        <StatCell label="Available to Withdraw" value={formatKsh(unwithdrawnTotal)} tone="amber" />
        <StatCell label="Job Posting Fee (2%)" value={formatKsh(postingFee)} detail={`${creditsBySource('JOB_POSTING_FEE')} posting credits used`} />
        <StatCell label="Job Completion Fee (5%)" value={formatKsh(completionFee)} detail="Replaces legacy 1% fee" />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCell label="Credit Sales" value={formatKsh(creditSales)} detail={`${creditsBySource('CREDIT_SALES')} credits sold`} />
        <StatCell label="Wallet Transfer Fees (1%)" value={formatKsh(transferFee)} />
        <StatCell label="Cash In/Out Fees (1%)" value={formatKsh(fundingFee)} />
        <StatCell label="Provider App Fees & Ads" value={formatKsh(providerAppFee)} detail={`${creditsBySource('AD_REVENUE')} ad credits consumed`} />
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-4">Revenue by Fee Source</h2>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="source" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
              <Tooltip formatter={(v) => [formatKsh(Number(v ?? 0)), 'Revenue']} contentStyle={{ borderRadius: 8, fontSize: 12 }} />
              <Bar dataKey="ksh" fill="#047857" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
            <tr>
              <th className="text-left font-medium px-4 py-3">Date</th>
              <th className="text-left font-medium px-4 py-3">Fee Type</th>
              <th className="text-left font-medium px-4 py-3">Reference</th>
              <th className="text-right font-medium px-4 py-3">Credits</th>
              <th className="text-right font-medium px-4 py-3">KSH</th>
              <th className="text-left font-medium px-4 py-3">State</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-3 font-mono tabular-nums text-xs text-slate-500">{formatDateTime(r.createdAt)}</td>
                <td className="px-4 py-3 font-mono text-xs text-slate-800">{r.feeType}</td>
                <td className="px-4 py-3 font-mono text-xs text-slate-500">{r.reference}</td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{r.creditsCount || '—'}</td>
                <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#047857]">{formatKsh(r.amountKsh)}</td>
                <td className="px-4 py-3 text-xs text-slate-600">{r.withdrawn ? 'Withdrawn' : 'Available'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const AdminDashboardView: React.FC = () => {
  const { account, isAdmin } = useAuth();
  const [apps, setApps] = useState<ProviderApplication[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [deliverables, setDeliverables] = useState<JobDeliverable[]>([]);
  const [supplyState, setSupplyState] = useState<PlatformPublicState | null>(null);
  const [supplyLogs, setSupplyLogs] = useState<SupplyRecord[]>([]);
  const [userCount, setUserCount] = useState(0);
  const [demoJobCount, setDemoJobCount] = useState(0);
  const [supplyAmt, setSupplyAmt] = useState(100000);
  const [supplyReason, setSupplyReason] = useState('Authorized treasury float release');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const load = async () => {
    if (!isAdmin) return;
    const [aSnap, dSnap, delivSnap, sSnap, uSnap, srSnap, demoCount] = await Promise.all([
      getDocs(query(collection(db, 'provider_applications'), orderBy('createdAt', 'desc'), limit(30))),
      getDocs(query(collection(db, 'disputes'), orderBy('createdAt', 'desc'), limit(30))),
      getDocs(query(collection(db, 'job_deliverables'), orderBy('createdAt', 'desc'), limit(60))),
      getDoc(doc(db, 'platform_state', 'global')),
      getDocs(query(collection(db, 'users'), limit(100))),
      getDocs(query(collection(db, 'supply_records'), orderBy('createdAt', 'desc'), limit(20))),
      countLaunchDemoJobs(),
    ]);
    setApps(aSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as ProviderApplication));
    setDisputes(dSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Dispute));
    setDeliverables(delivSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as JobDeliverable));
    setSupplyState(sSnap.exists() ? (sSnap.data() as PlatformPublicState) : null);
    setUserCount(uSnap.size);
    setSupplyLogs(srSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as SupplyRecord));
    setDemoJobCount(demoCount);
  };

  useEffect(() => {
    void load();
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <EmptyState
        title="Administrator Access Required"
        description="Only authorized KaziSphere administrators may access supply management, provider approvals, and dispute resolution."
      />
    );
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Admin Operations & Supply"
        description="Approve Funding Providers, resolve frozen escrow disputes, and manage KSH supply (strictly capped at KSH 1 trillion)."
        action={
          demoJobCount > 0 ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                deleteLaunchDemoJobs()
                  .then(({ jobsDeleted, relatedDocsDeleted }) => {
                    setDemoJobCount(0);
                    setNotice({
                      kind: 'success',
                      text: `Removed ${jobsDeleted} launch demo job${jobsDeleted === 1 ? '' : 's'} and ${relatedDocsDeleted} related escrow/allocation record${relatedDocsDeleted === 1 ? '' : 's'}.`,
                    });
                  })
                  .catch((e) => setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Unable to remove demo jobs.' }))
                  .finally(() => setBusy(false));
              }}
              className="px-3.5 py-2 text-xs font-medium text-[#B91C1C] border border-[#FECACA] bg-white rounded-lg hover:bg-[#FEF2F2] cursor-pointer disabled:opacity-60"
            >
              Remove Demo Jobs ({demoJobCount})
            </button>
          ) : undefined
        }
      />

      {notice && <InlineNotice kind={notice.kind} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCell label="Max KSH Supply Cap" value={formatKsh(MAX_KSH_SUPPLY)} />
        <StatCell label="Current KSH Supply" value={formatKsh(supplyState?.currentSupply ?? 0)} tone="brand" />
        <StatCell label="Burned KSH" value={formatKsh(supplyState?.burnedSupply ?? 0)} tone="crimson" />
        <StatCell label="Registered Users" value={String(userCount)} detail={`Pending providers: ${apps.filter((a) => a.status === 'PENDING_REVIEW').length}`} />
      </div>

      {/* Supply Release & Burn */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">KSH Supply Release & Burn</h2>
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label className="block text-xs font-semibold mb-1">Amount (KSH)</label>
            <input
              type="number"
              min={1}
              value={supplyAmt}
              onChange={(e) => setSupplyAmt(Number(e.target.value))}
              className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
            />
          </div>
          <div className="md:col-span-5">
            <label className="block text-xs font-semibold mb-1">Authorization Reason</label>
            <input
              type="text"
              value={supplyReason}
              onChange={(e) => setSupplyReason(e.target.value)}
              className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <div className="md:col-span-4 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => account && void adminSupplyActionAtomic(account.uid, 'SUPPLY_RELEASE', supplyAmt, supplyReason).then(() => { setNotice({ kind: 'success', text: `Released ${formatKsh(supplyAmt)} to Admin wallet.` }); return load(); }).catch((e) => setNotice({ kind: 'error', text: e.message }))}
              className="flex-1 h-10 text-xs font-medium text-white bg-[#047857] rounded-lg cursor-pointer"
            >
              Release Supply
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => account && void adminSupplyActionAtomic(account.uid, 'KSH_BURN', supplyAmt, supplyReason).then(() => { setNotice({ kind: 'success', text: `Burned ${formatKsh(supplyAmt)} from Admin wallet.` }); return load(); }).catch((e) => setNotice({ kind: 'error', text: e.message }))}
              className="flex-1 h-10 text-xs font-medium text-[#B91C1C] border border-[#FECACA] rounded-lg hover:bg-[#FEF2F2] cursor-pointer"
            >
              Burn KSH
            </button>
          </div>
        </div>
        {supplyLogs.length > 0 && (
          <div className="pt-3 border-t border-slate-100 divide-y divide-slate-100 text-xs font-mono tabular-nums">
            {supplyLogs.slice(0, 5).map((l) => (
              <div key={l.id} className="py-2 flex flex-wrap justify-between gap-2">
                <span>{l.action} · {formatKsh(l.amount)} · {l.reason}</span>
                <span className="text-slate-500">{formatDateTime(l.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Funding Provider Applications */}
      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
        <div className="px-5 py-4 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">Funding Provider Applications</h2>
        </div>
        {apps.length === 0 ? (
          <p className="p-6 text-sm text-slate-500 text-center">No provider applications submitted yet.</p>
        ) : (
          apps.map((a) => (
            <div key={a.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900">{a.businessName} · {a.applicantName}</p>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  Fee: {formatKsh(a.applicationFee)} · Collateral: {formatKsh(a.collateralAmount)} · In {a.proposedCashInRate}% / Out {a.proposedCashOutRate}%
                </p>
              </div>
              <div className="flex items-center gap-2">
                <StatusText status={a.status} />
                {a.status === 'PENDING_REVIEW' && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => account && void reviewProviderApplicationAtomic(account.uid, a, 'APPROVED', 'Verified').then(load)}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-[#047857] rounded-md cursor-pointer"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => account && void reviewProviderApplicationAtomic(account.uid, a, 'REJECTED', 'Did not meet verification criteria').then(load)}
                      className="px-3 py-1.5 text-xs font-medium text-[#B91C1C] border border-[#FECACA] rounded-md cursor-pointer"
                    >
                      Reject
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Disputes */}
      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
        <div className="px-5 py-4 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">Escrow Disputes</h2>
        </div>
        {disputes.length === 0 ? (
          <p className="p-6 text-sm text-slate-500 text-center">No escrow disputes open.</p>
        ) : (
          disputes.map((d) => {
            const matchedDeliv =
              d.scope === 'JOB'
                ? deliverables.find((x) => x.allocationId === d.targetId) ||
                  deliverables.find((x) => x.jobId === d.jobId && x.workerId === d.workerId)
                : undefined;
            return (
              <div key={d.id} className="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{d.scope} Dispute · {formatKsh(d.amount)}</p>
                    <p className="text-xs text-slate-600 mt-0.5">{d.reason}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusText status={d.status} />
                    {d.status !== 'RESOLVED' && d.scope === 'JOB' && (
                      <>
                        <button
                          type="button"
                          onClick={() => account && void resolveDisputeAtomic(account.uid, d, 'RELEASE_TO_WORKER', 'Released in worker favor').then(load)}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-[#047857] rounded-md cursor-pointer"
                        >
                          Release to Worker
                        </button>
                        <button
                          type="button"
                          onClick={() => account && void resolveDisputeAtomic(account.uid, d, 'REFUND_CREATOR', 'Refunded to creator').then(load)}
                          className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md cursor-pointer"
                        >
                          Refund Creator
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {matchedDeliv && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                    <p className="text-xs font-semibold text-slate-800">
                      Submitted Proof Evidence ({matchedDeliv.workerName})
                    </p>
                    <p className="text-xs text-slate-600 whitespace-pre-line">{matchedDeliv.description}</p>
                    {matchedDeliv.links && (
                      <p className="text-xs text-[#047857] break-all">{matchedDeliv.links}</p>
                    )}
                    <AttachmentList attachments={matchedDeliv.attachments || []} />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

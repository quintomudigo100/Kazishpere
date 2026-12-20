import React, { useEffect, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  AD_CPM_CREDITS,
  AD_CPM_KSH,
  AD_IMPRESSIONS_PER_CREDIT,
  CREDIT_VALUE_KSH,
  formatDateShort,
  formatKsh,
} from '../lib/constants.ts';
import { db } from '../lib/firebase.ts';
import {
  createAdCampaignAtomic,
  extendAdCampaignAtomic,
  isLaunchDemoJob,
  refundAdCampaignAtomic,
} from '../lib/ledger.ts';
import type { AdCampaign, Job } from '../lib/types.ts';
import { EmptyState, InlineNotice, SectionHeader, StatCell, StatusText } from './ui.tsx';

export const AdManagerView: React.FC = () => {
  const { account, creditWallet } = useAuth();
  const [myJobs, setMyJobs] = useState<Job[]>([]);
  const [campaigns, setCampaigns] = useState<AdCampaign[]>([]);
  const [jobId, setJobId] = useState('');
  const [budgetCredits, setBudgetCredits] = useState(200);
  const [durationDays, setDurationDays] = useState(30);
  const [targetAudience, setTargetAudience] = useState('Kenyan job seekers');
  const [extendQty, setExtendQty] = useState(100);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const load = async () => {
    if (!account) return;
    const [jSnap, cSnap] = await Promise.all([
      getDocs(query(collection(db, 'jobs'), where('creatorId', '==', account.uid), where('status', '==', 'PUBLISHED'), limit(30))),
      getDocs(query(collection(db, 'ad_campaigns'), where('employerId', '==', account.uid), limit(50))),
    ]);
    const jList = jSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as Job)
      .filter((job) => !isLaunchDemoJob(job));
    setMyJobs(jList);
    if (!jobId && jList.length > 0) setJobId(jList[0].id);
    setCampaigns(
      cSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as AdCampaign)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
    );
  };

  useEffect(() => {
    void load();
  }, [account?.uid]);

  const handleLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account) return;
    const job = myJobs.find((j) => j.id === jobId);
    if (!job) {
      setNotice({ kind: 'error', text: 'Select a published job to promote.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await createAdCampaignAtomic(account.uid, job, Number(budgetCredits), Number(durationDays), targetAudience);
      setNotice({ kind: 'success', text: `Promotion launched for "${job.title}".` });
      await load();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Launch failed.' });
    } finally {
      setBusy(false);
    }
  };

  const totalImpressions = campaigns.reduce((s, c) => s + (c.impressionsReceived || 0), 0);
  const totalClicks = campaigns.reduce((s, c) => s + (c.clicks || 0), 0);
  const totalSpent = campaigns.reduce((s, c) => s + (c.spentCredits || 0), 0);
  const totalRefunded = campaigns.reduce((s, c) => s + (c.refundedCredits || 0), 0);

  const chartData = campaigns.slice(0, 6).map((c) => ({
    name: c.jobTitle.slice(0, 14),
    impressions: c.impressionsReceived,
    clicks: c.clicks,
  }));

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Ad Manager"
        description={`CPM billing: KSh ${AD_CPM_KSH} (${AD_CPM_CREDITS} credits) per 1,000 impressions. Unused credits can be refunded or extended anytime.`}
      />

      {notice && <InlineNotice kind={notice.kind} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCell label="Active Campaigns" value={String(campaigns.filter((c) => c.status === 'ACTIVE').length)} tone="brand" />
        <StatCell label="Total Impressions" value={totalImpressions.toLocaleString()} detail={`Clicks: ${totalClicks.toLocaleString()}`} />
        <StatCell label="Credits Spent" value={String(totalSpent)} detail={`Worth ${formatKsh(totalSpent * CREDIT_VALUE_KSH)}`} />
        <StatCell label="Available Credits" value={String(creditWallet?.availableCredits ?? 0)} detail={`Refunded: ${totalRefunded}`} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleLaunch} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Launch Promotion Campaign</h2>
          <div>
            <label className="block text-xs font-semibold mb-1">Select Published Job</label>
            <select
              value={jobId}
              onChange={(e) => setJobId(e.target.value)}
              className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
            >
              {myJobs.length === 0 ? (
                <option value="">No published jobs available</option>
              ) : (
                myJobs.map((j) => (
                  <option key={j.id} value={j.id}>{j.title}</option>
                ))
              )}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Credit Budget (min 40)</label>
              <input
                type="number"
                min={40}
                value={budgetCredits}
                onChange={(e) => setBudgetCredits(Number(e.target.value))}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Duration (days)</label>
              <input
                type="number"
                min={1}
                max={90}
                value={durationDays}
                onChange={(e) => setDurationDays(Number(e.target.value))}
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Target Audience</label>
            <input
              type="text"
              value={targetAudience}
              onChange={(e) => setTargetAudience(e.target.value)}
              className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs font-mono tabular-nums space-y-1">
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Equivalent KSH value</span>
              <span>{formatKsh(Math.max(0, budgetCredits) * CREDIT_VALUE_KSH)}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Estimated impressions</span>
              <span className="font-semibold text-[#047857]">
                {(Math.max(0, Math.floor(budgetCredits)) * AD_IMPRESSIONS_PER_CREDIT).toLocaleString()}
              </span>
            </div>
          </div>
          <button
            type="submit"
            disabled={busy || myJobs.length === 0}
            className="w-full h-10 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer disabled:bg-slate-300"
          >
            {busy ? 'Launching...' : 'Launch Promoted Job'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-4">Campaign Performance</h2>
          {chartData.length === 0 ? (
            <EmptyState title="No campaign data yet" description="Launch a promotion to track impressions, clicks, and conversions." />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, borderColor: '#E2E8F0', fontSize: 12 }} />
                  <Bar dataKey="impressions" fill="#047857" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="clicks" fill="#0F172A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
            <tr>
              <th className="text-left font-medium px-4 py-3">Job</th>
              <th className="text-right font-medium px-4 py-3">Budget / Spent / Rem</th>
              <th className="text-right font-medium px-4 py-3">Impressions</th>
              <th className="text-left font-medium px-4 py-3">Expiry</th>
              <th className="text-left font-medium px-4 py-3">Status</th>
              <th className="text-right font-medium px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {campaigns.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 font-medium text-slate-900">{c.jobTitle}</td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                  {c.budgetCredits} / {c.spentCredits} / {c.remainingCredits}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                  {c.impressionsReceived.toLocaleString()} / {c.impressionsTarget.toLocaleString()}
                </td>
                <td className="px-4 py-3 font-mono tabular-nums text-xs text-slate-500">{formatDateShort(c.expiryDate)}</td>
                <td className="px-4 py-3"><StatusText status={c.status} /></td>
                <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                  {c.remainingCredits >= 0 && c.status !== 'REFUNDED' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => account && void extendAdCampaignAtomic(account.uid, c, extendQty).then(load).catch((e) => setNotice({ kind: 'error', text: e.message }))}
                      className="text-xs font-medium text-[#047857] hover:underline cursor-pointer"
                    >
                      +{extendQty} cr
                    </button>
                  )}
                  {c.remainingCredits > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => account && void refundAdCampaignAtomic(account.uid, c).then(load).catch((e) => setNotice({ kind: 'error', text: e.message }))}
                      className="text-xs font-medium text-slate-600 hover:underline cursor-pointer"
                    >
                      Refund Unused
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

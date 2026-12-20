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
import { CREDIT_VALUE_KSH, formatDateTime, formatKsh } from '../lib/constants.ts';
import { db } from '../lib/firebase.ts';
import type { AppRoute, WalletTransaction } from '../lib/types.ts';
import { SectionHeader, StatCell, StatusText } from './ui.tsx';

export const DashboardView: React.FC<{ onNavigate: (r: AppRoute) => void }> = ({ onNavigate }) => {
  const { account, creditWallet, isApprovedProvider } = useAuth();
  const [recentTxs, setRecentTxs] = useState<WalletTransaction[]>([]);

  useEffect(() => {
    if (!account) return;
    getDocs(
      query(
        collection(db, 'wallet_transactions'),
        where('ownerId', '==', account.uid),
        limit(40),
      ),
    )
      .then((snap) =>
        setRecentTxs(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as WalletTransaction)
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
            .slice(0, 8),
        ),
      )
      .catch(() => setRecentTxs([]));
  }, [account?.uid]);

  const availCredits = creditWallet?.availableCredits ?? 0;
  const chartData = [
    { name: 'Available', amount: account?.kshBalance ?? 0 },
    { name: 'Job Escrow', amount: account?.jobEscrowTotal ?? 0 },
    { name: 'Reserved', amount: account?.fundingEscrowTotal ?? 0 },
    { name: 'Collateral', amount: account?.lockedKsh ?? 0 },
    { name: 'Net Earned', amount: account?.totalEarningsNet ?? 0 },
  ];

  return (
    <div className="space-y-6">
      <SectionHeader
        title={`Welcome, ${account?.fullName || 'Member'}`}
        description={`@${account?.username || 'user'} · ${
          isApprovedProvider ? 'Approved Funding Provider' : account?.providerStatus === 'PENDING_REVIEW' ? 'Provider Application Pending Review' : 'Job Seeker & Job Creator'
        }`}
        action={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate('create-job')}
              className="px-3.5 py-2 text-xs font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] whitespace-nowrap cursor-pointer"
            >
              Post a Job
            </button>
            <button
              type="button"
              onClick={() => onNavigate('cash')}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 bg-white rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              Cash In / Out
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCell label="Available KSH" value={formatKsh(account?.kshBalance ?? 0)} tone="brand" />
        <StatCell
          label="Shared Credits"
          value={`${availCredits} credits`}
          detail={`Worth ${formatKsh(availCredits * CREDIT_VALUE_KSH)} · ${Math.floor(availCredits)} applications`}
        />
        <StatCell
          label="Job Escrow Locked"
          value={formatKsh(account?.jobEscrowTotal ?? 0)}
          detail={`Reserved Funds (Escrow): ${formatKsh(account?.fundingEscrowTotal ?? 0)}`}
          tone="amber"
        />
        <StatCell
          label="Net Earnings"
          value={formatKsh(account?.totalEarningsNet ?? 0)}
          detail={`Gross ${formatKsh(account?.totalEarningsGross ?? 0)} · 5% fees ${formatKsh(account?.totalFeesPaid ?? 0)}`}
        />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCell label="Jobs Applied" value={String(account?.jobsApplied ?? 0)} />
        <StatCell label="Jobs Completed" value={String(account?.jobsCompleted ?? 0)} />
        <StatCell label="Jobs Created" value={String(account?.jobsCreated ?? 0)} />
        <StatCell label="Collateral Balance" value={formatKsh(account?.lockedKsh ?? 0)} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">KSH Balance Allocation</h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(v) => [formatKsh(Number(v ?? 0)), 'Amount']}
                  contentStyle={{ borderRadius: 8, borderColor: '#E2E8F0', fontSize: 12 }}
                />
                <Bar dataKey="amount" fill="#047857" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900">Recent Transactions</h2>
            <button
              type="button"
              onClick={() => onNavigate('wallet')}
              className="text-xs font-medium text-[#047857] hover:underline cursor-pointer"
            >
              View wallet
            </button>
          </div>
          <div className="divide-y divide-slate-100 flex-1">
            {recentTxs.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No wallet activity yet.</p>
            ) : (
              recentTxs.map((t) => (
                <div key={t.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 truncate">{t.type.replace(/_/g, ' ')}</p>
                    <p className="text-slate-500 font-mono tabular-nums">{formatDateTime(t.createdAt)}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className={`font-mono tabular-nums font-semibold ${t.direction === 'CREDIT' ? 'text-[#047857]' : 'text-slate-900'}`}>
                      {t.direction === 'CREDIT' ? '+' : '-'}{formatKsh(t.netAmount)}
                    </p>
                    <StatusText status={t.status} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

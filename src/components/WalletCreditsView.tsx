import React, { useEffect, useState } from 'react';
import { collection, getDocs, limit, onSnapshot, query, where } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  CREDIT_VALUE_KSH,
  formatDateTime,
  formatKsh,
} from '../lib/constants.ts';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import {
  calculateTransferEconomics,
  makeId,
  purchaseCreditsAtomic,
  transferKshAtomic,
} from '../lib/ledger.ts';
import type { AppRoute, CreditTransaction, WalletTransaction } from '../lib/types.ts';
import { EmptyState, InlineNotice, SectionHeader, StatCell, StatusText } from './ui.tsx';

export const WalletView: React.FC<{ onNavigate: (r: AppRoute) => void }> = ({ onNavigate }) => {
  const { account, creditWallet } = useAuth();
  const [txs, setTxs] = useState<WalletTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState(500);
  const [idemKey, setIdemKey] = useState(() => makeId('trf'));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const loadTxs = async () => {
    if (!account) return;
    setLoading(true);
    try {
      const snap = await getDocs(
        query(
          collection(db, 'wallet_transactions'),
          where('ownerId', '==', account.uid),
          limit(60),
        ),
      );
      setTxs(
        snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as WalletTransaction)
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      );
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to load history.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTxs();
  }, [account?.uid]);

  const econ = calculateTransferEconomics(Number(amount));

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await transferKshAtomic(account.uid, recipient, Number(amount), idemKey);
      setNotice({
        kind: 'success',
        text: `Sent ${formatKsh(res.amount)} to ${res.recipientName}. Recipient wallet credited immediately. 1% transfer fee: ${formatKsh(res.fee)}.`,
      });
      setRecipient('');
      setIdemKey(makeId('trf'));
      await loadTxs();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Transfer failed.' });
    } finally {
      setBusy(false);
    }
  };

  const totalBalance =
    (account?.kshBalance ?? 0) +
    (account?.lockedKsh ?? 0) +
    (account?.jobEscrowTotal ?? 0) +
    (account?.fundingEscrowTotal ?? 0);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="KSH Wallet"
        description="Atomic user-to-user transfers (1% fee paid by sender) and real-time escrow balance tracking."
        action={
          <button
            type="button"
            onClick={() => onNavigate('cash')}
            className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer"
          >
            Cash In / Cash Out
          </button>
        }
      />

      {notice && <InlineNotice kind={notice.kind} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCell label="Available KSH" value={formatKsh(account?.kshBalance ?? 0)} tone="brand" />
        <StatCell label="Collateral Balance" value={formatKsh(account?.lockedKsh ?? 0)} />
        <StatCell label="Job Escrow" value={formatKsh(account?.jobEscrowTotal ?? 0)} tone="amber" />
        <StatCell label="Reserved Funds (Escrow)" value={formatKsh(account?.fundingEscrowTotal ?? 0)} />
        <StatCell label="Total Balance" value={formatKsh(totalBalance)} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Send KSH Form (Bug Fix #1: Atomic credit to receiver) */}
        <form
          onSubmit={handleSend}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">Send KSH</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Enter recipient email or username. Sender pays the 1% transfer fee on top.
            </p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1">Recipient Email or Username</label>
            <input
              type="text"
              required
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="name@example.com or username"
              className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1">Amount to Send (KSH)</label>
            <input
              type="number"
              min={1}
              step={1}
              required
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
              className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
            />
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1 font-mono tabular-nums">
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Recipient receives</span>
              <span className="font-semibold text-[#047857]">{formatKsh(econ.principal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Transfer fee (1%)</span>
              <span>{formatKsh(econ.fee)}</span>
            </div>
            <div className="flex justify-between pt-1 border-t border-slate-200 font-semibold">
              <span className="font-sans text-slate-900">Total debited from you</span>
              <span>{formatKsh(econ.totalDebit)}</span>
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full h-10 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-60"
          >
            {busy ? 'Sending...' : 'Send KSH Instantly'}
          </button>
        </form>

        {/* Receive & Shared Credit Summary */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Receive KSH</h2>
            <p className="text-xs text-slate-500">
              Share your username or email so any KaziSphere user can send KSH directly to your wallet.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div className="border border-slate-200 rounded-lg p-3 bg-slate-50">
                <p className="text-[11px] text-slate-500">Username</p>
                <p className="font-mono font-semibold text-slate-900 mt-0.5">{account?.username}</p>
              </div>
              <div className="border border-slate-200 rounded-lg p-3 bg-slate-50">
                <p className="text-[11px] text-slate-500">Email</p>
                <p className="font-mono font-medium text-slate-900 mt-0.5 truncate">{account?.email}</p>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs text-slate-500">Shared Credit Wallet</p>
              <p className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                {creditWallet?.availableCredits ?? 0} credits ({formatKsh((creditWallet?.availableCredits ?? 0) * CREDIT_VALUE_KSH)})
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('credits')}
              className="px-4 py-2 text-xs font-medium text-[#047857] border border-[#047857]/30 rounded-lg hover:bg-[#ECFDF5] cursor-pointer"
            >
              Manage & Buy Credits
            </button>
          </div>
        </div>
      </div>

      {/* Transaction History */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Wallet Transaction History</h2>
        {loading ? (
          <div className="h-32 bg-white border border-slate-200 rounded-lg animate-pulse" />
        ) : txs.length === 0 ? (
          <EmptyState
            title="No wallet transactions yet"
            description="Fund your wallet via Cash In with an approved Funding Provider to get started."
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-medium px-4 py-3">Date</th>
                  <th className="text-left font-medium px-4 py-3">Type</th>
                  <th className="text-left font-medium px-4 py-3">Counterparty / Details</th>
                  <th className="text-right font-medium px-4 py-3">Fee</th>
                  <th className="text-right font-medium px-4 py-3">Amount</th>
                  <th className="text-left font-medium px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {txs.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">{formatDateTime(t.createdAt)}</td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-800 whitespace-nowrap">{t.type.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{t.description || t.counterpartyName}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-slate-500">{t.fee > 0 ? formatKsh(t.fee) : '—'}</td>
                    <td className={`px-4 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${t.direction === 'CREDIT' ? 'text-[#047857]' : 'text-slate-900'}`}>
                      {t.direction === 'CREDIT' ? '+' : '-'}{formatKsh(t.netAmount)}
                    </td>
                    <td className="px-4 py-3"><StatusText status={t.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

export const CreditsView: React.FC = () => {
  const { account, creditWallet } = useAuth();
  const [txs, setTxs] = useState<CreditTransaction[]>([]);
  const [buyQty, setBuyQty] = useState(50);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const uid = account?.uid;
  useEffect(() => {
    if (!uid) {
      setTxs([]);
      return;
    }
    const unsub = onSnapshot(
      query(
        collection(db, 'credit_transactions'),
        where('userId', '==', uid),
        limit(60),
      ),
      (snap) => {
        setTxs(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as CreditTransaction)
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
        );
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'credit_transactions');
      },
    );
    return () => unsub();
  }, [uid]);

  const handleBuy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid) return;
    setBusy(true);
    setNotice(null);
    try {
      await purchaseCreditsAtomic(uid, Number(buyQty));
      setNotice({
        kind: 'success',
        text: `Purchased ${Math.floor(buyQty)} credits for ${formatKsh(Math.floor(buyQty) * CREDIT_VALUE_KSH)}.`,
      });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Purchase failed.' });
    } finally {
      setBusy(false);
    }
  };

  const avail = creditWallet?.availableCredits ?? 0;

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Shared Credit Wallet"
        description="One shared credit balance for job applications (1 credit), job posting (1 credit), and Ad Manager (40 credits per 1,000 impressions). Credits never expire."
      />

      {notice && <InlineNotice kind={notice.kind} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCell label="Available Credits" value={String(avail)} detail={`Value: ${formatKsh(avail * CREDIT_VALUE_KSH)}`} tone="brand" />
        <StatCell label="Applications Available" value={`${Math.floor(avail)} jobs`} detail="1 credit per application" />
        <StatCell label="Locked in Ad Campaigns" value={String(creditWallet?.adLockedCredits ?? 0)} tone="amber" />
        <StatCell label="Total Received Free" value={String(creditWallet?.totalReceived ?? 0)} detail="10 signup + 10 monthly" />
      </div>

      <form onSubmit={handleBuy} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-end gap-4">
        <div className="flex-1">
          <label className="block text-xs font-semibold text-slate-800 mb-1">
            Buy Credits from KSH Wallet (1 Credit = KSh 5)
          </label>
          <input
            type="number"
            min={1}
            step={1}
            value={buyQty}
            onChange={(e) => setBuyQty(Number(e.target.value))}
            className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
          />
          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Total cost: {formatKsh(Math.max(0, Math.floor(buyQty)) * CREDIT_VALUE_KSH)} · Available KSH: {formatKsh(account?.kshBalance ?? 0)}
          </p>
        </div>
        <div className="flex gap-2">
          {[10, 50, 100].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setBuyQty(preset)}
              className="h-10 px-3 text-xs font-mono border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              +{preset}
            </button>
          ))}
          <button
            type="submit"
            disabled={busy}
            className="h-10 px-5 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            {busy ? 'Processing...' : 'Buy Credits'}
          </button>
        </div>
      </form>

      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
            <tr>
              <th className="text-left font-medium px-4 py-3">Date</th>
              <th className="text-left font-medium px-4 py-3">Event</th>
              <th className="text-left font-medium px-4 py-3">Job / Reference</th>
              <th className="text-right font-medium px-4 py-3">Tokens</th>
              <th className="text-right font-medium px-4 py-3">KSH Value</th>
              <th className="text-left font-medium px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {txs.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">No credit activity yet.</td>
              </tr>
            ) : (
              txs.map((t) => {
                const isAppRefund = t.transactionType === 'JOB_APPLICATION_REFUND';
                return (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                      {formatDateTime(t.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-800 whitespace-nowrap">
                      {t.transactionType.replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {t.jobTitle && <div className="font-medium text-slate-900">{t.jobTitle}</div>}
                      <div className="font-mono text-slate-500">{t.reference}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className={`font-semibold ${t.amount >= 0 ? 'text-[#047857]' : 'text-slate-900'}`}>
                        {t.amount >= 0 ? `+${t.amount}` : t.amount}
                      </div>
                      {isAppRefund && (t.originalDeduction ?? 0) > 0 && (
                        <div className="text-[11px] text-slate-500">Orig. deduction: -{t.originalDeduction}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      {formatKsh(Math.abs(t.valueKsh))}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {t.statusNote ? (
                        <span className="font-medium text-[#047857]">{t.statusNote}</span>
                      ) : (
                        <StatusText status={t.status} />
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

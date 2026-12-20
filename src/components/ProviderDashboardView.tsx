import React, { useEffect, useRef, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext.tsx';
import { formatDateTime, formatKsh } from '../lib/constants.ts';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import {
  getProviderCollateral,
  manageProviderCollateralAtomic,
  processCashRequestAtomic,
  updateProviderSettings,
  withdrawProviderCommissionAtomic,
} from '../lib/ledger.ts';
import type { CashTransaction, FundingProvider, WalletTransaction } from '../lib/types.ts';
import { EmptyState, InlineNotice, SectionHeader, StatCell, StatusText } from './ui.tsx';

export const ProviderDashboardView: React.FC = () => {
  const { account } = useAuth();
  const uid = account?.uid;
  const [provider, setProvider] = useState<FundingProvider | null>(null);
  const [requests, setRequests] = useState<CashTransaction[]>([]);
  const [txHistory, setTxHistory] = useState<WalletTransaction[]>([]);
  const [colAmount, setColAmount] = useState(5000);
  const [commAmount, setCommAmount] = useState(100);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const formInitializedRef = useRef(false);
  const [form, setForm] = useState({
    cashInRate: 1,
    cashOutRate: 1,
    dailyLimit: 200000,
    availability: 'AVAILABLE' as 'AVAILABLE' | 'BUSY' | 'OFFLINE',
    floatLinkEmail: '',
    floatLinkAccountName: '',
    mpesaPhone: '',
    bankName: '',
    bankAccountName: '',
    bankAccountNumber: '',
    bankBranch: '',
  });

  useEffect(() => {
    formInitializedRef.current = false;
    if (!uid) {
      setProvider(null);
      setRequests([]);
      setTxHistory([]);
      return;
    }

    const unsubProv = onSnapshot(
      doc(db, 'funding_providers', uid),
      (snap) => {
        if (snap.exists()) {
          const p = { id: snap.id, ...snap.data() } as FundingProvider;
          setProvider(p);
          if (!formInitializedRef.current) {
            formInitializedRef.current = true;
            setForm({
              cashInRate: p.cashInRate,
              cashOutRate: p.cashOutRate,
              dailyLimit: p.dailyLimit,
              availability: p.availability,
              floatLinkEmail: p.floatLinkEmail || '',
              floatLinkAccountName: p.floatLinkAccountName || '',
              mpesaPhone: p.mpesaPhone || '',
              bankName: p.bankName || '',
              bankAccountName: p.bankAccountName || '',
              bankAccountNumber: p.bankAccountNumber || '',
              bankBranch: p.bankBranch || '',
            });
          }
        } else {
          setProvider(null);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `funding_providers/${uid}`);
      },
    );

    const unsubReqs = onSnapshot(
      query(
        collection(db, 'cash_transactions'),
        where('providerOwnerId', '==', uid),
        limit(60),
      ),
      (snap) => {
        setRequests(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as CashTransaction)
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
        );
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'cash_transactions');
      },
    );

    const unsubHistory = onSnapshot(
      query(
        collection(db, 'wallet_transactions'),
        where('ownerId', '==', uid),
        limit(40),
      ),
      (snap) => {
        setTxHistory(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as WalletTransaction)
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
        );
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'wallet_transactions');
      },
    );

    return () => {
      unsubProv();
      unsubReqs();
      unsubHistory();
    };
  }, [uid]);

  if (!provider) {
    return (
      <EmptyState
        title="Approved Funding Provider access required"
        description="Apply from the Cash In / Cash Out page. Once approved by an administrator, your provider dashboard appears here."
      />
    );
  }

  const col = getProviderCollateral(provider);
  const pendingRequests = requests.filter((r) => r.status === 'WAITING_PROVIDER');

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await updateProviderSettings(provider.id, form);
      formInitializedRef.current = false;
      setNotice({ kind: 'success', text: 'Rates and payment details published to the Cash In / Cash Out marketplace.' });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDecision = async (tx: CashTransaction, decision: 'COMPLETED' | 'REJECTED') => {
    if (!uid) return;
    setBusy(true);
    setNotice(null);
    try {
      await processCashRequestAtomic(uid, tx, provider, decision, rejectReasons[tx.id] || '');
      setNotice({
        kind: 'success',
        text:
          tx.type === 'CASH_OUT'
            ? decision === 'COMPLETED'
              ? 'Cash Out approved and completed. Reserved user funds added to your Collateral Balance.'
              : 'Cash Out rejected. Reserved funds returned to the user’s wallet; your Collateral Balance is unchanged.'
            : decision === 'COMPLETED'
              ? 'Cash In approved and settled. Collateral Balance and user wallet updated.'
              : 'Cash In rejected. Reserved collateral released back to your Collateral Balance.',
      });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Action failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCollateralAction = async (mode: 'ADD' | 'PURCHASE_DISCOUNT' | 'WITHDRAW') => {
    if (!uid) return;
    setBusy(true);
    setNotice(null);
    try {
      await manageProviderCollateralAtomic(uid, provider.id, mode, colAmount);
      setNotice({
        kind: 'success',
        text:
          mode === 'WITHDRAW'
            ? `Withdrew ${formatKsh(colAmount)} from Collateral Balance to your wallet.`
            : mode === 'PURCHASE_DISCOUNT'
              ? `Purchased ${formatKsh(colAmount)} Collateral Balance at a 10% discount.`
              : `Added ${formatKsh(colAmount)} to your Collateral Balance.`,
      });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Collateral action failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCommissionTransfer = async () => {
    if (!uid) return;
    setBusy(true);
    setNotice(null);
    try {
      await withdrawProviderCommissionAtomic(uid, provider.id, commAmount);
      setNotice({
        kind: 'success',
        text: `Transferred ${formatKsh(commAmount)} commission earnings to your wallet.`,
      });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Transfer failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={`Provider Dashboard · ${provider.businessName}`}
        description="Approved Funding Provider — manage published rates, payment details, Collateral Balance (10% purchase discount), and incoming Cash In / Cash Out requests."
      />

      {notice && <InlineNotice kind={notice.kind} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCell
          label="Collateral Balance"
          value={formatKsh(col.available)}
          detail={col.reserved > 0 ? `Reserved: ${formatKsh(col.reserved)} pending` : 'Available for Cash In / Out'}
          tone="brand"
        />
        <StatCell
          label="Pending Requests"
          value={String(pendingRequests.length)}
          detail={`${formatKsh(col.reserved)} reserved`}
          tone={pendingRequests.length > 0 ? 'amber' : 'default'}
        />
        <StatCell
          label="Commission Available"
          value={formatKsh(provider.commissionAvailable || 0)}
          detail={`Total earned ${formatKsh(provider.commissionTotal || 0)}`}
        />
        <StatCell
          label="FloatLink / KSH Float"
          value={formatKsh(provider.floatLinkBalance || 0)}
          detail={`Completed: ${provider.completedCount || 0}`}
        />
      </div>

      {/* Incoming Requests */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Cash In / Cash Out Queue</h2>
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {requests.length === 0 ? (
            <p className="p-6 text-sm text-slate-500 text-center">No incoming Cash In / Cash Out requests yet.</p>
          ) : (
            requests.map((r) => (
              <div key={r.id} className="p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {r.type === 'CASH_IN' ? 'Cash In' : 'Cash Out'} · {formatKsh(r.amount)} ({r.userName})
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      {formatDateTime(r.createdAt)} · Ref: {r.referenceCode} · Commission: {formatKsh(r.providerCommission)}
                      {r.status === 'WAITING_PROVIDER' && r.type === 'CASH_IN' && (r.reservedAmount || 0) > 0
                        ? ` · Reserved: ${formatKsh(r.reservedAmount || 0)}`
                        : ''}
                      {r.status === 'WAITING_PROVIDER' && r.type === 'CASH_OUT'
                        ? ` · User escrow: ${formatKsh(r.amount)} (adds to Collateral Balance on approval)`
                        : ''}
                      {r.floatLinkEmail ? ` · Send to: ${r.floatLinkEmail}` : ''}
                      {r.proofName ? ` · Proof: ${r.proofName}` : ''}
                    </p>
                    {r.status === 'REJECTED' && r.reason && (
                      <p className="text-xs text-[#B91C1C] mt-1">Reason: {r.reason}</p>
                    )}
                  </div>
                  <StatusText status={r.status} />
                </div>
                {r.status === 'WAITING_PROVIDER' && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      placeholder="Rejection reason (required to reject)"
                      value={rejectReasons[r.id] || ''}
                      onChange={(e) => setRejectReasons({ ...rejectReasons, [r.id]: e.target.value })}
                      className="flex-1 min-w-[200px] h-9 px-3 border border-slate-300 rounded-lg text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDecision(r, 'COMPLETED')}
                      className="h-9 px-3.5 text-xs font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer disabled:bg-slate-300"
                    >
                      Approve & Release
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDecision(r, 'REJECTED')}
                      className="h-9 px-3.5 text-xs font-medium text-[#B91C1C] border border-[#FECACA] rounded-lg hover:bg-[#FEF2F2] cursor-pointer disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Rates & Payment Details */}
        <form onSubmit={handleSaveSettings} className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Published Rates & Payment Details</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Cash In Rate (%)</label>
              <input
                type="number"
                step={0.1}
                value={form.cashInRate}
                onChange={(e) => setForm({ ...form, cashInRate: Number(e.target.value) })}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Cash Out Rate (%)</label>
              <input
                type="number"
                step={0.1}
                value={form.cashOutRate}
                onChange={(e) => setForm({ ...form, cashOutRate: Number(e.target.value) })}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Availability</label>
              <select
                value={form.availability}
                onChange={(e) => setForm({ ...form, availability: e.target.value as 'AVAILABLE' | 'BUSY' | 'OFFLINE' })}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="AVAILABLE">Available</option>
                <option value="BUSY">Busy</option>
                <option value="OFFLINE">Offline</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="email"
              placeholder="FloatLink Email"
              value={form.floatLinkEmail}
              onChange={(e) => setForm({ ...form, floatLinkEmail: e.target.value })}
              className="h-9 px-3 border border-slate-300 rounded-lg text-sm"
            />
            <input
              type="text"
              placeholder="FloatLink Account Name"
              value={form.floatLinkAccountName}
              onChange={(e) => setForm({ ...form, floatLinkAccountName: e.target.value })}
              className="h-9 px-3 border border-slate-300 rounded-lg text-sm"
            />
            <input
              type="text"
              placeholder="M-Pesa Phone Number"
              value={form.mpesaPhone}
              onChange={(e) => setForm({ ...form, mpesaPhone: e.target.value })}
              className="h-9 px-3 border border-slate-300 rounded-lg text-sm font-mono"
            />
            <input
              type="text"
              placeholder="Bank Name"
              value={form.bankName}
              onChange={(e) => setForm({ ...form, bankName: e.target.value })}
              className="h-9 px-3 border border-slate-300 rounded-lg text-sm"
            />
            <input
              type="text"
              placeholder="Bank Account Name"
              value={form.bankAccountName}
              onChange={(e) => setForm({ ...form, bankAccountName: e.target.value })}
              className="h-9 px-3 border border-slate-300 rounded-lg text-sm"
            />
            <input
              type="text"
              placeholder="Bank Account Number"
              value={form.bankAccountNumber}
              onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })}
              className="h-9 px-3 border border-slate-300 rounded-lg text-sm font-mono"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:bg-slate-300"
          >
            Publish Rates & Payment Details
          </button>
        </form>

        {/* Collateral & Commission Transfer */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Manage Collateral</h2>
            <p className="text-xs text-slate-500">
              Purchase collateral at a 10% discount (pay 90%, receive 100%). Funds reserved for pending requests cannot be withdrawn.
            </p>
            <input
              type="number"
              min={100}
              value={colAmount}
              onChange={(e) => setColAmount(Number(e.target.value))}
              className="w-full h-9 px-3 border border-slate-300 rounded-lg text-sm font-mono"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCollateralAction('PURCHASE_DISCOUNT')}
                className="flex-1 h-9 text-xs font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer disabled:bg-slate-300"
              >
                Buy (10% off)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCollateralAction('ADD')}
                className="flex-1 h-9 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                Add 1:1
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCollateralAction('WITHDRAW')}
                className="flex-1 h-9 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                Withdraw
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Transfer Commission to Wallet</h2>
            <p className="text-xs text-slate-500 font-mono">Available: {formatKsh(provider.commissionAvailable || 0)}</p>
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                value={commAmount}
                onChange={(e) => setCommAmount(Number(e.target.value))}
                className="flex-1 h-9 px-3 border border-slate-300 rounded-lg text-sm font-mono"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCommissionTransfer()}
                className="h-9 px-4 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:bg-slate-300"
              >
                Transfer
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Provider Transaction History */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Provider Transaction History</h2>
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="text-left font-medium px-4 py-3">Date</th>
                <th className="text-left font-medium px-4 py-3">Type</th>
                <th className="text-left font-medium px-4 py-3">Counterparty</th>
                <th className="text-left font-medium px-4 py-3">Reference</th>
                <th className="text-left font-medium px-4 py-3">Description</th>
                <th className="text-right font-medium px-4 py-3">Amount</th>
                <th className="text-left font-medium px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {txHistory.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                    No provider transactions recorded yet.
                  </td>
                </tr>
              ) : (
                txHistory.map((t) => {
                  const isCollateralDeduction =
                    t.type === 'COLLATERAL_DEDUCTED_CASH_IN' || t.type === 'COLLATERAL_DEDUCTED_CASH_OUT';
                  return (
                    <tr key={t.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                        {formatDateTime(t.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-800 whitespace-nowrap">
                        {t.type.replace(/_/g, ' ')}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">{t.counterpartyName || '—'}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500 whitespace-nowrap">{t.reference || '—'}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{t.description || '—'}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {isCollateralDeduction ? (
                          <div>
                            <div className="font-semibold text-slate-900">-{formatKsh(t.amount)}</div>
                            {t.netAmount > 0 && (
                              <div className="text-[11px] text-[#047857]">+{formatKsh(t.netAmount)} comm.</div>
                            )}
                          </div>
                        ) : (
                          <span className={`font-semibold ${t.direction === 'CREDIT' ? 'text-[#047857]' : 'text-slate-900'}`}>
                            {t.direction === 'CREDIT' ? '+' : '-'}{formatKsh(t.netAmount)}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={t.status} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

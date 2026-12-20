import React, { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  formatDateTime,
  formatKsh,
  PROVIDER_APPLICATION_FEE,
  PROVIDER_INITIAL_COLLATERAL,
  PROVIDER_TOTAL_APPLICATION_COST,
} from '../lib/constants.ts';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import {
  applyAsFundingProviderAtomic,
  calculateCashEconomics,
  createCashRequestAtomic,
  getProviderCollateral,
  openDisputeAtomic,
} from '../lib/ledger.ts';
import type { AppRoute, CashTransaction, FundingProvider, ProviderApplication } from '../lib/types.ts';
import { EmptyState, InlineNotice, Modal, SectionHeader, StatusText } from './ui.tsx';

export const CashMarketplaceView: React.FC<{ onNavigate: (r: AppRoute) => void }> = ({ onNavigate }) => {
  const { account, isApprovedProvider } = useAuth();
  const uid = account?.uid;
  const [mode, setMode] = useState<'CASH_IN' | 'CASH_OUT'>('CASH_IN');
  const [providers, setProviders] = useState<FundingProvider[]>([]);
  const [myCashTxs, setMyCashTxs] = useState<CashTransaction[]>([]);
  const [myApp, setMyApp] = useState<ProviderApplication | null>(null);
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  const [amount, setAmount] = useState(5000);
  const [floatLinkEmail, setFloatLinkEmail] = useState('');
  const [proofName, setProofName] = useState('');
  const [referenceCode, setReferenceCode] = useState('');
  const [applyOpen, setApplyOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const [applyForm, setApplyForm] = useState({
    businessName: '',
    proposedCashInRate: 1,
    proposedCashOutRate: 1,
    dailyLimit: 200000,
    floatLinkEmail: '',
    floatLinkAccountName: '',
    mpesaPhone: '',
    bankName: '',
    bankAccountName: '',
    bankAccountNumber: '',
    bankBranch: '',
  });

  useEffect(() => {
    if (!uid) {
      setProviders([]);
      setMyCashTxs([]);
      setMyApp(null);
      return;
    }

    const unsubProv = onSnapshot(
      query(collection(db, 'funding_providers'), where('status', '==', 'APPROVED'), limit(30)),
      (snap) => {
        const pList = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as FundingProvider);
        setProviders(pList);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'funding_providers');
      },
    );

    const unsubCash = onSnapshot(
      query(collection(db, 'cash_transactions'), where('userId', '==', uid), limit(50)),
      (snap) => {
        setMyCashTxs(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as CashTransaction)
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
        );
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'cash_transactions');
      },
    );

    const unsubApps = onSnapshot(
      query(collection(db, 'provider_applications'), where('userId', '==', uid), limit(20)),
      (snap) => {
        const appsSorted = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as ProviderApplication)
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setMyApp(appsSorted.length === 0 ? null : appsSorted[0]);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'provider_applications');
      },
    );

    return () => {
      unsubProv();
      unsubCash();
      unsubApps();
    };
  }, [uid]);

  const selectedProvider =
    providers.find((p) => p.id === selectedProviderId) ?? providers[0] ?? null;
  const selectedCol = selectedProvider ? getProviderCollateral(selectedProvider) : null;
  const insufficientCollateral = Boolean(
    mode === 'CASH_IN' && selectedCol && Number(amount) > selectedCol.available,
  );
  const insufficientWalletBalance =
    mode === 'CASH_OUT' && Number(amount) > (account?.kshBalance ?? 0);
  const econ = calculateCashEconomics(Number(amount));

  const handleSubmitCash = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid || !selectedProvider) {
      setNotice({ kind: 'error', text: 'Select an approved Funding Provider first.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await createCashRequestAtomic(uid, selectedProvider, {
        type: mode,
        amount: Number(amount),
        floatLinkEmail,
        proofName,
        referenceCode,
      });
      setNotice({
        kind: 'success',
        text:
          mode === 'CASH_IN'
            ? 'Cash In request submitted and reserved against the provider’s Collateral Balance. Your wallet will be credited after provider approval.'
            : `Cash Out request submitted. ${formatKsh(Number(amount))} moved from your wallet into Reserved Funds (Escrow). The provider’s Collateral Balance is unchanged until approval.`,
      });
      setProofName('');
      setReferenceCode('');
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Request failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleApplyProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid) return;
    setBusy(true);
    setNotice(null);
    try {
      await applyAsFundingProviderAtomic(uid, applyForm);
      setApplyOpen(false);
      setNotice({
        kind: 'success',
        text: 'Your Funding Provider application has been submitted and is awaiting admin review.',
      });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Application failed.' });
    } finally {
      setBusy(false);
    }
  };

  const insufficientForProvider = (account?.kshBalance ?? 0) < PROVIDER_TOTAL_APPLICATION_COST;

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Cash In / Cash Out Marketplace"
        description="Deposit or withdraw KSH manually through admin-approved Funding Providers. Every transaction passes through escrow (2% total fee: 1% platform + 1% provider)."
        action={
          isApprovedProvider ? (
            <button
              type="button"
              onClick={() => onNavigate('provider-dashboard')}
              className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] whitespace-nowrap cursor-pointer"
            >
              Approved Funding Provider · Dashboard
            </button>
          ) : myApp?.status === 'PENDING_REVIEW' ? (
            <span className="text-xs font-semibold text-[#B45309] border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 rounded-lg">
              Provider Application: Pending Review
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setApplyOpen(true)}
              className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              Become a Funding Provider
            </button>
          )
        }
      />

      {notice && <InlineNotice kind={notice.kind} message={notice.text} onDismiss={() => setNotice(null)} />}

      {/* Mode Switch */}
      <div className="inline-flex p-1 bg-slate-200/70 rounded-lg text-sm font-medium">
        <button
          type="button"
          onClick={() => setMode('CASH_IN')}
          className={`px-4 py-2 rounded-md cursor-pointer transition-colors ${mode === 'CASH_IN' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
        >
          Cash In (Deposit)
        </button>
        <button
          type="button"
          onClick={() => setMode('CASH_OUT')}
          className={`px-4 py-2 rounded-md cursor-pointer transition-colors ${mode === 'CASH_OUT' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
        >
          Cash Out (Withdraw)
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Approved Funding Providers List */}
        <div className="lg:col-span-7 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Approved Funding Providers</h2>
          {providers.length === 0 ? (
            <EmptyState
              title="No approved funding providers listed yet"
              description="Once an admin approves a Funding Provider application, they appear here for all registered users."
              action={
                !isApprovedProvider && myApp?.status !== 'PENDING_REVIEW' ? (
                  <button
                    type="button"
                    onClick={() => setApplyOpen(true)}
                    className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg cursor-pointer"
                  >
                    Become a Funding Provider
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-3">
              {providers.map((p) => {
                const selected = selectedProvider?.id === p.id;
                const pCol = getProviderCollateral(p);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedProviderId(p.id)}
                    className={`w-full text-left bg-white border rounded-xl p-4 transition-colors cursor-pointer ${
                      selected ? 'border-[#047857] ring-1 ring-[#047857]' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{p.businessName}</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          <StatusText status={p.availability} /> · Daily limit {formatKsh(p.dailyLimit)} · {p.successRate}% success · {p.rating}★
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums text-xs">
                        <p className="text-slate-900 font-semibold">
                          {mode === 'CASH_IN' ? `In rate: ${p.cashInRate}%` : `Out rate: ${p.cashOutRate}%`}
                        </p>
                        <p className="text-slate-600">Collateral Balance {formatKsh(pCol.available)}</p>
                        {pCol.reserved > 0 && (
                          <p className="text-[11px] text-[#B45309]">Reserved {formatKsh(pCol.reserved)}</p>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Cash In / Cash Out Request Form */}
        <form onSubmit={handleSubmitCash} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            {mode === 'CASH_IN' ? 'Cash In Request' : 'Cash Out Request'}
          </h2>

          {selectedProvider && mode === 'CASH_IN' && (
            <div className="border border-slate-200 bg-slate-50 rounded-lg p-3.5 text-xs space-y-1.5">
              <p className="font-semibold text-slate-900">Provider Payment Instructions</p>
              <p className="text-slate-600">
                Send the exact amount to <span className="font-medium text-slate-900">{selectedProvider.businessName}</span> outside the platform:
              </p>
              {selectedProvider.floatLinkEmail && (
                <p className="font-mono text-slate-800">FloatLink: {selectedProvider.floatLinkEmail} ({selectedProvider.floatLinkAccountName})</p>
              )}
              {selectedProvider.mpesaPhone && (
                <p className="font-mono text-slate-800">M-Pesa: {selectedProvider.mpesaPhone}</p>
              )}
              {selectedProvider.bankAccountNumber && (
                <p className="font-mono text-slate-800">
                  Bank: {selectedProvider.bankName} · {selectedProvider.bankAccountNumber} ({selectedProvider.bankAccountName})
                </p>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1">Amount (KSH)</label>
            <input
              type="number"
              min={100}
              required
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
              className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
            />
          </div>

          {mode === 'CASH_OUT' ? (
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">FloatLink Email (required)</label>
              <input
                type="email"
                required
                value={floatLinkEmail}
                onChange={(e) => setFloatLinkEmail(e.target.value)}
                placeholder="you@floatlink-email.com"
                className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
              />
            </div>
          ) : (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">External Transfer Reference</label>
                <input
                  type="text"
                  required
                  value={referenceCode}
                  onChange={(e) => setReferenceCode(e.target.value)}
                  placeholder="e.g. FL-839201 or M-Pesa code"
                  className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">Proof of Payment (JPG, PNG, WEBP, PDF)</label>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.pdf"
                  onChange={(e) => setProofName(e.target.files?.[0]?.name || '')}
                  className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-md file:border file:border-slate-300 file:bg-white file:text-xs file:font-medium cursor-pointer"
                />
                {proofName && <p className="text-[11px] text-[#047857] mt-1">Selected: {proofName}</p>}
              </div>
            </>
          )}

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs font-mono tabular-nums space-y-1">
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Platform fee (1%)</span>
              <span>{formatKsh(econ.platformFee)}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Provider commission (1%)</span>
              <span>{formatKsh(econ.providerCommission)}</span>
            </div>
            <div className="flex justify-between pt-1 border-t border-slate-200 font-semibold">
              <span className="font-sans text-slate-900">
                {mode === 'CASH_IN' ? 'Net KSH credited after approval' : 'Net payout sent externally'}
              </span>
              <span className="text-[#047857]">{formatKsh(econ.netAmount)}</span>
            </div>
          </div>

          {insufficientCollateral && selectedProvider && selectedCol && (
            <InlineNotice
              kind="error"
              message={`${selectedProvider.businessName} only has ${formatKsh(selectedCol.available)} Collateral Balance available for this request.`}
            />
          )}

          {insufficientWalletBalance && (
            <InlineNotice
              kind="error"
              message={`Insufficient wallet balance. Your available balance is ${formatKsh(account?.kshBalance ?? 0)}.`}
            />
          )}

          <button
            type="submit"
            disabled={busy || !selectedProvider || insufficientCollateral || insufficientWalletBalance}
            className="w-full h-10 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer disabled:bg-slate-300"
          >
            {busy ? 'Creating Escrow...' : mode === 'CASH_IN' ? 'Submit Cash In Request' : 'Reserve Funds & Request Cash Out'}
          </button>
        </form>
      </div>

      {/* History */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Cash In / Cash Out History</h2>
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="text-left font-medium px-4 py-3">Date</th>
                <th className="text-left font-medium px-4 py-3">Type</th>
                <th className="text-left font-medium px-4 py-3">Provider</th>
                <th className="text-right font-medium px-4 py-3">Amount</th>
                <th className="text-right font-medium px-4 py-3">Fee (2%)</th>
                <th className="text-right font-medium px-4 py-3">Net</th>
                <th className="text-left font-medium px-4 py-3">Status</th>
                <th className="text-right font-medium px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {myCashTxs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-sm text-slate-500">No Cash In / Cash Out requests yet.</td>
                </tr>
              ) : (
                myCashTxs.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3 font-mono tabular-nums text-xs text-slate-500">{formatDateTime(c.createdAt)}</td>
                    <td className="px-4 py-3 text-xs font-medium">{c.type === 'CASH_IN' ? 'Cash In' : 'Cash Out'}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">{c.providerName}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatKsh(c.amount)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">{formatKsh(c.totalFee)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#047857]">{formatKsh(c.netAmount)}</td>
                    <td className="px-4 py-3"><StatusText status={c.status} /></td>
                    <td className="px-4 py-3 text-right">
                      {c.status === 'WAITING_PROVIDER' && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!account) return;
                            void openDisputeAtomic(account, {
                              scope: 'CASH',
                              targetId: c.id,
                              providerOwnerId: c.providerOwnerId,
                              amount: c.amount,
                              reason: 'User disputed Cash In / Cash Out request.',
                            }).catch((err) => {
                              setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to open dispute.' });
                            });
                          }}
                          className="text-xs text-[#B91C1C] hover:underline cursor-pointer"
                        >
                          Dispute
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Become a Funding Provider Modal */}
      <Modal open={applyOpen} onClose={() => setApplyOpen(false)} title="Become a Funding Provider">
        <form onSubmit={handleApplyProvider} className="space-y-4">
          <div className="border border-slate-200 bg-slate-50 rounded-lg p-3.5 text-xs font-mono tabular-nums space-y-1.5">
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Application fee (non-refundable)</span>
              <span>{formatKsh(PROVIDER_APPLICATION_FEE)}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Standing collateral (locked, refundable if rejected)</span>
              <span>{formatKsh(PROVIDER_INITIAL_COLLATERAL)}</span>
            </div>
            <div className="flex justify-between pt-1.5 border-t border-slate-200 font-semibold">
              <span className="font-sans text-slate-900">Total debited at submission</span>
              <span>{formatKsh(PROVIDER_TOTAL_APPLICATION_COST)}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-500">Your available balance</span>
              <span className={insufficientForProvider ? 'text-[#B91C1C] font-semibold' : 'text-[#047857] font-semibold'}>
                {formatKsh(account?.kshBalance ?? 0)}
              </span>
            </div>
          </div>

          {insufficientForProvider && (
            <InlineNotice
              kind="error"
              message="Insufficient KSH balance. You need KSH 10,000 (KSH 5,000 application fee + KSH 5,000 collateral) to apply as a Funding Provider."
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Business / Provider Name</label>
              <input
                type="text"
                required
                value={applyForm.businessName}
                onChange={(e) => setApplyForm({ ...applyForm, businessName: e.target.value })}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Cash In Rate (%)</label>
              <input
                type="number"
                step={0.1}
                min={0.1}
                value={applyForm.proposedCashInRate}
                onChange={(e) => setApplyForm({ ...applyForm, proposedCashInRate: Number(e.target.value) })}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Cash Out Rate (%)</label>
              <input
                type="number"
                step={0.1}
                min={0.1}
                value={applyForm.proposedCashOutRate}
                onChange={(e) => setApplyForm({ ...applyForm, proposedCashOutRate: Number(e.target.value) })}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">FloatLink Email</label>
              <input
                type="email"
                value={applyForm.floatLinkEmail}
                onChange={(e) => setApplyForm({ ...applyForm, floatLinkEmail: e.target.value })}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">M-Pesa Phone</label>
              <input
                type="text"
                value={applyForm.mpesaPhone}
                onChange={(e) => setApplyForm({ ...applyForm, mpesaPhone: e.target.value })}
                placeholder="+254..."
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Bank Name (optional)</label>
              <input
                type="text"
                value={applyForm.bankName}
                onChange={(e) => setApplyForm({ ...applyForm, bankName: e.target.value })}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Account Number</label>
              <input
                type="text"
                value={applyForm.bankAccountNumber}
                onChange={(e) => setApplyForm({ ...applyForm, bankAccountNumber: e.target.value })}
                className="w-full h-9 px-3 border border-slate-300 rounded-lg text-sm font-mono"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setApplyOpen(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer">
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || insufficientForProvider}
              className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer disabled:bg-slate-300"
            >
              {busy ? 'Submitting...' : 'Submit & Lock KSH 10,000'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

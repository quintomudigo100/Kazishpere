import React, { useEffect, useState } from 'react';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext.tsx';
import { AI_VERIFICATION_BADGES } from '../lib/aiCatalog.ts';
import { formatDateTime, formatKsh, KENYAN_LOCATIONS } from '../lib/constants.ts';
import { db } from '../lib/firebase.ts';
import { markNotificationRead, sendPrivateMessage, updateUserProfile } from '../lib/ledger.ts';
import type { AppNotification, ChatMessage, JobEscrowAllocation } from '../lib/types.ts';
import { EmptyState, InlineNotice, SectionHeader, StatCell, StatusText } from './ui.tsx';

export const EscrowOverviewView: React.FC = () => {
  const { account } = useAuth();
  const [creatorAllocs, setCreatorAllocs] = useState<JobEscrowAllocation[]>([]);
  const [workerAllocs, setWorkerAllocs] = useState<JobEscrowAllocation[]>([]);

  useEffect(() => {
    if (!account) return;
    Promise.all([
      getDocs(query(collection(db, 'job_escrow_allocations'), where('creatorId', '==', account.uid), limit(50))),
      getDocs(query(collection(db, 'job_escrow_allocations'), where('workerId', '==', account.uid), limit(50))),
    ]).then(([c, w]) => {
      setCreatorAllocs(c.docs.map((d) => ({ id: d.id, ...d.data() }) as JobEscrowAllocation));
      setWorkerAllocs(w.docs.map((d) => ({ id: d.id, ...d.data() }) as JobEscrowAllocation));
    });
  }, [account?.uid]);

  const rows = [...creatorAllocs, ...workerAllocs.filter((w) => !creatorAllocs.some((c) => c.id === w.id))];

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Job Escrow Ledger"
        description="Every worker slot carries an independent escrow allocation. Completion deducts 5% platform fee at release."
      />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCell label="Total Allocations" value={String(rows.length)} />
        <StatCell label="Pending Approval" value={String(rows.filter((r) => ['AWAITING_APPROVAL', 'SUBMITTED'].includes(r.status)).length)} tone="amber" />
        <StatCell label="Disputed" value={String(rows.filter((r) => r.status === 'DISPUTED').length)} tone="crimson" />
        <StatCell label="Released" value={String(rows.filter((r) => r.status === 'RELEASED').length)} tone="brand" />
      </div>
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
            <tr>
              <th className="text-left font-medium px-4 py-3">Job</th>
              <th className="text-left font-medium px-4 py-3">Slot</th>
              <th className="text-left font-medium px-4 py-3">Worker</th>
              <th className="text-right font-medium px-4 py-3">Gross</th>
              <th className="text-right font-medium px-4 py-3">5% Fee</th>
              <th className="text-right font-medium px-4 py-3">Net</th>
              <th className="text-left font-medium px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr><td colSpan={7} className="p-8 text-center text-sm text-slate-500">No escrow allocations found yet.</td></tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3 font-medium text-slate-900">{r.jobTitle || r.jobId}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-500">#{r.slotIndex}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{r.workerName || 'Unassigned'}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{formatKsh(r.grossAmount)}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-slate-500">{formatKsh(r.platformFee)}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#047857]">{formatKsh(r.netAmount)}</td>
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

export const MessagesView: React.FC = () => {
  const { account } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [recipientHandle, setRecipientHandle] = useState('');
  const [body, setBody] = useState('');
  const [notice, setNotice] = useState('');

  const load = async () => {
    if (!account) return;
    const snap = await getDocs(
      query(
        collection(db, 'messages'),
        where('participants', 'array-contains', account.uid),
        limit(60),
      ),
    );
    setMessages(
      snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as ChatMessage)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
    );
  };

  useEffect(() => {
    void load();
  }, [account?.uid]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account || !recipientHandle.trim() || !body.trim()) return;
    setNotice('');
    const key = recipientHandle.trim().toLowerCase();
    const snap = await getDoc(doc(db, key.includes('@') ? 'email_directory' : 'usernames', key));
    if (!snap.exists()) {
      setNotice('Recipient not found. Check their email or username.');
      return;
    }
    const target = snap.data() as { uid: string };
    await sendPrivateMessage(account, target.uid, body);
    setBody('');
    await load();
  };

  return (
    <div className="space-y-6">
      <SectionHeader title="Messages" description="Private 2-party conversations for jobs, deliverables, and Cash In / Cash Out requests." />
      {notice && <InlineNotice kind="error" message={notice} onDismiss={() => setNotice('')} />}
      <form onSubmit={handleSend} className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-12 gap-3">
        <input
          type="text"
          value={recipientHandle}
          onChange={(e) => setRecipientHandle(e.target.value)}
          placeholder="Recipient email or username"
          className="sm:col-span-4 h-10 px-3 border border-slate-300 rounded-lg text-sm"
        />
        <input
          type="text"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write a message..."
          className="sm:col-span-6 h-10 px-3 border border-slate-300 rounded-lg text-sm"
        />
        <button type="submit" className="sm:col-span-2 h-10 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer">
          Send
        </button>
      </form>
      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
        {messages.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">No messages yet.</p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="p-4 flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-slate-900">{m.senderName}</p>
                <p className="text-sm text-slate-700 mt-0.5">{m.body}</p>
              </div>
              <span className="text-xs font-mono text-slate-400 shrink-0">{formatDateTime(m.createdAt)}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export const NotificationsView: React.FC = () => {
  const { account } = useAuth();
  const [items, setItems] = useState<AppNotification[]>([]);

  const load = async () => {
    if (!account) return;
    const snap = await getDocs(
      query(collection(db, 'notifications'), where('userId', '==', account.uid), limit(60)),
    );
    setItems(
      snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as AppNotification)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
    );
  };

  useEffect(() => {
    void load();
  }, [account?.uid]);

  return (
    <div className="space-y-6">
      <SectionHeader title="Notifications" description="Updates for escrow funding, applications, audio proofs, payment releases, and provider reviews." />
      {items.length === 0 ? (
        <EmptyState title="No notifications yet" description="Activity across your jobs, wallet, and Cash In / Cash Out requests will appear here." />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {items.map((n) => (
            <div key={n.id} className={`p-4 flex items-start justify-between gap-4 ${n.read ? 'opacity-70' : ''}`}>
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {n.category === 'AI_JOB_MATCH' ? 'AI Match · ' : ''}
                  {n.title}
                </p>
                <p className="text-xs text-slate-600 mt-0.5">{n.body}</p>
                <p className="text-[11px] font-mono text-slate-400 mt-1">{formatDateTime(n.createdAt)}</p>
              </div>
              {!n.read && (
                <button
                  type="button"
                  onClick={() => void markNotificationRead(n.id).then(load)}
                  className="text-xs font-medium text-[#047857] hover:underline whitespace-nowrap cursor-pointer"
                >
                  Mark read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const ProfileView: React.FC = () => {
  const { account, isApprovedProvider } = useAuth();
  const [fullName, setFullName] = useState(account?.fullName || '');
  const [bio, setBio] = useState(account?.bio || '');
  const [skills, setSkills] = useState((account?.skills || []).join(', '));
  const [experience, setExperience] = useState(account?.experience || '');
  const [location, setLocation] = useState(account?.location || '');
  const [portfolioUrl, setPortfolioUrl] = useState(account?.portfolioUrl || '');
  const [saved, setSaved] = useState('');

  useEffect(() => {
    if (!account) return;
    setFullName(account.fullName);
    setBio(account.bio || '');
    setSkills((account.skills || []).join(', '));
    setExperience(account.experience || '');
    setLocation(account.location || '');
    setPortfolioUrl(account.portfolioUrl || '');
  }, [account?.uid]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account) return;
    await updateUserProfile(account.uid, {
      fullName,
      bio,
      skills: skills.split(',').map((s) => s.trim()).filter(Boolean),
      experience,
      location: location.trim(),
      portfolioUrl,
    });
    setSaved('Profile saved. Smart job matching will use your updated skills and location.');
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Profile & Statistics"
        description={`@${account?.username} · ${isApprovedProvider ? 'Approved Funding Provider' : account?.email}${account?.aiBadgeLevel && account.aiBadgeLevel !== 'NONE' ? ` · ${AI_VERIFICATION_BADGES[account.aiBadgeLevel].label}` : ''}`}
      />
      {saved && <InlineNotice kind="success" message={saved} onDismiss={() => setSaved('')} />}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCell label="Gross Worker Earnings" value={formatKsh(account?.totalEarningsGross ?? 0)} />
        <StatCell label="5% Completion Fees Paid" value={formatKsh(account?.totalFeesPaid ?? 0)} />
        <StatCell label="Net Earnings" value={formatKsh(account?.totalEarningsNet ?? 0)} tone="brand" />
        <StatCell label="Jobs Completed / Created" value={`${account?.jobsCompleted ?? 0} / ${account?.jobsCreated ?? 0}`} />
      </div>

      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 max-w-2xl">
        <div>
          <label className="block text-xs font-semibold mb-1">Full Name</label>
          <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm" />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">Location / Availability</label>
          <input
            type="text"
            list="profile-kenyan-locations"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="e.g. Nairobi, Mombasa, Remote (Kenya)"
            className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
          />
          <datalist id="profile-kenyan-locations">
            {KENYAN_LOCATIONS.map((loc) => (
              <option key={loc} value={loc} />
            ))}
          </datalist>
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">Biography</label>
          <textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">Skills (comma separated)</label>
          <input type="text" value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="React, Plumbing, Swahili Voice-Over, Bookkeeping" className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm" />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">Experience</label>
          <textarea rows={2} value={experience} onChange={(e) => setExperience(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">Portfolio URL</label>
          <input type="url" value={portfolioUrl} onChange={(e) => setPortfolioUrl(e.target.value)} placeholder="https://..." className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm" />
        </div>
        <button type="submit" className="px-5 py-2.5 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] cursor-pointer">
          Save Profile
        </button>
      </form>
    </div>
  );
};

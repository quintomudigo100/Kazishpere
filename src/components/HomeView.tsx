import React, { useEffect, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { ArrowRight, Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { JOB_CATEGORIES } from '../lib/categories.ts';
import {
  formatKsh,
  PLATFORM_IMAGES,
  PLATFORM_NAME,
  PLATFORM_TAGLINE,
} from '../lib/constants.ts';
import { db } from '../lib/firebase.ts';
import { isLaunchDemoJob } from '../lib/ledger.ts';
import type { AppRoute, Job } from '../lib/types.ts';
import { SafeImage } from './ui.tsx';

export const HomeView: React.FC<{
  onNavigate: (route: AppRoute, search?: string, category?: string) => void;
}> = ({ onNavigate }) => {
  const { firebaseUser, isApprovedProvider, loginWithGoogle, signingIn } = useAuth();
  const [searchText, setSearchText] = useState('');
  const [promotedJobs, setPromotedJobs] = useState<Job[]>([]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const q = query(
          collection(db, 'jobs'),
          where('status', '==', 'PUBLISHED'),
          limit(24),
        );
        const snap = await getDocs(q);
        if (!active) return;
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as Job)
          .filter((job) => !isLaunchDemoJob(job))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setPromotedJobs(rows.sort((a, b) => Number(b.isPromoted) - Number(a.isPromoted)).slice(0, 3));
      } catch {
        // Silent fallback on landing if unindexed/empty
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    onNavigate('jobs', searchText.trim());
  };

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-slate-900">
      {/* Clean 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="text-xl font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0 cursor-pointer"
          >
            {PLATFORM_NAME}
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button type="button" onClick={() => onNavigate('ai-marketplace')} className="text-[#047857] font-semibold hover:text-[#065F46] whitespace-nowrap shrink-0 cursor-pointer">
              AI &amp; Automation
            </button>
            <button type="button" onClick={() => onNavigate('jobs')} className="hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer">
              Jobs Market
            </button>
            <button type="button" onClick={() => onNavigate('promoted')} className="hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer">
              Promoted Jobs
            </button>
            <a href="#how-escrow-works" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              How Escrow Works
            </a>
            <button type="button" onClick={() => onNavigate('cash')} className="hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer">
              Cash In / Out
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {firebaseUser ? (
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Dashboard
              </button>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void loginWithGoogle()}
                className="px-4 py-2 text-sm font-medium text-white bg-[#047857] rounded-lg hover:bg-[#065F46] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {signingIn ? 'Signing in...' : 'Sign In'}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-5 sm:px-8 py-12 sm:py-16 space-y-16">
        {/* Hero Split — items-stretch */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between gap-6 py-2">
            <div className="space-y-4">
              <p className="text-sm font-medium text-[#047857]">Kenya&apos;s Escrow-Protected Marketplace · {PLATFORM_TAGLINE}</p>
              <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.08]">
                Hire Kenyan talent and get paid in KSH with full escrow protection.
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                A unified online freelance, social media, and local short-task marketplace. Job budgets are funded upfront into independent per-worker escrow allocations, settled manually through approved Cash In / Cash Out providers.
              </p>
            </div>

            <div className="space-y-4">
              <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Search voice-over, web dev, Nairobi delivery..."
                    className="w-full h-11 pl-10 pr-4 bg-white border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#047857]/25 focus:border-[#047857]"
                  />
                </div>
                <button
                  type="submit"
                  className="h-11 px-5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  Find Jobs
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-4 text-sm">
                <button
                  type="button"
                  onClick={() => onNavigate(firebaseUser ? 'create-job' : 'jobs')}
                  className="inline-flex items-center gap-1.5 font-medium text-[#047857] hover:text-[#065F46] cursor-pointer"
                >
                  Post a Job <ArrowRight className="w-4 h-4" />
                </button>
                <span className="text-slate-300" aria-hidden="true">·</span>
                {!isApprovedProvider && (
                  <button
                    type="button"
                    onClick={() => onNavigate('cash')}
                    className="font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                  >
                    Become a Funding Provider
                  </button>
                )}
                {isApprovedProvider && (
                  <button
                    type="button"
                    onClick={() => onNavigate('provider-dashboard')}
                    className="font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                  >
                    Provider Dashboard
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[300px] sm:min-h-[380px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
              <SafeImage
                src={PLATFORM_IMAGES.heroWorkspace}
                alt="Kenyan professionals collaborating in a Nairobi coworking workspace"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </section>

        {/* 4-Column Economics Strip (full width below hero) */}
        <section className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="p-5 sm:p-6">
            <p className="text-xs font-medium text-slate-500">Job Posting Fee</p>
            <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">2% + 1 credit</p>
            <p className="text-xs text-slate-500 mt-1">Charged upfront when publishing</p>
          </div>
          <div className="p-5 sm:p-6">
            <p className="text-xs font-medium text-slate-500">Job Completion Fee</p>
            <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">5%</p>
            <p className="text-xs text-slate-500 mt-1">Deducted per approved worker</p>
          </div>
          <div className="p-5 sm:p-6">
            <p className="text-xs font-medium text-slate-500">Shared Credits</p>
            <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">KSH 5 / credit</p>
            <p className="text-xs text-slate-500 mt-1">10 free on signup & monthly</p>
          </div>
          <div className="p-5 sm:p-6">
            <p className="text-xs font-medium text-slate-500">Cash In / Cash Out</p>
            <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">2% total fee</p>
            <p className="text-xs text-slate-500 mt-1">1% platform + 1% provider</p>
          </div>
        </section>

        {/* How Escrow Works — Worked Example */}
        <section id="how-escrow-works" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 space-y-3">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
              How KaziSphere Escrow protects every worker and creator
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              No payment APIs, no blockchain, and no unverified promises. Every KSH movement is recorded in a centralized double-entry ledger with independent allocations for each worker position.
            </p>
            <div className="pt-2 space-y-2 text-sm text-slate-700">
              <p>01. Creator funds full job budget + 2% posting fee + 1 credit.</p>
              <p>02. Each accepted worker receives an isolated escrow slot.</p>
              <p>03. Workers submit deliverables including in-app playable audio.</p>
              <p>04. On approval, 95% goes to the worker and 5% to platform revenue.</p>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
            <p className="text-sm font-semibold text-slate-900 mb-4">Worked Example: 5 Workers × KSH 500</p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-2.5 text-slate-600">Total Job Escrow locked</td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">KSH 2,500</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-slate-600">Job Posting Fee (2% upfront)</td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">KSH 50</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-slate-600">Total creator wallet debit at publish</td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">KSH 2,550 + 1 credit</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-slate-600">Per approved worker payout (95% net)</td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-[#047857]">KSH 475</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-slate-600">Per worker completion fee (5%)</td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">KSH 25</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-slate-600">Total if all 5 workers complete</td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-700">KSH 2,375 workers · KSH 125 fee</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Popular Categories Grid */}
        <section className="space-y-5">
          <div className="flex items-end justify-between gap-4">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Explore Work Categories</h2>
            <button
              type="button"
              onClick={() => onNavigate('jobs')}
              className="text-sm font-medium text-[#047857] hover:underline whitespace-nowrap cursor-pointer"
            >
              Browse all jobs
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              { title: 'AI & Automation', sub: 'AI Agents · Chatbots · Zapier/n8n · AI Video & Audio', img: PLATFORM_IMAGES.aiAutomation, mode: 'AI Talent & Jobs Hub', route: 'ai-marketplace' as AppRoute, category: 'AI & Automation' },
              { title: 'Online Jobs', sub: 'Technology & IT · Digital Services · Data Science', img: PLATFORM_IMAGES.webDesign, mode: 'Remote & Digital', route: 'jobs' as AppRoute, category: 'Online Jobs' },
              { title: 'Offline Jobs', sub: 'Construction · Agriculture · Transport & Logistics', img: PLATFORM_IMAGES.logistics, mode: 'On-Site Kenya', route: 'jobs' as AppRoute, category: 'Offline Jobs' },
              { title: 'Social Media Jobs', sub: 'Content Creation · TikTok · Instagram · YouTube', img: PLATFORM_IMAGES.socialMedia, mode: 'Legitimate Only', route: 'jobs' as AppRoute, category: 'Social Media Jobs' },
            ].map((cat) => (
              <button
                key={cat.title}
                type="button"
                onClick={() => onNavigate(cat.route, '', cat.route === 'jobs' ? cat.category : undefined)}
                className="group text-left bg-white border border-slate-200 rounded-xl overflow-hidden hover:border-slate-300 transition-colors cursor-pointer"
              >
                <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                  <SafeImage
                    src={cat.img}
                    alt={cat.title}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                  />
                </div>
                <div className="p-4">
                  <p className="text-xs text-slate-500">{cat.mode}</p>
                  <p className="text-base font-semibold text-slate-900 mt-0.5">{cat.title}</p>
                  <p className="text-xs text-slate-500 mt-1">{cat.sub}</p>
                </div>
              </button>
            ))}
          </div>

          {/* All Work Sectors */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-900">All {JOB_CATEGORIES.length} Job Categories on KaziSphere</p>
              <p className="text-xs text-slate-500">Click any sector to browse filtered opportunities</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {JOB_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() =>
                    cat.id === 'ai-and-automation'
                      ? onNavigate('ai-marketplace')
                      : onNavigate('jobs', '', cat.name)
                  }
                  className="text-left p-3 rounded-lg border border-slate-200 hover:border-[#047857] hover:bg-emerald-50/30 transition-colors cursor-pointer"
                >
                  <p className="text-xs font-semibold text-slate-900">{cat.name}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {cat.subcategories.length} specialties · {cat.defaultLocationType}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Live Jobs Preview */}
        {promotedJobs.length > 0 && (
          <section className="space-y-5">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Featured & Recent Listings</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {promotedJobs.map((job) => (
                <button
                  key={job.id}
                  type="button"
                  onClick={() => onNavigate('jobs')}
                  className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors cursor-pointer flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      {job.isPromoted && <span className="font-semibold text-[#B45309]">Promoted</span>}
                      {job.isPromoted && <span aria-hidden="true">·</span>}
                      <span>{job.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{job.location}</span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 mt-1.5">{job.title}</h3>
                    <p className="text-sm text-slate-600 mt-1 line-clamp-2">{job.description}</p>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                    <span className="font-mono tabular-nums font-semibold text-[#047857]">
                      {formatKsh(job.paymentPerWorker)} / worker
                    </span>
                    <span className="text-slate-500 font-mono tabular-nums">
                      {job.remainingPositions} of {job.workersRequired} open
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-8">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <p>{PLATFORM_NAME} — {PLATFORM_TAGLINE} · Centralized KSH ledger (Maximum supply: KSH 1,000,000,000,000)</p>
          <div className="flex items-center gap-5">
            <button type="button" onClick={() => onNavigate('jobs')} className="hover:text-slate-900 cursor-pointer">Jobs Market</button>
            <button type="button" onClick={() => onNavigate('cash')} className="hover:text-slate-900 cursor-pointer">Cash In / Out</button>
            <button type="button" onClick={() => onNavigate('explorer')} className="hover:text-slate-900 cursor-pointer">Explorer</button>
          </div>
        </div>
      </footer>
    </div>
  );
};

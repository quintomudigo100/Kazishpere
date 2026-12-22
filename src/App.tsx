import React, { useMemo, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  BadgeDollarSign,
  Bell,
  Bot,
  Briefcase,
  Coins,
  FilePlus2,
  FolderKanban,
  Home,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Search,
  Shield,
  Sparkles,
  UserCircle,
  Wallet,
  X,
} from 'lucide-react';
import { AdManagerView } from './components/AdManagerView.tsx';
import { AiMarketplaceView } from './components/AiMarketplaceView.tsx';
import { CashMarketplaceView } from './components/CashMarketplaceView.tsx';
import { CreateJobView } from './components/CreateJobView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import {
  AdminDashboardView,
  ExplorerView,
  RevenueView,
} from './components/ExplorerRevenueAdminViews.tsx';
import { HomeView } from './components/HomeView.tsx';
import { JobsMarketView } from './components/JobsMarketView.tsx';
import { MyApplicationsView, MyJobsCreatorView } from './components/MyWorkViews.tsx';
import { ProviderDashboardView } from './components/ProviderDashboardView.tsx';
import {
  EscrowOverviewView,
  MessagesView,
  NotificationsView,
  ProfileView,
} from './components/SocialProfileViews.tsx';
import { ErrorBoundary, InlineNotice } from './components/ui.tsx';
import { CreditsView, WalletView } from './components/WalletCreditsView.tsx';
import { AuthProvider, useAuth } from './contexts/AuthContext.tsx';
import { formatKsh, PLATFORM_NAME, PLATFORM_TAGLINE } from './lib/constants.ts';
import type { AppRoute } from './lib/types.ts';

interface NavItem {
  id: AppRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

const PUBLIC_ROUTES: ReadonlySet<AppRoute> = new Set(['home', 'jobs', 'ai-marketplace', 'promoted']);

const ROUTE_TITLES: Record<AppRoute, string> = {
  home: 'Home',
  dashboard: 'Dashboard',
  jobs: 'Jobs Market',
  'ai-marketplace': 'AI & Automation',
  promoted: 'Promoted Jobs',
  'create-job': 'Create Job',
  'my-applications': 'My Applications',
  'my-jobs': 'My Jobs',
  escrow: 'Escrow',
  cash: 'Cash In / Out',
  'provider-dashboard': 'Provider Dashboard',
  wallet: 'Wallet',
  credits: 'Credit Wallet',
  ads: 'Ad Manager',
  messages: 'Messages',
  notifications: 'Notifications',
  profile: 'Profile',
  explorer: 'Transaction Explorer',
  revenue: 'Revenue',
  admin: 'Admin Dashboard',
};

const SignInGate: React.FC<{ title: string }> = ({ title }) => {
  const { loginWithGoogle, signingIn, authError } = useAuth();
  return (
    <div className="mx-auto max-w-md py-16">
      <div className="border border-slate-200 bg-white p-8">
        <div className="text-xs font-medium uppercase tracking-[0.14em] text-slate-500">
          Account required
        </div>
        <h2 className="mt-2 font-display text-2xl font-semibold text-slate-900">
          Sign in to open {title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Your KaziSphere wallet, escrow allocations, credit balance, and transactions are linked
          to your verified Google account. New accounts receive 10 free credits immediately.
        </p>
        {authError ? (
          <div className="mt-4">
            <InlineNotice kind="error" message={authError} />
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => void loginWithGoogle()}
          disabled={signingIn}
          className="mt-6 w-full bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-800 disabled:opacity-60"
        >
          {signingIn ? 'Signing in...' : 'Continue with Google'}
        </button>
      </div>
    </div>
  );
};

const AppShell: React.FC = () => {
  const {
    authReady,
    firebaseUser,
    account,
    creditWallet,
    unreadNotifications,
    isAdmin,
    isApprovedProvider,
    signingIn,
    loginWithGoogle,
    logout,
  } = useAuth();

  const [route, setRoute] = useState<AppRoute>('home');
  const [jobSearch, setJobSearch] = useState('');
  const [jobCategory, setJobCategory] = useState('ALL');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNavigate = (nextRoute: AppRoute, search?: string, category?: string) => {
    if (typeof search === 'string') {
      setJobSearch(search);
    } else if (nextRoute !== 'jobs' && nextRoute !== 'promoted') {
      setJobSearch('');
    }
    if (typeof category === 'string') {
      setJobCategory(category);
    } else if (nextRoute !== 'jobs' && nextRoute !== 'promoted') {
      setJobCategory('ALL');
    }
    setRoute(nextRoute);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const navGroups = useMemo(() => {
    const groups: { title: string; items: NavItem[] }[] = [
      {
        title: 'Marketplace',
        items: [
          { id: 'home', label: 'Home', icon: Home },
          { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
          { id: 'jobs', label: 'Jobs Market', icon: Briefcase },
          { id: 'ai-marketplace', label: 'AI & Automation', icon: Bot },
          { id: 'promoted', label: 'Promoted Jobs', icon: Sparkles },
          { id: 'create-job', label: 'Create Job', icon: FilePlus2 },
          { id: 'my-applications', label: 'My Applications', icon: FolderKanban },
          { id: 'my-jobs', label: 'My Jobs', icon: Briefcase },
          { id: 'escrow', label: 'Escrow', icon: LockKeyhole },
        ],
      },
      {
        title: 'Finance',
        items: [
          { id: 'cash', label: 'Cash In / Out', icon: ArrowLeftRight },
          ...(isApprovedProvider
            ? [
                {
                  id: 'provider-dashboard' as AppRoute,
                  label: 'Provider Dashboard',
                  icon: BadgeDollarSign,
                },
              ]
            : []),
          { id: 'wallet', label: 'Wallet', icon: Wallet },
          { id: 'credits', label: 'Credit Wallet', icon: Coins },
          { id: 'ads', label: 'Ad Manager', icon: Megaphone },
        ],
      },
      {
        title: 'Account',
        items: [
          { id: 'messages', label: 'Messages', icon: MessageSquare },
          {
            id: 'notifications',
            label: 'Notifications',
            icon: Bell,
            badge: unreadNotifications > 0 ? unreadNotifications : undefined,
          },
          { id: 'profile', label: 'Profile', icon: UserCircle },
          { id: 'explorer', label: 'Explorer', icon: Search },
        ],
      },
    ];

    if (isAdmin) {
      groups.push({
        title: 'Administration',
        items: [
          { id: 'revenue', label: 'Revenue', icon: BadgeDollarSign },
          { id: 'admin', label: 'Admin', icon: Shield },
        ],
      });
    }

    return groups;
  }, [isAdmin, isApprovedProvider, unreadNotifications]);

  if (route === 'home') {
    return <HomeView onNavigate={handleNavigate} />;
  }

  const renderMainContent = () => {
    if (!authReady && !PUBLIC_ROUTES.has(route)) {
      return (
        <div className="py-16 text-center text-sm text-slate-500">
          Loading your KaziSphere account...
        </div>
      );
    }

    if (!firebaseUser && !PUBLIC_ROUTES.has(route)) {
      return <SignInGate title={ROUTE_TITLES[route]} />;
    }

    switch (route) {
      case 'dashboard':
        return <DashboardView onNavigate={handleNavigate} />;
      case 'jobs':
        return (
          <JobsMarketView
            key={`jobs-${jobSearch}-${jobCategory}`}
            initialSearch={jobSearch}
            initialCategory={jobCategory}
            onNavigate={handleNavigate}
          />
        );
      case 'ai-marketplace':
        return <AiMarketplaceView onNavigate={handleNavigate} />;
      case 'promoted':
        return (
          <JobsMarketView
            key={`promoted-${jobSearch}-${jobCategory}`}
            promotedOnly
            initialSearch={jobSearch}
            initialCategory={jobCategory}
            onNavigate={handleNavigate}
          />
        );
      case 'create-job':
        return <CreateJobView onNavigate={handleNavigate} />;
      case 'my-applications':
        return <MyApplicationsView onNavigate={handleNavigate} />;
      case 'my-jobs':
        return <MyJobsCreatorView onNavigate={handleNavigate} />;
      case 'escrow':
        return <EscrowOverviewView />;
      case 'cash':
        return <CashMarketplaceView onNavigate={handleNavigate} />;
      case 'provider-dashboard':
        if (!isApprovedProvider) {
          return (
            <div className="mx-auto max-w-lg py-10">
              <InlineNotice
                kind="info"
                message="Approved Funding Provider status is required to open the Provider Dashboard. Apply from the Cash In / Out page."
              />
              <button
                type="button"
                onClick={() => handleNavigate('cash')}
                className="mt-4 bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
              >
                Open Cash In / Out
              </button>
            </div>
          );
        }
        return <ProviderDashboardView />;
      case 'wallet':
        return <WalletView onNavigate={handleNavigate} />;
      case 'credits':
        return <CreditsView />;
      case 'ads':
        return <AdManagerView />;
      case 'messages':
        return <MessagesView />;
      case 'notifications':
        return <NotificationsView />;
      case 'profile':
        return <ProfileView />;
      case 'explorer':
        return <ExplorerView />;
      case 'revenue':
        if (!isAdmin) {
          return (
            <div className="mx-auto max-w-lg py-10">
              <InlineNotice
                kind="error"
                message="Access denied. Platform revenue records are restricted to administrators."
              />
            </div>
          );
        }
        return <RevenueView />;
      case 'admin':
        if (!isAdmin) {
          return (
            <div className="mx-auto max-w-lg py-10">
              <InlineNotice
                kind="error"
                message="Access denied. Administrative tools are restricted to authorized administrators."
              />
            </div>
          );
        }
        return <AdminDashboardView />;
      default:
        return <DashboardView onNavigate={handleNavigate} />;
    }
  };

  const renderNavItems = () => (
    <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
      {navGroups.map((group) => (
        <div key={group.title}>
          <div className="px-2.5 text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
            {group.title}
          </div>
          <nav className="mt-2 space-y-0.5" aria-label={group.title}>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`flex w-full items-center justify-between px-2.5 py-2 text-left text-sm transition-colors ${
                    active
                      ? 'bg-emerald-50 font-medium text-emerald-800'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-700' : 'text-slate-400'}`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge ? (
                    <span className="ml-2 font-mono text-xs font-medium text-emerald-700 tabular-nums">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>
      ))}
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F8F9FB] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex lg:sticky lg:top-0 lg:h-screen">
        <div className="flex h-14 items-center border-b border-slate-200 px-5">
          <button
            type="button"
            onClick={() => handleNavigate('home')}
            className="flex flex-col items-start text-left"
          >
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              {PLATFORM_NAME}
            </span>
            <span className="text-[10px] tracking-wide text-slate-500">{PLATFORM_TAGLINE}</span>
          </button>
        </div>

        {renderNavItems()}

        <div className="border-t border-slate-200 p-4">
          {firebaseUser ? (
            <div className="space-y-2.5">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-slate-900">
                  {account?.fullName || firebaseUser.displayName || 'Member'}
                </div>
                <div className="truncate text-xs text-slate-500">
                  {isAdmin
                    ? 'Administrator'
                    : isApprovedProvider
                      ? 'Approved Funding Provider'
                      : firebaseUser.email}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void logout()}
                className="flex w-full items-center justify-center gap-2 border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void loginWithGoogle()}
              disabled={signingIn}
              className="w-full bg-emerald-700 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {signingIn ? 'Signing in...' : 'Sign in'}
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col bg-white border-r border-slate-200">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
              <span className="font-display text-lg font-bold tracking-tight text-slate-900">
                {PLATFORM_NAME}
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavItems()}
            <div className="border-t border-slate-200 p-4">
              {firebaseUser ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void logout();
                  }}
                  className="flex w-full items-center justify-center gap-2 border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void loginWithGoogle();
                  }}
                  className="w-full bg-emerald-700 px-3 py-2 text-xs font-medium text-white"
                >
                  Sign in with Google
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="p-1.5 text-slate-600 hover:text-slate-900 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0 text-sm">
              <button
                type="button"
                onClick={() => handleNavigate('home')}
                className="hidden text-slate-400 hover:text-slate-700 sm:inline"
              >
                {PLATFORM_NAME}
              </button>
              <span className="hidden text-slate-300 sm:inline">/</span>
              <span className="truncate font-medium text-slate-900">{ROUTE_TITLES[route]}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-5 shrink-0">
            {firebaseUser && account ? (
              <>
                <button
                  type="button"
                  onClick={() => handleNavigate('wallet')}
                  className="hidden text-xs text-slate-600 hover:text-emerald-700 sm:flex sm:items-center sm:gap-1.5"
                >
                  <span className="text-slate-400">Wallet</span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {formatKsh(account.kshBalance)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('credits')}
                  className="hidden text-xs text-slate-600 hover:text-emerald-700 md:flex md:items-center md:gap-1.5"
                >
                  <span className="text-slate-400">Credits</span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {creditWallet?.availableCredits ?? 0}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('notifications')}
                  className="relative p-1.5 text-slate-500 hover:text-slate-900"
                  aria-label="Notifications"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotifications > 0 ? (
                    <span className="absolute -right-0.5 -top-0.5 font-mono text-[10px] font-semibold text-emerald-700 tabular-nums">
                      {unreadNotifications}
                    </span>
                  ) : null}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void loginWithGoogle()}
                disabled={signingIn}
                className="bg-emerald-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {signingIn ? 'Signing in...' : 'Sign in'}
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-20 lg:px-8 lg:py-8 lg:pb-12">
          {renderMainContent()}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid h-14 grid-cols-5 border-t border-slate-200 bg-white lg:hidden"
        aria-label="Mobile navigation"
      >
        {(
          [
            { id: 'home', label: 'Home', icon: Home },
            { id: 'jobs', label: 'Jobs', icon: Briefcase },
            { id: 'wallet', label: 'Wallet', icon: Wallet },
            { id: 'escrow', label: 'Escrow', icon: LockKeyhole },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = route === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] ${
                active ? 'font-medium text-emerald-700' : 'text-slate-500'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] text-slate-500"
        >
          <Menu className="h-4 w-4" />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
};

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <AppShell />
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

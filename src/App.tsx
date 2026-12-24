import { useCallback, useEffect, useState } from 'react';
import { AuthModal } from './components/AuthModal';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallModal } from './components/PWAInstallModal';
import { usePWAInstall } from './hooks/usePWAInstall';
import { checkoutPlan, fetchLeads, fetchMe, setAuthToken } from './lib/api';
import type { Lead, UserProfile, UserTier } from './lib/types';
import { AdminPage } from './pages/AdminPage';
import { DailyHubPage } from './pages/DailyHubPage';
import { LandingPage } from './pages/LandingPage';
import { LeadDetailPage } from './pages/LeadDetailPage';
import { LegalAndGuidePage } from './pages/LegalAndGuidePage';
import { MarketplacePage } from './pages/MarketplacePage';
import { ProfilePage } from './pages/ProfilePage';
import { ProposalsListPage } from './pages/ProposalsListPage';
import { SuperAdminPage } from './pages/SuperAdminPage';
import { ProposalWorkspacePage } from './pages/ProposalWorkspacePage';

export default function App() {
  const [path, setPath] = useState<string>(() => window.location.pathname || '/');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [leadsLoading, setLeadsLoading] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);

  const pwa = usePWAInstall();

  const navigate = useCallback((to: string) => {
    const [withoutHash, hash] = to.split('#');
    const [rawPathname, query] = (withoutHash || '/').split('?');
    const nextPathname = rawPathname || '/';
    const fullUrl = `${nextPathname}${query ? `?${query}` : ''}${hash ? `#${hash}` : ''}`;

    if (fullUrl !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.pushState({}, '', fullUrl);
      setPath(nextPathname);
    }

    if (hash) {
      window.requestAnimationFrame(() => {
        const el = document.getElementById(hash);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
      return;
    }

    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  useEffect(() => {
    const onPopState = () => setPath(window.location.pathname || '/');
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const refreshLeads = useCallback(async () => {
    setLeadsLoading(true);
    try {
      const res = await fetchLeads('public');
      setLeads(res.leads);
    } catch {
      // Keep existing cached state if offline or transient error
    } finally {
      setLeadsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMe()
      .then((res) => {
        setUser(res.user);
        setIsAdmin(res.isAdmin);
        setIsSuperAdmin(Boolean(res.isSuperAdmin || res.user?.is_super_admin));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshLeads();
  }, [refreshLeads, user?.tier, isAdmin]);

  function handleAuthenticated(authenticatedUser: UserProfile, adminFlag: boolean) {
    setUser(authenticatedUser);
    setIsAdmin(adminFlag);
    setIsSuperAdmin(Boolean(authenticatedUser.is_super_admin));
  }

  function handleSignOut() {
    setAuthToken(null);
    setUser(null);
    setIsAdmin(false);
    setIsSuperAdmin(false);
    navigate('/');
  }

  async function handleSelectPlanFromLanding(tier: UserTier) {
    try {
      const res = await checkoutPlan(tier);
      if (res.checkoutUrl) {
        window.location.href = res.checkoutUrl;
        return;
      }
      if (res.user) {
        setUser(res.user);
        navigate('/leads');
      }
    } catch {
      navigate('/profile');
    }
  }

  function handleOpenInstall() {
    if (pwa.isInstallable) {
      pwa.install().catch(() => setInstallModalOpen(true));
      return;
    }
    setInstallModalOpen(true);
  }

  function renderRoute() {
    if (path === '/' || path === '') {
      return (
        <LandingPage
          leads={leads}
          user={user}
          navigate={navigate}
          onOpenAuth={() => setAuthModalOpen(true)}
          onSelectPlan={handleSelectPlanFromLanding}
          isInstalled={pwa.isInstalled}
          onOpenInstall={handleOpenInstall}
        />
      );
    }

    if (path === '/daily-hub') {
      return (
        <DailyHubPage
          leads={leads}
          user={user}
          isAdmin={isAdmin}
          navigate={navigate}
          onOpenAuth={() => setAuthModalOpen(true)}
          onUserUpdated={(updated) => setUser(updated)}
          onQuotaUpdated={(remaining) =>
            setUser((prev) => (prev ? { ...prev, proposals_remaining: remaining } : prev))
          }
        />
      );
    }

    if (path === '/leads') {
      return (
        <MarketplacePage
          leads={leads}
          loading={leadsLoading}
          user={user}
          navigate={navigate}
          onOpenAuth={() => setAuthModalOpen(true)}
        />
      );
    }

    const leadMatch = path.match(/^\/leads\/([^/]+)$/);
    if (leadMatch) {
      return (
        <LeadDetailPage
          leadId={decodeURIComponent(leadMatch[1])}
          user={user}
          isAdmin={isAdmin}
          navigate={navigate}
          onOpenAuth={() => setAuthModalOpen(true)}
          onQuotaUpdated={(remaining) =>
            setUser((prev) => (prev ? { ...prev, proposals_remaining: remaining } : prev))
          }
        />
      );
    }

    if (path === '/proposals') {
      return (
        <ProposalsListPage
          user={user}
          navigate={navigate}
          onOpenAuth={() => setAuthModalOpen(true)}
        />
      );
    }

    const proposalMatch = path.match(/^\/proposals\/([^/]+)$/);
    if (proposalMatch) {
      return (
        <ProposalWorkspacePage
          proposalId={decodeURIComponent(proposalMatch[1])}
          user={user}
          navigate={navigate}
          onOpenAuth={() => setAuthModalOpen(true)}
        />
      );
    }

    if (path === '/profile') {
      return (
        <ProfilePage
          user={user}
          isAdmin={isAdmin}
          onUserUpdated={(updated) => setUser(updated)}
          onOpenAuth={() => setAuthModalOpen(true)}
          onSignOut={handleSignOut}
        />
      );
    }

    if (path === '/superadmin') {
      return (
        <SuperAdminPage
          isSuperAdmin={isSuperAdmin}
          onOpenAuth={() => setAuthModalOpen(true)}
        />
      );
    }

    if (path === '/admin') {
      return (
        <AdminPage
          isAdmin={isAdmin}
          navigate={navigate}
          onAdminAuthenticated={(adminUser) => {
            setUser(adminUser);
            setIsAdmin(true);
          }}
          onLeadsChanged={refreshLeads}
        />
      );
    }

    if (path === '/manual') {
      return (
        <LegalAndGuidePage
          page="manual"
          navigate={navigate}
          isInstalled={pwa.isInstalled}
          onOpenInstall={handleOpenInstall}
        />
      );
    }

    if (path === '/privacy') {
      return (
        <LegalAndGuidePage
          page="privacy"
          navigate={navigate}
          isInstalled={pwa.isInstalled}
          onOpenInstall={handleOpenInstall}
        />
      );
    }

    if (path === '/terms') {
      return (
        <LegalAndGuidePage
          page="terms"
          navigate={navigate}
          isInstalled={pwa.isInstalled}
          onOpenInstall={handleOpenInstall}
        />
      );
    }

    return (
      <LandingPage
        leads={leads}
        user={user}
        navigate={navigate}
        onOpenAuth={() => setAuthModalOpen(true)}
        onSelectPlan={handleSelectPlanFromLanding}
        isInstalled={pwa.isInstalled}
        onOpenInstall={handleOpenInstall}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FA] text-slate-950">
      <Navbar
        currentPath={path}
        navigate={navigate}
        user={user}
        isAdmin={isAdmin}
        isSuperAdmin={isSuperAdmin}
        onOpenAuth={() => setAuthModalOpen(true)}
        onSignOut={handleSignOut}
      />

      <main className="flex-1">{renderRoute()}</main>

      <Footer
        navigate={navigate}
        user={user}
        onOpenAuth={() => setAuthModalOpen(true)}
        isInstalled={pwa.isInstalled}
        onOpenInstall={handleOpenInstall}
      />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
        navigate={navigate}
      />

      <PWAInstallModal
        open={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
        isInstallable={pwa.isInstallable}
        isInstalled={pwa.isInstalled}
        isIOS={pwa.isIOS}
        onInstall={pwa.install}
      />

      <OfflineIndicator />
    </div>
  );
}

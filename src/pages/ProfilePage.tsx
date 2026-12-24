import { KeyRound, LogOut, Package, Plus, Save, Upload, X } from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { BidVaultPanel, SavedVaultPanel } from '../components/VaultPanels';
import { checkoutPlan, openBillingPortal, purchaseLeadPack, updateProfile } from '../lib/api';
import { optimizeImageToWebp } from '../lib/image';
import { SUGGESTED_VOCATIONS, type ServiceTag, type UserProfile, type UserTier } from '../lib/types';

interface ProfilePageProps {
  user: UserProfile | null;
  isAdmin: boolean;
  onUserUpdated: (user: UserProfile) => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
}

export function ProfilePage({
  user,
  isAdmin,
  onUserUpdated,
  onOpenAuth,
  onSignOut,
}: ProfilePageProps) {
  const [name, setName] = useState('');
  const [agencyName, setAgencyName] = useState('');
  const [agencyLogoUrl, setAgencyLogoUrl] = useState('');
  const [services, setServices] = useState<ServiceTag[]>([]);
  const [customVocationInput, setCustomVocationInput] = useState('');
  const [minBudget, setMinBudget] = useState<number>(3500);
  const [targetNiches, setTargetNiches] = useState('');
  const [targetLocations, setTargetLocations] = useState('');
  const [portfolioSummary, setPortfolioSummary] = useState('');

  const [saving, setSaving] = useState(false);
  const [switchingTier, setSwitchingTier] = useState<UserTier | null>(null);
  const [buyingPack, setBuyingPack] = useState(false);
  const [openingPortal, setOpeningPortal] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<'profile' | 'bid-vault' | 'saved-vault'>('profile');

  useEffect(() => {
    if (!user) return;
    setName(user.name || '');
    setAgencyName(user.agency_name || '');
    setAgencyLogoUrl(user.agency_logo_url || '');
    setServices(user.services || []);
    setMinBudget(user.min_budget ?? 3500);
    setTargetNiches(user.target_niches || '');
    setTargetLocations(user.target_locations || '');
    setPortfolioSummary(user.portfolio_summary || '');
  }, [user?.id]);

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-slate-950">Agency Profile &amp; Preferences</h1>
        <p className="mt-2 text-sm text-slate-600">
          Sign in to configure your services, minimum project budget, white-label WebP logo, and
          portfolio proof injected into generated proposals.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-6 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800"
        >
          Sign In with Email Code
        </button>
      </div>
    );
  }

  function toggleService(tag: ServiceTag) {
    const clean = tag.trim();
    if (!clean) return;
    setServices((prev) =>
      prev.some((t) => t.toLowerCase() === clean.toLowerCase())
        ? prev.filter((t) => t.toLowerCase() !== clean.toLowerCase())
        : [...prev, clean].slice(0, 12)
    );
  }

  function handleAddCustomVocation() {
    const parts = customVocationInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    setServices((prev) => {
      const next = [...prev];
      for (const part of parts) {
        if (!next.some((t) => t.toLowerCase() === part.toLowerCase()) && next.length < 12) {
          next.push(part);
        }
      }
      return next;
    });
    setCustomVocationInput('');
  }

  async function handleLogoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const webpDataUrl = await optimizeImageToWebp(file);
      setAgencyLogoUrl(webpDataUrl);
      setNotice('Logo optimized to WebP. Click Save Agency Profile to store.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to optimize image.');
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await updateProfile({
        name,
        agency_name: agencyName,
        agency_logo_url: agencyLogoUrl,
        services,
        min_budget: Number(minBudget) || 0,
        target_niches: targetNiches,
        target_locations: targetLocations,
        portfolio_summary: portfolioSummary,
      });
      if (res.user) {
        onUserUpdated(res.user);
      }
      setNotice('Agency profile and global targeting preferences saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setSaving(false);
    }
  }

  async function handleTierChange(tier: UserTier) {
    setSwitchingTier(tier);
    setError('');
    setNotice('');
    try {
      const res = await checkoutPlan(tier);
      if (res.checkoutUrl) {
        window.location.href = res.checkoutUrl;
        return;
      }
      if (res.user) {
        onUserUpdated(res.user);
        setNotice(`Plan updated to ${tier}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch plan.');
    } finally {
      setSwitchingTier(null);
    }
  }

  async function handleOpenBillingPortal() {
    setOpeningPortal(true);
    setError('');
    setNotice('');
    try {
      const res = await openBillingPortal();
      if (res.portalUrl) {
        window.location.href = res.portalUrl;
        return;
      }
      setError('Stripe did not return a billing portal URL.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open billing portal.');
    } finally {
      setOpeningPortal(false);
    }
  }

  async function handleBuyLeadPack() {
    setBuyingPack(true);
    setError('');
    setNotice('');
    try {
      const res = await purchaseLeadPack();
      if (res.checkoutUrl) {
        window.location.href = res.checkoutUrl;
        return;
      }
      if (res.user) {
        onUserUpdated(res.user);
        setNotice('Added 10 qualified lead pack credits ($300 lot · $30/lead).');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process lead pack order.');
    } finally {
      setBuyingPack(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {user.email} · {isAdmin ? 'Admin Session' : `${user.tier} Tier`}
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
            Agency Profile &amp; Subscription
          </h1>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>

      {error && (
        <div className="p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-md">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md">
          {notice}
        </div>
      )}

      {/* Settings tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(
          [
            { id: 'profile' as const, label: 'Agency Profile' },
            { id: 'bid-vault' as const, label: 'Bid Vault (Optional)' },
            { id: 'saved-vault' as const, label: 'Saved Vault' },
          ]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveTab(tab.id);
              setError('');
              setNotice('');
            }}
            className={`px-4 py-2 text-xs font-semibold rounded-md border ${
              activeTab === tab.id
                ? 'bg-blue-700 text-white border-blue-700'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'profile' && (
        <>
          {/* Agency Profile Form */}
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 space-y-6"
          >
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-950">
            White-Label Branding &amp; Match Calibration
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Used to calculate live Personalized Match Scores across the marketplace and injected
            directly into generated PDF proposals and outreach scripts.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <label htmlFor="prof-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Your Name
            </label>
            <input
              id="prof-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Jordan Rivera"
              className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          <div>
            <label htmlFor="prof-agency" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Agency / Consultancy Name
            </label>
            <input
              id="prof-agency"
              type="text"
              value={agencyName}
              onChange={(e) => setAgencyName(e.target.value)}
              placeholder="Northbound Digital & AI"
              className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>
        </div>

        {/* WebP Logo Upload */}
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-slate-700">
            White-Label PDF Logo (auto-optimized to WebP)
          </span>
          <div className="flex flex-wrap items-center gap-4">
            {agencyLogoUrl ? (
              <div className="p-2 border border-slate-200 rounded-md bg-slate-50">
                <img
                  src={agencyLogoUrl}
                  alt="Agency logo preview"
                  referrerPolicy="no-referrer"
                  className="h-10 w-auto max-w-[160px] object-contain"
                />
              </div>
            ) : (
              <div className="h-14 px-4 border border-dashed border-slate-300 rounded-md flex items-center text-xs text-slate-500">
                No logo uploaded
              </div>
            )}
            <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Upload Logo
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleLogoUpload}
                className="sr-only"
              />
            </label>
            {agencyLogoUrl && (
              <button
                type="button"
                onClick={() => setAgencyLogoUrl('')}
                className="text-xs font-medium text-slate-500 hover:text-red-700"
              >
                Remove
              </button>
            )}
          </div>
        </div>

        {/* Open Vocations, Trades & Services */}
        <div className="space-y-2.5">
          <div>
            <span className="block text-xs font-semibold text-slate-700">
              Vocations, Trades &amp; Services Offered (Any Industry Worldwide)
            </span>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Add your exact trade, profession, or consulting specialty—or pick from broad
              categories below.
            </p>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={customVocationInput}
              onChange={(e) => setCustomVocationInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomVocation();
                }
              }}
              placeholder="Add any vocation (e.g. Bathroom Fitting, Yoga Studio, Copywriting, Plumbing, Accounting)"
              className="flex-1 px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
            <button
              type="button"
              onClick={handleAddCustomVocation}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>

          {services.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {services.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleService(tag)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-blue-700 text-white hover:bg-blue-800 transition-colors whitespace-nowrap"
                >
                  {tag}
                  <X className="w-3 h-3" />
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] text-slate-500 mr-1">Broad categories:</span>
            {SUGGESTED_VOCATIONS.map((tag) => {
              const active = services.some((s) => s.toLowerCase() === tag.toLowerCase());
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleService(tag)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>

        {/* Global Niches, Locations & Minimum Budget */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="prof-niches" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Target Niches / Trades (Global)
            </label>
            <input
              id="prof-niches"
              type="text"
              value={targetNiches}
              onChange={(e) => setTargetNiches(e.target.value)}
              placeholder="e.g. yoga studios, bathroom fitting, copywriting"
              className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          <div>
            <label htmlFor="prof-locations" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Target Cities / Countries
            </label>
            <input
              id="prof-locations"
              type="text"
              value={targetLocations}
              onChange={(e) => setTargetLocations(e.target.value)}
              placeholder="e.g. Playa del Carmen, Edinburgh, France, Remote"
              className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          <div>
            <label htmlFor="prof-budget" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Minimum Project Budget (USD)
            </label>
            <input
              id="prof-budget"
              type="number"
              min={0}
              step={250}
              value={minBudget}
              onChange={(e) => setMinBudget(Number(e.target.value))}
              className="w-full px-3.5 py-2 font-mono text-sm bg-white border border-slate-300 rounded-md text-slate-950 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>
        </div>

        {/* Portfolio Proof Summary */}
        <div>
          <label htmlFor="prof-portfolio" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Agency Portfolio &amp; Case Study Summary (injected into Gemini proposals)
          </label>
          <textarea
            id="prof-portfolio"
            rows={4}
            value={portfolioSummary}
            onChange={(e) => setPortfolioSummary(e.target.value)}
            placeholder="Example: 7-person Austin agency specializing in multi-location healthcare SEO, AEO schema architecture, and 24/7 AI voice receptionists. Recently recovered $240k/yr in missed calls for a 5-clinic dental group."
            className="w-full p-3 text-sm bg-white border border-slate-300 rounded-md text-slate-950 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-700"
          />
        </div>

        <div className="pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-md hover:bg-blue-700 disabled:opacity-60 transition-colors"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving Profile...' : 'Save Agency Profile'}
          </button>
        </div>
      </form>

      {/* Subscription Tier Management */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-950">
              Subscription Plan &amp; Proposal Quota
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Current tier: <strong className="text-slate-900">{user.tier}</strong> · Remaining PDF
              quota:{' '}
              <strong className="font-mono text-slate-900 tabular-nums">
                {isAdmin || user.tier === 'Agency' ? 'Unlimited' : user.proposals_remaining}
              </strong>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(
            [
              {
                tier: 'Free' as UserTier,
                label: 'Free Preview',
                price: '$0',
                desc: 'Preview & Match: 1 full sample lead, redacted preview feed, and interactive ROI calculator. No credit card required.',
              },
              {
                tier: 'Solo' as UserTier,
                label: 'Solo Studio',
                price: '$79/mo',
                desc: 'Marketplace & AI Pitch Studio: full lead access, Match Scores, pipeline tracker, unlimited Email Pitches & Outreach Scripts, and up to 20 AI Proposal PDFs/month. Dedicated 10-lead packs ($300) sold separately.',
              },
              {
                tier: 'Agency' as UserTier,
                label: 'Agency Studio (BYOK)',
                price: '$197/mo',
                desc: 'White-Label Agency & BYOK: everything in Solo Studio plus your own server-side Gemini API key, custom WebP logo, and saved portfolio. Dedicated 10-lead packs ($300) are optional add-ons.',
              },
            ] as const
          ).map((plan) => {
            const current = user.tier === plan.tier;
            return (
              <div
                key={plan.tier}
                className={`p-5 rounded-md border flex flex-col justify-between gap-4 ${
                  current ? 'border-blue-700 bg-blue-50/30' : 'border-slate-200 bg-white'
                }`}
              >
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-display text-base font-bold text-slate-950">
                      {plan.label}
                    </h3>
                    <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {plan.price}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-600 leading-relaxed">{plan.desc}</p>
                </div>
                <button
                  type="button"
                  disabled={current || switchingTier !== null}
                  onClick={() => handleTierChange(plan.tier)}
                  className={`w-full py-2 px-3 text-xs font-semibold rounded-md transition-colors ${
                    current
                      ? 'bg-slate-200 text-slate-600 cursor-default'
                      : 'bg-slate-900 text-white hover:bg-blue-700 disabled:opacity-50'
                  }`}
                >
                  {current
                    ? 'Active Plan'
                    : switchingTier === plan.tier
                      ? 'Updating...'
                      : `Switch to ${plan.tier}`}
                </button>
              </div>
            );
          })}
        </div>

        <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-600">
            Billing, invoices, and payment methods are managed in Stripe for your account only.
          </p>
          <button
            type="button"
            disabled={openingPortal}
            onClick={handleOpenBillingPortal}
            className="px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-60"
          >
            {openingPortal ? 'Opening Stripe...' : 'Manage Billing (Stripe Portal)'}
          </button>
        </div>

        {/* Read-Only Agency BYOK Status (zero browser key input) */}
        <div className="pt-5 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <KeyRound className="w-4 h-4 text-slate-600 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-xs font-semibold text-slate-950">
                Agency Tier BYOK Gemini Routing (Server-Side Only)
              </h3>
              <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                Status:{' '}
                <strong className={user.has_custom_key ? 'text-emerald-700' : 'text-slate-800'}>
                  {user.has_custom_key
                    ? 'Custom Agency Gemini key active on server'
                    : 'Using platform Gemini server runtime'}
                </strong>
                . For security, Agency BYOK keys are stored exclusively server-side in Teable{' '}
                <code className="font-mono text-[11px]">Users.byok_gemini_key</code> and are never
                entered or returned in the browser.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* $30/Lead On-Demand Lead Pack Top-Up */}
      <section className="bg-[#0F172A] text-white rounded-lg p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-400">
            <Package className="w-4 h-4" />
            On-Demand Targeted Lead Lot · $30 / Qualified Lead
          </div>
          <h2 className="font-display text-xl font-bold text-white">
            Buy Next Lot: 10 Qualified Leads over 30 Days ($300)
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            Active balance:{' '}
            <strong className="font-mono text-white tabular-nums">
              {user.lead_pack_credits} lead credits
            </strong>{' '}
            ({user.lead_pack_lots_purchased} lots ordered). Backed by a{' '}
            <strong className="text-white">60-day make-good guarantee</strong> (or pro-rated
            credit/refund if fewer than 10 matching leads are delivered).
          </p>
          <p className="text-xs text-slate-400">
            Conversion disclaimer: SignalDesk supplies verified buyer opportunities; you own
            outreach, follow-up, and closing. Conversion rates vary by niche and can be low.
          </p>
        </div>

        <button
          type="button"
          disabled={buyingPack}
          onClick={handleBuyLeadPack}
          className="px-5 py-3 text-xs font-semibold text-slate-950 bg-white rounded-md hover:bg-blue-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
        >
          {buyingPack ? 'Processing...' : 'Buy 10-Lead Lot ($300)'}
        </button>
      </section>
        </>
      )}

      {activeTab === 'bid-vault' && (
        <BidVaultPanel
          user={user}
          onUserUpdated={onUserUpdated}
          onNotice={setNotice}
          onError={setError}
        />
      )}

      {activeTab === 'saved-vault' && (
        <SavedVaultPanel
          user={user}
          onUserUpdated={onUserUpdated}
          onNotice={setNotice}
          onError={setError}
        />
      )}
    </div>
  );
}

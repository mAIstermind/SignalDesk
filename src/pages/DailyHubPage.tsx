import {
  ArrowUpRight,
  Bell,
  BellOff,
  Check,
  Copy,
  FileText,
  Lock,
  Mail,
  MessageSquare,
  Package,
  Save,
  SlidersHorizontal,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  fetchVapidPublicKey,
  generateProposal,
  purchaseLeadPack,
  saveProposalEdits,
  savePushSubscription,
  updateProfile,
} from '../lib/api';
import { calculateMatchScore, getDeadlineUrgency } from '../lib/matchScore';
import type {
  DualModeProposalContent,
  Lead,
  ProposalOutputType,
  ProposalRecord,
  UserProfile,
} from '../lib/types';

interface DailyHubPageProps {
  leads: Lead[];
  user: UserProfile | null;
  isAdmin: boolean;
  navigate: (to: string) => void;
  onOpenAuth: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onQuotaUpdated: (remaining: number) => void;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function DailyHubPage({
  leads,
  user,
  isAdmin,
  navigate,
  onOpenAuth,
  onUserUpdated,
  onQuotaUpdated,
}: DailyHubPageProps) {
  const [targetNiches, setTargetNiches] = useState(user?.target_niches || '');
  const [targetLocations, setTargetLocations] = useState(user?.target_locations || '');
  const [minBudget, setMinBudget] = useState<number>(user?.min_budget ?? 1500);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [buyingPack, setBuyingPack] = useState(false);
  const [pushWorking, setPushWorking] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Inline composer state for instant edit & copy inside Daily Hub
  const [activeLeadId, setActiveLeadId] = useState<string | null>(null);
  const [generatingKey, setGeneratingKey] = useState<string | null>(null);
  const [activeProposal, setActiveProposal] = useState<ProposalRecord | null>(null);
  const [editableContent, setEditableContent] = useState<DualModeProposalContent | null>(null);
  const [savingComposer, setSavingComposer] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const requestedNiche = params?.get('niche')?.trim() || '';
    const requestedLocation = params?.get('location')?.trim() || '';

    if (user) {
      const existingNiches = user.target_niches || '';
      const mergedNiches =
        requestedNiche && !existingNiches.toLowerCase().includes(requestedNiche.toLowerCase())
          ? existingNiches
            ? `${requestedNiche}, ${existingNiches}`
            : requestedNiche
          : existingNiches;
      const existingLocs = user.target_locations || '';
      const mergedLocs =
        requestedLocation && !existingLocs.toLowerCase().includes(requestedLocation.toLowerCase())
          ? existingLocs
            ? `${requestedLocation}, ${existingLocs}`
            : requestedLocation
          : existingLocs;
      setTargetNiches(mergedNiches);
      setTargetLocations(mergedLocs);
      setMinBudget(user.min_budget ?? 1500);
    } else {
      if (requestedNiche) setTargetNiches(requestedNiche);
      if (requestedLocation) setTargetLocations(requestedLocation);
    }

    if (requestedNiche) {
      setNotice(
        `Pre-filled "${requestedNiche}" from the directory. Save your requirements or order a Dedicated 30-Day Lead Pack below.`
      );
    }
  }, [user]);

  const rankedMatches = useMemo(() => {
    return leads
      .map((lead) => ({
        lead,
        match: calculateMatchScore(
          lead,
          user?.services || [],
          minBudget,
          targetNiches,
          targetLocations
        ),
        urgency: getDeadlineUrgency(lead.deadline),
      }))
      .sort((a, b) => b.match.score - a.match.score)
      .slice(0, 8);
  }, [leads, user?.services, minBudget, targetNiches, targetLocations]);

  async function handleSaveTargeting(e: FormEvent) {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    setSavingPrefs(true);
    setError('');
    setNotice('');
    try {
      const res = await updateProfile({
        target_niches: targetNiches,
        target_locations: targetLocations,
        min_budget: Number(minBudget) || 0,
      });
      if (res.user) onUserUpdated(res.user);
      setNotice('Targeting updated. Your live match scores and daily push alerts now reflect these criteria.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save targeting preferences.');
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handleTogglePush() {
    if (!user) {
      onOpenAuth();
      return;
    }
    setPushWorking(true);
    setError('');
    setNotice('');

    try {
      if (user.push_enabled) {
        const res = await savePushSubscription({ push_enabled: false, subscription: null });
        if (res.user) onUserUpdated(res.user);
        setNotice('Daily 06:00 America/New_York push notifications paused.');
        return;
      }

      // Strictly user-initiated permission flow (never prompted on mount)
      let subscriptionJson: Record<string, unknown> | null = null;
      if (typeof window !== 'undefined' && 'Notification' in window) {
        const permission = await Notification.requestPermission();
        if (permission === 'denied') {
          setError(
            'Browser notifications are blocked for this site. Enable notifications in your browser settings to receive daily 06:00 America/New_York push alerts.'
          );
          return;
        }

        if (permission === 'granted' && 'serviceWorker' in navigator && 'PushManager' in window) {
          try {
            const vapid = await fetchVapidPublicKey();
            if (vapid.configured && vapid.publicKey) {
              const registration = await navigator.serviceWorker.ready;
              const existing = await registration.pushManager.getSubscription();
              const sub =
                existing ||
                (await registration.pushManager.subscribe({
                  userVisibleOnly: true,
                  applicationServerKey: urlBase64ToUint8Array(vapid.publicKey),
                }));
              subscriptionJson = sub.toJSON() as Record<string, unknown>;
            }
          } catch {
            // Gracefully save opt-in flag even if VAPID/iframe sandbox restricts PushManager
          }
        }
      }

      const res = await savePushSubscription({
        push_enabled: true,
        subscription: subscriptionJson,
      });
      if (res.user) onUserUpdated(res.user);
      setNotice(
        subscriptionJson
          ? 'Daily 06:00 America/New_York Web Push alerts enabled on this device.'
          : 'Daily 06:00 America/New_York alert preference saved. Install the PWA on mobile or configure VAPID keys for live device banners.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update push notification status.');
    } finally {
      setPushWorking(false);
    }
  }

  async function handleBuyNextLot() {
    if (!user) {
      onOpenAuth();
      return;
    }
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
        setNotice(
          `Added ${res.creditsAdded || 10} qualified lead pack credits ($300 lot · $30/lead). Backed by our 60-day make-good guarantee.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process lead pack purchase.');
    } finally {
      setBuyingPack(false);
    }
  }

  async function handleQuickGenerate(lead: Lead, mode: ProposalOutputType) {
    if (!user) {
      onOpenAuth();
      return;
    }
    if (lead.is_locked) {
      navigate(`/leads/${lead.id}`);
      return;
    }

    const key = `${lead.id}:${mode}`;
    setGeneratingKey(key);
    setError('');
    setNotice('');

    const idempotencyKey =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    try {
      const res = await generateProposal(lead.id, mode, idempotencyKey);
      onQuotaUpdated(res.proposals_remaining);

      if (mode === 'PDF Proposal') {
        navigate(`/proposals/${res.proposal.id}`);
        return;
      }

      // Open inline composer right inside Daily Hub for instant edit & copy
      setActiveLeadId(lead.id);
      setActiveProposal(res.proposal);
      setEditableContent(res.proposal.content);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate outreach draft.');
    } finally {
      setGeneratingKey(null);
    }
  }

  async function handleSaveInlineComposer() {
    if (!activeProposal || !editableContent) return;
    setSavingComposer(true);
    setError('');
    try {
      const res = await saveProposalEdits(activeProposal.id, editableContent);
      setActiveProposal(res.proposal);
      setNotice('Outreach edits saved to your workspace.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save edits.');
    } finally {
      setSavingComposer(false);
    }
  }

  async function handleCopyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      setError('Clipboard access unavailable in this browser context.');
    }
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-blue-700">
            Daily PWA Action Hub · 06:00 America/New_York Dispatch
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
            Today&apos;s Matches, Targeting &amp; Instant Outreach
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            Adjust your global niche or location criteria on the fly, order your next 10-lead lot
            in one tap, and edit or copy ready-to-send email pitches directly from your phone or
            desktop.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={pushWorking}
            onClick={handleTogglePush}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              user?.push_enabled
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                : 'bg-white text-slate-900 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {user?.push_enabled ? (
              <>
                <Bell className="w-3.5 h-3.5" />
                Daily Push Active
              </>
            ) : (
              <>
                <BellOff className="w-3.5 h-3.5" />
                {pushWorking ? 'Updating...' : 'Enable Daily Push'}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => navigate('/leads')}
            className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            Full Directory ({leads.length})
          </button>
        </div>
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

      {/* Top Action Grid: Live Requirements Editor + Buy Next Lead Lot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Live Requirements Form */}
        <form
          onSubmit={handleSaveTargeting}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 sm:p-6 flex flex-col justify-between gap-4"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-blue-700" />
                <h2 className="font-display text-base font-bold text-slate-950">
                  Live Niche &amp; Location Requirements
                </h2>
              </div>
              <span className="text-xs text-slate-500">Global · Any Trade or Niche</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  htmlFor="hub-niches"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Target Niches / Services
                </label>
                <input
                  id="hub-niches"
                  type="text"
                  value={targetNiches}
                  onChange={(e) => setTargetNiches(e.target.value)}
                  placeholder="e.g. yoga studios, bathroom fitting, copywriting, AI receptionist"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>

              <div>
                <label
                  htmlFor="hub-locations"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Target Cities / Countries
                </label>
                <input
                  id="hub-locations"
                  type="text"
                  value={targetLocations}
                  onChange={(e) => setTargetLocations(e.target.value)}
                  placeholder="e.g. Playa del Carmen, Edinburgh, France, Bali, Remote"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-end justify-between gap-3">
            <div className="w-44">
              <label
                htmlFor="hub-budget"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Min Project Budget (USD)
              </label>
              <input
                id="hub-budget"
                type="number"
                min={0}
                step={250}
                value={minBudget}
                onChange={(e) => setMinBudget(Number(e.target.value))}
                className="w-full px-3 py-1.5 font-mono text-sm bg-white border border-slate-300 rounded-md text-slate-950 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <button
              type="submit"
              disabled={savingPrefs}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              {savingPrefs
                ? 'Updating...'
                : user
                  ? 'Update Requirements'
                  : 'Sign In to Save'}
            </button>
          </div>
        </form>

        {/* One-Tap Dedicated Lead Pack ($300 / 10 Qualified Leads) */}
        <div className="lg:col-span-5 bg-[#0F172A] text-white rounded-lg p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-400">
                <Package className="w-4 h-4" />
                Dedicated Lead Pack · $30 / lead
              </span>
              <span className="font-mono text-xs text-slate-300 tabular-nums">
                {user ? `${user.lead_pack_credits} credits active` : '10 Qualified Leads'}
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-display text-lg font-bold text-white">
                30-Day Qualified Lead Pack
              </h2>
              <span className="font-mono text-xl font-bold text-white tabular-nums">$300</span>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              10 qualified leads tailored to your requested niche and location, delivered over up to
              30 days. Backed by a <strong className="text-white">60-day make-good window</strong>{' '}
              (or pro-rated credit/refund if fewer than 10 qualifying leads are delivered within 30
              days). Sold separately from monthly Studio plans.
            </p>
            <p className="text-[11px] text-slate-400 italic leading-relaxed">
              Buyer is responsible for outreach, follow-up, and closing sales; lead-to-sale
              conversion rates vary and can be low. General business terms—have a lawyer review
              before publishing.
            </p>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
            <span className="text-[11px] text-slate-400 font-mono tabular-nums">
              Lots ordered: {user?.lead_pack_lots_purchased ?? 0}
            </span>
            <button
              type="button"
              disabled={buyingPack}
              onClick={handleBuyNextLot}
              className="px-4 py-2.5 text-xs font-semibold text-slate-950 bg-white rounded-md hover:bg-blue-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {buyingPack ? 'Processing...' : 'Buy Next Lot ($300 · 10 Leads)'}
            </button>
          </div>
        </div>
      </div>

      {/* Matched Leads Feed with Inline Edit & Copy Outreach */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-slate-950">
              Top Matched Opportunities Today
            </h2>
            <p className="text-xs text-slate-500">
              Ranked live against your niches, locations, services, and budget floor. Email Pitches
              and Outreach Scripts never consume PDF quota.
            </p>
          </div>
          {user && (
            <span className="text-xs text-slate-600 font-mono tabular-nums">
              PDF quota:{' '}
              <strong className="text-slate-950">
                {isAdmin || user.tier === 'Agency'
                  ? 'Unlimited'
                  : `${user.proposals_remaining} left`}
              </strong>
            </span>
          )}
        </div>

        <div className="space-y-4">
          {rankedMatches.map(({ lead, match, urgency }) => {
            const locked = Boolean(lead.is_locked);
            const isComposerOpen = activeLeadId === lead.id && activeProposal && editableContent;

            return (
              <article
                key={lead.id}
                className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    {/* Quiet unboxed metadata line */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className="font-semibold text-slate-900">{lead.source_type}</span>
                      <span aria-hidden="true">·</span>
                      <span>{lead.location}</span>
                      <span aria-hidden="true">·</span>
                      <span>{urgency.label}</span>
                      {lead.pitch_count > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            Pitched {lead.pitch_count}x
                          </span>
                        </>
                      )}
                      {lead.is_free_sample && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-blue-700">Free Sample</span>
                        </>
                      )}
                    </div>

                    <h3 className="font-display text-base sm:text-lg font-bold text-slate-950 leading-snug">
                      <a
                        href={`/leads/${lead.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate(`/leads/${lead.id}`);
                        }}
                        className="hover:text-blue-700 transition-colors"
                      >
                        {lead.title}
                      </a>
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                      {locked ? (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <Lock className="w-3.5 h-3.5" />
                          <span className="blur-[3px] select-none">{lead.company}</span>
                          <span>(Upgrade to unlock)</span>
                        </span>
                      ) : (
                        <span className="font-semibold text-slate-900">{lead.company}</span>
                      )}
                      {lead.niche_tags.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{lead.niche_tags.join(' / ')}</span>
                        </>
                      )}
                    </div>

                    <p className="text-sm text-slate-600 leading-relaxed max-w-[74ch]">
                      {lead.ai_analysis}
                    </p>

                    {!locked && lead.gap_signals.length > 0 && (
                      <div className="pt-1 text-xs text-slate-700">
                        <span className="font-semibold text-slate-900">Detected gaps:</span>{' '}
                        {lead.gap_signals.join(' · ')}
                      </div>
                    )}
                  </div>

                  {/* Right Metrics + Quick Action Row */}
                  <div className="lg:w-72 shrink-0 flex flex-col justify-between gap-3 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                    <div className="flex items-center lg:justify-end gap-5 text-left lg:text-right">
                      <div>
                        <div className="text-[11px] text-slate-500">Budget</div>
                        <div className="font-mono text-xs font-semibold text-slate-950 tabular-nums">
                          {lead.budget_range}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">Match</div>
                        <div className="font-mono text-sm font-bold text-blue-700 tabular-nums">
                          {match.score}/100
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap lg:justify-end gap-2">
                      <button
                        type="button"
                        disabled={generatingKey !== null}
                        onClick={() => handleQuickGenerate(lead, 'Email Pitch')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        {generatingKey === `${lead.id}:Email Pitch`
                          ? 'Drafting...'
                          : locked
                            ? 'Preview'
                            : 'Draft Email Pitch'}
                      </button>

                      {!locked && (
                        <>
                          <button
                            type="button"
                            disabled={generatingKey !== null}
                            onClick={() => handleQuickGenerate(lead, 'Outreach Script')}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            {generatingKey === `${lead.id}:Outreach Script`
                              ? 'Drafting...'
                              : 'DM / Reply'}
                          </button>
                          <button
                            type="button"
                            disabled={generatingKey !== null}
                            onClick={() => handleQuickGenerate(lead, 'PDF Proposal')}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            {generatingKey === `${lead.id}:PDF Proposal` ? 'Drafting...' : 'PDF'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Inline Editable Email Pitch / Outreach Composer */}
                {isComposerOpen && (
                  <div className="pt-4 border-t border-slate-200 bg-slate-50/70 -mx-5 sm:-mx-6 px-5 sm:px-6 pb-2 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-blue-700">
                          Ready to Edit &amp; Copy · {activeProposal.output_type}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Edit any line below, copy straight to your email or DM client, or open
                          the full workspace.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={savingComposer}
                          onClick={handleSaveInlineComposer}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                        >
                          <Save className="w-3.5 h-3.5" />
                          {savingComposer ? 'Saving...' : 'Save Edits'}
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/proposals/${activeProposal.id}`)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-blue-700 whitespace-nowrap"
                        >
                          Full Workspace
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Email Pitch Mode */}
                    {activeProposal.output_type === 'Email Pitch' && editableContent.email_pitch && (
                      <div className="space-y-3">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-xs font-semibold text-slate-700">
                              Subject Line
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyText(
                                  'hub-subject',
                                  editableContent.email_pitch!.subject_line
                                )
                              }
                              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
                            >
                              {copiedKey === 'hub-subject' ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  Copy Subject
                                </>
                              )}
                            </button>
                          </div>
                          <input
                            type="text"
                            value={editableContent.email_pitch.subject_line}
                            onChange={(e) =>
                              setEditableContent((prev) =>
                                prev?.email_pitch
                                  ? {
                                      ...prev,
                                      email_pitch: {
                                        ...prev.email_pitch,
                                        subject_line: e.target.value,
                                      },
                                    }
                                  : prev
                              )
                            }
                            className="w-full px-3 py-2 text-sm font-medium text-slate-950 bg-white border border-slate-300 rounded-md"
                          />
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-xs font-semibold text-slate-700">
                              Email Body
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyText(
                                  'hub-email-body',
                                  `Subject: ${editableContent.email_pitch!.subject_line}\n\n${editableContent.email_pitch!.email_body}`
                                )
                              }
                              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
                            >
                              {copiedKey === 'hub-email-body' ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                                  Copied Email
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  Copy Subject + Body
                                </>
                              )}
                            </button>
                          </div>
                          <textarea
                            rows={6}
                            value={editableContent.email_pitch.email_body}
                            onChange={(e) =>
                              setEditableContent((prev) =>
                                prev?.email_pitch
                                  ? {
                                      ...prev,
                                      email_pitch: {
                                        ...prev.email_pitch,
                                        email_body: e.target.value,
                                      },
                                    }
                                  : prev
                              )
                            }
                            className="w-full p-3 text-sm text-slate-800 bg-white border border-slate-300 rounded-md leading-relaxed"
                          />
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-xs font-semibold text-slate-700">
                              3-Day Follow-Up Email
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyText(
                                  'hub-followup',
                                  editableContent.email_pitch!.follow_up_email
                                )
                              }
                              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
                            >
                              {copiedKey === 'hub-followup' ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  Copy Follow-Up
                                </>
                              )}
                            </button>
                          </div>
                          <textarea
                            rows={3}
                            value={editableContent.email_pitch.follow_up_email}
                            onChange={(e) =>
                              setEditableContent((prev) =>
                                prev?.email_pitch
                                  ? {
                                      ...prev,
                                      email_pitch: {
                                        ...prev.email_pitch,
                                        follow_up_email: e.target.value,
                                      },
                                    }
                                  : prev
                              )
                            }
                            className="w-full p-3 text-sm text-slate-800 bg-white border border-slate-300 rounded-md leading-relaxed"
                          />
                        </div>
                      </div>
                    )}

                    {/* Outreach Script Mode */}
                    {activeProposal.output_type === 'Outreach Script' &&
                      editableContent.outreach_scripts && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {(
                            [
                              ['direct_message', 'Direct Message'],
                              ['public_reply', 'Public Reply / Thread'],
                            ] as const
                          ).map(([field, label]) => (
                            <div key={field}>
                              <div className="flex items-center justify-between mb-1">
                                <label className="text-xs font-semibold text-slate-700">
                                  {label}
                                </label>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyText(
                                      `hub-${field}`,
                                      editableContent.outreach_scripts![field]
                                    )
                                  }
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
                                >
                                  {copiedKey === `hub-${field}` ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                                      Copied
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      Copy
                                    </>
                                  )}
                                </button>
                              </div>
                              <textarea
                                rows={5}
                                value={editableContent.outreach_scripts![field]}
                                onChange={(e) =>
                                  setEditableContent((prev) =>
                                    prev?.outreach_scripts
                                      ? {
                                          ...prev,
                                          outreach_scripts: {
                                            ...prev.outreach_scripts,
                                            [field]: e.target.value,
                                          },
                                        }
                                      : prev
                                  )
                                }
                                className="w-full p-3 text-sm text-slate-800 bg-white border border-slate-300 rounded-md leading-relaxed"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}

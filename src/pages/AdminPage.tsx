import { Eye, EyeOff, RefreshCw, Shield, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  analyzeLeadText,
  bootstrapAdmin,
  createLeadRecord,
  deleteLeadRecord,
  fetchAdminStatus,
  fetchDailyReports,
  fetchLeads,
  generateDailyReportNow,
  loginAdmin,
  patchLeadRecord,
  setAuthToken,
} from '../lib/api';
import {
  ALL_SOURCE_TYPES,
  SUGGESTED_VOCATIONS,
  type DailyReport,
  type Difficulty,
  type Lead,
  type LeadAnalysisResult,
  type LeadStatus,
  type SourceType,
  type UserProfile,
} from '../lib/types';

interface AdminPageProps {
  isAdmin: boolean;
  navigate: (to: string) => void;
  onAdminAuthenticated: (user: UserProfile) => void;
  onLeadsChanged: () => void;
}

export function AdminPage({
  isAdmin,
  navigate,
  onAdminAuthenticated,
  onLeadsChanged,
}: AdminPageProps) {
  const [adminStatus, setAdminStatus] = useState<{
    hasEnvPasscode: boolean;
    isClaimed: boolean;
    needsBootstrap: boolean;
  } | null>(null);
  const [adminEmail, setAdminEmail] = useState('admin@signaldesk.local');
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Admin Console state
  const [activeTab, setActiveTab] = useState<'quick-add' | 'inventory' | 'reports'>('quick-add');
  const [inventoryFilter, setInventoryFilter] = useState<
    'All' | 'Draft' | 'Published' | 'Internal' | 'Archived'
  >('All');
  const [adminLeads, setAdminLeads] = useState<Lead[]>([]);
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  // Quick-Add Gemini Prompt A state
  const [rawText, setRawText] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceType, setSourceType] = useState<SourceType>('Formal RFP');
  const [analyzing, setAnalyzing] = useState(false);
  const [draft, setDraft] = useState<LeadAnalysisResult | null>(null);
  const [initialStatus, setInitialStatus] = useState<LeadStatus>('Draft');
  const [internalOnly, setInternalOnly] = useState(false);
  const [isFreeSample, setIsFreeSample] = useState(false);
  const [savingLead, setSavingLead] = useState(false);

  const [generatingReport, setGeneratingReport] = useState(false);
  const [bannerError, setBannerError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');

  useEffect(() => {
    fetchAdminStatus()
      .then(setAdminStatus)
      .catch(() => {});
  }, []);

  async function loadAdminData() {
    setLoadingData(true);
    try {
      const [leadsRes, reportsRes] = await Promise.all([
        fetchLeads('admin'),
        fetchDailyReports(),
      ]);
      setAdminLeads(leadsRes.leads);
      setReports(reportsRes.reports);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to load admin data.');
    } finally {
      setLoadingData(false);
    }
  }

  useEffect(() => {
    if (isAdmin) {
      loadAdminData();
    }
  }, [isAdmin]);

  async function handleAdminAuth(e: FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const res = adminStatus?.needsBootstrap
        ? await bootstrapAdmin(adminEmail, passcode)
        : await loginAdmin(adminEmail, passcode);
      setAuthToken(res.token);
      onAdminAuthenticated(res.user);
      setPasscode('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Admin authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleAnalyze(e: FormEvent) {
    e.preventDefault();
    setBannerError('');
    setBannerSuccess('');
    setAnalyzing(true);
    try {
      const res = await analyzeLeadText({
        raw_text: rawText,
        source_url: sourceUrl,
        source_type: sourceType,
      });
      setDraft(res.analysis);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Gemini lead analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleSaveDraftLead() {
    if (!draft) return;
    setSavingLead(true);
    setBannerError('');
    setBannerSuccess('');
    try {
      const res = await createLeadRecord({
        ...draft,
        source_type: sourceType,
        source_url: sourceUrl,
        raw_text: rawText,
        status: initialStatus,
        is_free_sample: isFreeSample,
        internal_only: internalOnly,
      });
      setBannerSuccess(
        `Saved "${res.lead.title}" as ${res.lead.status}${res.lead.internal_only ? ' (Internal Only)' : ''}.`
      );
      setDraft(null);
      setRawText('');
      setSourceUrl('');
      setInitialStatus('Draft');
      setInternalOnly(false);
      setIsFreeSample(false);
      await loadAdminData();
      onLeadsChanged();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Could not save lead.');
    } finally {
      setSavingLead(false);
    }
  }

  async function handleStatusChange(lead: Lead, nextStatus: LeadStatus) {
    setBannerError('');
    try {
      const res = await patchLeadRecord(lead.id, { status: nextStatus });
      setAdminLeads((prev) => prev.map((l) => (l.id === lead.id ? res.lead : l)));
      onLeadsChanged();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to update lead status.');
    }
  }

  async function handleToggleInternal(lead: Lead) {
    setBannerError('');
    try {
      const res = await patchLeadRecord(lead.id, { internal_only: !lead.internal_only });
      setAdminLeads((prev) => prev.map((l) => (l.id === lead.id ? res.lead : l)));
      onLeadsChanged();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to update lead visibility.');
    }
  }

  async function handleToggleSample(lead: Lead) {
    setBannerError('');
    try {
      const res = await patchLeadRecord(lead.id, { is_free_sample: !lead.is_free_sample });
      setAdminLeads((prev) => prev.map((l) => (l.id === lead.id ? res.lead : l)));
      onLeadsChanged();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to update sample flag.');
    }
  }

  async function handleDelete(id: string) {
    setBannerError('');
    try {
      await deleteLeadRecord(id);
      setAdminLeads((prev) => prev.filter((l) => l.id !== id));
      onLeadsChanged();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to delete lead.');
    }
  }

  async function handleRunReport() {
    setGeneratingReport(true);
    setBannerError('');
    setBannerSuccess('');
    try {
      const res = await generateDailyReportNow();
      setReports((prev) => [res.report, ...prev]);
      setBannerSuccess(
        res.emailed
          ? `Daily report generated and emailed to ${res.report.emailed_to}.`
          : 'Daily report generated and saved (configure RESEND_API_KEY + ADMIN_EMAIL to email automatically).'
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Could not generate daily report.');
    } finally {
      setGeneratingReport(false);
    }
  }

  // =========================================================================
  // ADMIN AUTH GATE (First-run Claim or Sign In)
  // =========================================================================
  if (!isAdmin) {
    return (
      <div className="max-w-md mx-auto px-4 sm:px-6 py-16">
        <div className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8">
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-700">
            <Shield className="w-4 h-4" />
            Protected Admin Console
          </div>
          <h1 className="mt-2 font-display text-2xl font-bold text-slate-950">
            {adminStatus?.needsBootstrap ? 'Claim Admin Access' : 'Admin Sign In'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
            {adminStatus?.needsBootstrap
              ? 'First-run setup: set your private admin passcode (stored hashed on the server) to manage internal-only leads, Gemini quick-add ingestion, and daily reports.'
              : 'Enter your admin passcode to manage private internal-only leads and daily reports.'}
          </p>

          {authError && (
            <div className="mt-4 p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md">
              {authError}
            </div>
          )}

          <form onSubmit={handleAdminAuth} className="mt-5 space-y-4">
            <div>
              <label htmlFor="admin-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Admin Email
              </label>
              <input
                id="admin-email"
                type="email"
                required
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div>
              <label htmlFor="admin-pass" className="block text-xs font-semibold text-slate-700 mb-1.5">
                {adminStatus?.needsBootstrap ? 'Create Admin Passcode (8+ characters)' : 'Admin Passcode'}
              </label>
              <input
                id="admin-pass"
                type="password"
                required
                minLength={adminStatus?.needsBootstrap ? 8 : 1}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-slate-900 rounded-md hover:bg-blue-700 disabled:opacity-60 transition-colors"
            >
              {authLoading
                ? 'Authenticating...'
                : adminStatus?.needsBootstrap
                  ? 'Claim Admin Access'
                  : 'Enter Admin Console'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const internalCount = adminLeads.filter((l) => l.internal_only).length;
  const draftCount = adminLeads.filter((l) => l.status === 'Draft').length;
  const publicCount = adminLeads.filter((l) => l.status === 'Published' && !l.internal_only).length;

  const filteredAdminLeads = adminLeads.filter((lead) => {
    if (inventoryFilter === 'Draft') return lead.status === 'Draft';
    if (inventoryFilter === 'Published') return lead.status === 'Published' && !lead.internal_only;
    if (inventoryFilter === 'Internal') return lead.internal_only;
    if (inventoryFilter === 'Archived') return lead.status === 'Archived';
    return true;
  });

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Internal Operations · {publicCount} live · {draftCount} drafts pending review ·{' '}
            {internalCount} internal-only
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
            Admin Ingestion &amp; Digest Console
          </h1>
        </div>

        {/* Segmented Tab Switcher */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md self-start md:self-auto">
          {(
            [
              ['quick-add', 'Quick-Add Lead'],
              ['inventory', `Lead Inventory (${adminLeads.length})`],
              ['reports', `Daily Reports (${reports.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                activeTab === key
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {bannerError && (
        <div className="p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-md">
          {bannerError}
        </div>
      )}
      {bannerSuccess && (
        <div className="p-3.5 text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md">
          {bannerSuccess}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 1: QUICK-ADD LEAD (GEMINI PROMPT A)                           */}
      {/* ================================================================= */}
      {activeTab === 'quick-add' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleAnalyze}
            className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 space-y-4"
          >
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-950">
                Paste Raw Opportunity Text
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Runs Gemini Lead Extractor &amp; Opportunity Scorer (Prompt A) with strict JSON
                validation before saving.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium text-slate-500">Test presets:</span>
                <button
                  type="button"
                  onClick={() => {
                    setSourceType('Formal RFP');
                    setSourceUrl('https://procurement.harborviewhealth.example/rfp-aeo-2026');
                    setRawText(
                      'Harborview Physical Therapy (5 clinics in Seattle & Bellevue, WA) is issuing an RFP for a website redesign, local SEO + AEO/GEO optimization for sports injury recovery, and a 24/7 AI voice receptionist that handles intake and books evaluations into WebPT. Allocated budget: $18,000-$28,000 build + $2,800/mo ongoing optimization. Proposals due in 10 days.'
                    );
                  }}
                  className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                >
                  Sample RFP
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSourceType('Reddit');
                    setSourceUrl('https://reddit.com/r/roofing/comments/sample_missed_storm_calls');
                    setRawText(
                      'Posted in r/roofing: We run a 14-crew residential roofing company in Dallas-Fort Worth. After last night hail storm we missed 65 inbound phone calls because our office lines jammed. Looking for an AI receptionist + SMS booking bot that qualifies address, roof age, and insurance claim status and pushes straight into JobNimbus. Budget $5k setup + monthly if we can launch this week.'
                    );
                  }}
                  className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                >
                  Sample Reddit Post
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSourceType('Local Audit');
                    setSourceUrl('https://maps.google.com/?q=Edinburgh+Bathroom+Renovations');
                    setRawText(
                      'Local gap audit in Edinburgh, Scotland: Caledonian Bespoke Bathrooms (4.9 stars, 68 reviews) has no SSL certificate on their portfolio site, no online quote intake form, and zero local SEO pages for wet-room or tenement bathroom renovations. Owner replied to a local business group asking for a web refresh + local SEO + quote chatbot before peak spring bookings. Estimated budget £4,500-£7,000.'
                    );
                  }}
                  className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                >
                  Sample Local Audit (UK)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="qa-source" className="block text-xs font-semibold text-slate-700 mb-1">
                  Source Channel
                </label>
                <select
                  id="qa-source"
                  value={sourceType}
                  onChange={(e) => setSourceType(e.target.value as SourceType)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  {ALL_SOURCE_TYPES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="qa-url" className="block text-xs font-semibold text-slate-700 mb-1">
                  Source URL (optional)
                </label>
                <input
                  id="qa-url"
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div>
              <label htmlFor="qa-raw" className="block text-xs font-semibold text-slate-700 mb-1">
                Raw RFP, Job Post, or Thread Text
              </label>
              <textarea
                id="qa-raw"
                rows={9}
                required
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Paste the full RFP text, Upwork job description, Reddit thread, or LinkedIn hiring post here..."
                className="w-full p-3 text-sm bg-white border border-slate-300 rounded-md leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <button
              type="submit"
              disabled={analyzing || rawText.trim().length < 20}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-50 transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              {analyzing ? 'Extracting & Scoring with Gemini...' : 'Analyze with Gemini'}
            </button>
          </form>

          {/* Review & Save Extracted Lead */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6">
            <h2 className="font-display text-lg font-semibold text-slate-950">
              Review Structured Record
            </h2>

            {!draft ? (
              <p className="mt-3 text-sm text-slate-500 leading-relaxed">
                Run the analyzer on the left to inspect extracted title, organization, budget
                range, itemized requirements, and 0–100 AI Opportunity Score before saving.
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-md">
                  <div>
                    <div className="text-xs text-slate-500">AI Opportunity Score</div>
                    <div className="font-mono text-xl font-bold text-emerald-700 tabular-nums">
                      {draft.opportunity_score}/100
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-500">Recommended Output</div>
                    <div className="text-sm font-semibold text-slate-950">
                      {draft.recommended_output_type}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Title</label>
                  <input
                    type="text"
                    value={draft.title}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Company</label>
                    <input
                      type="text"
                      value={draft.company}
                      onChange={(e) => setDraft({ ...draft, company: e.target.value })}
                      className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Location</label>
                    <input
                      type="text"
                      value={draft.location}
                      onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                      className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Budget</label>
                    <input
                      type="text"
                      value={draft.budget_range}
                      onChange={(e) => setDraft({ ...draft, budget_range: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Deadline</label>
                    <input
                      type="text"
                      value={draft.deadline}
                      placeholder="YYYY-MM-DD"
                      onChange={(e) => setDraft({ ...draft, deadline: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Difficulty</label>
                    <select
                      value={draft.difficulty}
                      onChange={(e) =>
                        setDraft({ ...draft, difficulty: e.target.value as Difficulty })
                      }
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                    >
                      <option value="Low">Low</option>
                      <option value="Moderate">Moderate</option>
                      <option value="High">High</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Vocations &amp; Niche Tags (comma-separated, open to any trade or profession worldwide)
                  </label>
                  <input
                    type="text"
                    value={(draft.niche_tags || []).join(', ')}
                    onChange={(e) => {
                      const parsed = e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean);
                      setDraft({
                        ...draft,
                        niche_tags: parsed,
                        service_tags: parsed,
                      });
                    }}
                    placeholder="e.g. Bathroom Fitting, Home Renovation, Edinburgh, Trades"
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500 mr-1">Quick add:</span>
                    {SUGGESTED_VOCATIONS.map((tag) => {
                      const active = (draft.niche_tags || []).some(
                        (t) => t.toLowerCase() === tag.toLowerCase()
                      );
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            const next = active
                              ? (draft.niche_tags || []).filter(
                                  (t) => t.toLowerCase() !== tag.toLowerCase()
                                )
                              : [...(draft.niche_tags || []), tag];
                            setDraft({
                              ...draft,
                              niche_tags: next,
                              service_tags: next,
                            });
                          }}
                          className={`px-2 py-0.5 text-[11px] font-medium rounded border ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-300 hover:border-slate-400'
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Detected Audit Gap Signals (one per line)
                  </label>
                  <textarea
                    rows={2}
                    value={(draft.gap_signals || []).join('\n')}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        gap_signals: e.target.value
                          .split('\n')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    placeholder="e.g. No online booking calendar&#10;Missing SSL certificate"
                    className="w-full p-2 text-xs border border-slate-300 rounded-md leading-relaxed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    AI Analysis
                  </label>
                  <textarea
                    rows={3}
                    value={draft.ai_analysis}
                    onChange={(e) => setDraft({ ...draft, ai_analysis: e.target.value })}
                    className="w-full p-2.5 text-xs border border-slate-300 rounded-md leading-relaxed"
                  />
                </div>

                <div className="pt-2 border-t border-slate-200 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-semibold text-slate-700">Save Status:</span>
                    {(['Draft', 'Published'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setInitialStatus(st)}
                        className={`px-2.5 py-1 rounded border font-semibold ${
                          initialStatus === st
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-300'
                        }`}
                      >
                        {st === 'Draft' ? 'Draft (Review First)' : 'Publish Live'}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-5">
                    <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={internalOnly}
                        onChange={(e) => setInternalOnly(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      Internal Only (hide from marketplace)
                    </label>
                    <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isFreeSample}
                        onChange={(e) => setIsFreeSample(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      Mark as Free Sample
                    </label>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={savingLead}
                  onClick={handleSaveDraftLead}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-slate-900 rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors"
                >
                  {savingLead
                    ? 'Saving Lead...'
                    : initialStatus === 'Draft'
                      ? 'Save as Draft for Review'
                      : 'Publish Lead to Marketplace'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: LEAD INVENTORY & INTERNAL_ONLY / DRAFT REVIEW GUARDRAIL    */}
      {/* ================================================================= */}
      {activeTab === 'inventory' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['All', `All (${adminLeads.length})`],
                  ['Draft', `Drafts Pending (${draftCount})`],
                  ['Published', `Published Live (${publicCount})`],
                  ['Internal', `Internal Only (${internalCount})`],
                  ['Archived', 'Archived'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setInventoryFilter(key)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
                    inventoryFilter === key
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:text-slate-950'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Opportunity</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 text-right">Score</th>
                    <th className="py-3 px-3">Visibility</th>
                    <th className="py-3 px-3">Sample</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {loadingData ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-xs text-slate-500">
                        Loading inventory...
                      </td>
                    </tr>
                  ) : filteredAdminLeads.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-xs text-slate-500">
                        No leads in this status bucket.
                      </td>
                    </tr>
                  ) : (
                    filteredAdminLeads.map((lead) => (
                      <tr key={lead.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4 max-w-md">
                          <button
                            type="button"
                            onClick={() => navigate(`/leads/${lead.id}`)}
                            className="text-left font-semibold text-slate-950 hover:text-blue-700 line-clamp-1"
                          >
                            {lead.title}
                          </button>
                          <div className="text-xs text-slate-500 truncate">
                            {lead.source_type} · {lead.company} · {lead.budget_range}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <select
                            aria-label={`Status for ${lead.title}`}
                            value={lead.status}
                            onChange={(e) =>
                              handleStatusChange(lead, e.target.value as LeadStatus)
                            }
                            className={`px-2 py-1 text-xs font-semibold rounded border ${
                              lead.status === 'Published'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : lead.status === 'Draft'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            <option value="Draft">Draft</option>
                            <option value="Published">Published</option>
                            <option value="Archived">Archived</option>
                          </select>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono text-xs font-semibold text-slate-950 tabular-nums">
                          {lead.opportunity_score}/100
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleToggleInternal(lead)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded border transition-colors ${
                              lead.internal_only
                                ? 'bg-red-50 text-red-800 border-red-200 hover:bg-red-100'
                                : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {lead.internal_only ? (
                              <>
                                <EyeOff className="w-3.5 h-3.5" />
                                Internal Only
                              </>
                            ) : (
                              <>
                                <Eye className="w-3.5 h-3.5" />
                                Public Feed
                              </>
                            )}
                          </button>
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleToggleSample(lead)}
                            className={`text-xs font-semibold ${
                              lead.is_free_sample
                                ? 'text-blue-700 hover:underline'
                                : 'text-slate-400 hover:text-slate-700'
                            }`}
                          >
                            {lead.is_free_sample ? 'Free Sample' : 'Set Sample'}
                          </button>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            aria-label={`Delete ${lead.title}`}
                            onClick={() => handleDelete(lead.id)}
                            className="p-1.5 text-slate-400 hover:text-red-700 rounded"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: DAILY LEAD REPORTS & INGESTION WEBHOOK                     */}
      {/* ================================================================= */}
      {activeTab === 'reports' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-950">
                Automated Morning Digest &amp; Push Dispatch (06:00 America/New_York)
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Runs on 06:00 America/New_York schedule (<code className="font-mono">GET /api/cron/daily-report</code>{' '}
                &amp; <code className="font-mono">POST /api/cron/daily-push</code>). Summarizes all
                global opportunities ingested in the last 24 hours scoring ≥ 65—including Drafts
                pending admin review—and emails ADMIN_EMAIL via Resend.
              </p>
            </div>
            <button
              type="button"
              disabled={generatingReport}
              onClick={handleRunReport}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${generatingReport ? 'animate-spin' : ''}`} />
              {generatingReport ? 'Generating Digest...' : 'Run Digest Now'}
            </button>
          </div>

          <div className="space-y-4">
            {reports.map((report) => (
              <article
                key={report.id}
                className="bg-white border border-slate-200 rounded-lg p-6 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="font-mono text-sm font-semibold text-slate-950 tabular-nums">
                    {report.report_date}
                  </div>
                  <div className="flex items-center gap-4 text-xs text-slate-600 font-mono tabular-nums">
                    <span>Found: {report.total_leads_found}</span>
                    <span className="text-emerald-700 font-semibold">
                      Score ≥ 65: {report.high_score_count}
                    </span>
                  </div>
                </div>
                <pre className="text-xs sm:text-sm text-slate-800 whitespace-pre-wrap font-sans leading-relaxed">
                  {report.summary_markdown}
                </pre>
              </article>
            ))}
          </div>

          {/* Webhook Reference */}
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-2">
            <h3 className="font-display text-base font-semibold text-slate-950">
              Webhook Ingestion Endpoint (RSS, F5Bot, Apify, Google Alerts)
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Send authenticated POST requests with header{' '}
              <code className="font-mono text-slate-900">x-cron-secret: &lt;CRON_SECRET&gt;</code>{' '}
              to <code className="font-mono text-slate-900">POST /api/ingest</code> with JSON body{' '}
              <code className="font-mono text-slate-900">
                {'{ "raw_text": "...", "source_url": "https://...", "source_type": "Reddit" }'}
              </code>
              . Duplicate submissions are automatically skipped via normalized SHA-256 fingerprint.
              New leads scoring ≥ 65 are saved as <strong>Draft</strong> (never live immediately)
              for Admin review before publishing to the global marketplace.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

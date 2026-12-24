import { ArrowLeft, Bookmark, ExternalLink, FileText, Lock, Mail, MessageSquare } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchLeadById, generateProposal, isSafeExternalUrl, saveLead } from '../lib/api';
import { calculateMatchScore, getDeadlineUrgency } from '../lib/matchScore';
import type { Lead, ProposalOutputType, UserProfile } from '../lib/types';
import { getLeadVocationTags } from '../lib/vocations';

interface LeadDetailPageProps {
  leadId: string;
  user: UserProfile | null;
  isAdmin: boolean;
  navigate: (to: string) => void;
  onOpenAuth: () => void;
  onQuotaUpdated: (remaining: number) => void;
}

export function LeadDetailPage({
  leadId,
  user,
  isAdmin,
  navigate,
  onOpenAuth,
  onQuotaUpdated,
}: LeadDetailPageProps) {
  const [lead, setLead] = useState<Lead | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [generatingMode, setGeneratingMode] = useState<ProposalOutputType | null>(null);
  const [genError, setGenError] = useState('');
  const [showRawText, setShowRawText] = useState(false);
  const [savingLead, setSavingLead] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchLeadById(leadId)
      .then((res) => {
        if (!cancelled) setLead(res.lead);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load lead.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [leadId, user?.tier, isAdmin]);

  async function handleGenerate(mode: ProposalOutputType) {
    if (!lead) return;
    if (!user) {
      onOpenAuth();
      return;
    }
    setGenError('');
    setGeneratingMode(mode);
    const idempotencyKey =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      const res = await generateProposal(lead.id, mode, idempotencyKey);
      onQuotaUpdated(res.proposals_remaining);
      navigate(`/proposals/${res.proposal.id}`);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Unable to generate deliverable.');
    } finally {
      setGeneratingMode(null);
    }
  }

  async function handleSaveLead() {
    if (!user) {
      onOpenAuth();
      return;
    }
    setSavingLead(true);
    setGenError('');
    setSaveNotice('');
    try {
      const res = await saveLead(leadId);
      setSaveNotice(`Saved to Vault (${res.count.toLocaleString()} / ${res.limit.toLocaleString()}).`);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Could not save this lead.');
    } finally {
      setSavingLead(false);
    }
  }

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
        <div className="animate-pulse space-y-4">
          <div className="h-4 w-32 bg-slate-200 rounded" />
          <div className="h-8 w-2/3 bg-slate-200 rounded" />
          <div className="h-32 w-full bg-slate-100 rounded-lg" />
        </div>
      </div>
    );
  }

  if (error || !lead) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-slate-950">Lead not available</h1>
        <p className="mt-2 text-sm text-slate-600">{error || 'This opportunity could not be found.'}</p>
        <button
          type="button"
          onClick={() => navigate('/leads')}
          className="mt-6 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
        >
          Back to Marketplace
        </button>
      </div>
    );
  }

  const match = calculateMatchScore(
    lead,
    user?.services || [],
    user?.min_budget ?? 0,
    user?.target_niches,
    user?.target_locations
  );
  const urgency = getDeadlineUrgency(lead.deadline);
  const locked = Boolean(lead.is_locked);
  const safeSourceUrl = !locked && isSafeExternalUrl(lead.source_url) ? lead.source_url : '';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
      {/* Breadcrumb */}
      <button
        type="button"
        onClick={() => navigate('/leads')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-950 mb-6"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to Marketplace
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Main Brief Column */}
        <div className="lg:col-span-8 space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8">
            {/* Unboxed Metadata Line */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span className="font-semibold text-slate-900">{lead.source_type}</span>
              <span aria-hidden="true">·</span>
              <span>{lead.location}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  urgency.tone === 'urgent'
                    ? 'text-red-700 font-semibold'
                    : urgency.tone === 'soon'
                      ? 'text-amber-700 font-semibold'
                      : ''
                }
              >
                {urgency.label}
              </span>
              <span aria-hidden="true">·</span>
              <span>Difficulty: {lead.difficulty}</span>
              {lead.pitch_count > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">Pitched {lead.pitch_count}x</span>
                </>
              )}
              {lead.is_free_sample && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-blue-700">Free Sample Unlocked</span>
                </>
              )}
              {lead.internal_only && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-red-700">Internal Only</span>
                </>
              )}
            </div>

            <h1
              className="mt-3 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950"
              style={{ textWrap: 'balance' }}
            >
              {lead.title}
            </h1>

            {/* Key Attributes Grid */}
            <div className="mt-6 pt-6 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-5">
              <div>
                <div className="text-xs text-slate-500">Organization</div>
                <div className="mt-1 text-sm font-semibold text-slate-950">
                  {locked ? (
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <Lock className="w-3.5 h-3.5" />
                      Locked
                    </span>
                  ) : (
                    lead.company
                  )}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Budget Range</div>
                <div className="mt-1 font-mono text-sm font-semibold text-slate-950 tabular-nums">
                  {lead.budget_range || 'Budget not stated'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Opportunity Score</div>
                <div className="mt-1 font-mono text-sm font-semibold text-emerald-700 tabular-nums">
                  {lead.opportunity_score}/100
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Personal Match</div>
                <div className="mt-1 font-mono text-sm font-semibold text-blue-700 tabular-nums">
                  {match.score}/100
                </div>
              </div>
            </div>

            <div className="mt-5 pt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  Vocations &amp; Tags:{' '}
                  <strong className="text-slate-900">
                    {getLeadVocationTags(lead).join(' / ') || 'General Opportunity'}
                  </strong>
                </span>
              </div>
              {safeSourceUrl && (
                <a
                  href={safeSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline"
                >
                  Original Source Link
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>

          {/* AI Opportunity Analysis */}
          <section className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8">
            <h2 className="font-display text-lg font-semibold text-slate-950">
              AI Opportunity Analysis
            </h2>
            <p className="mt-3 text-sm sm:text-base text-slate-700 leading-relaxed">
              {lead.ai_analysis}
            </p>
            <p className="mt-3 text-xs text-slate-500">
              Match summary: {match.reason} Recommended deliverable:{' '}
              <strong className="text-slate-800">{lead.recommended_output_type}</strong>.
            </p>
            {!locked && lead.gap_signals.length > 0 && (
              <div className="mt-4 pt-4 border-t border-slate-100">
                <h3 className="text-xs font-semibold text-slate-900">
                  Detected Local / Digital Audit Gap Signals
                </h3>
                <ul className="mt-2 space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                  {lead.gap_signals.map((sig, i) => (
                    <li key={i}>{sig}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Itemized Requirements */}
          <section className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-lg font-semibold text-slate-950">
                Itemized Project Requirements
              </h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {lead.requirements_count ?? lead.requirements.length} items
              </span>
            </div>

            {locked ? (
              <div className="mt-5 p-6 bg-slate-50 border border-slate-200 rounded-md text-center">
                <Lock className="w-5 h-5 text-slate-500 mx-auto" />
                <p className="mt-2 text-sm font-semibold text-slate-900">
                  Full itemized scope and source link require Solo or Agency access
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Upgrade your plan to unlock all {lead.requirements_count || 4} extracted
                  requirements, direct source URLs, and AI proposal generation.
                </p>
                <button
                  type="button"
                  onClick={() => (user ? navigate('/profile') : onOpenAuth())}
                  className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800"
                >
                  {user ? 'Upgrade Plan' : 'Sign In to Upgrade'}
                </button>
              </div>
            ) : (
              <>
                <ol className="mt-5 divide-y divide-slate-100">
                  {lead.requirements.map((req, idx) => (
                    <li key={idx} className="py-3.5 flex items-start gap-4">
                      <span className="font-mono text-xs font-semibold text-blue-700 tabular-nums pt-0.5">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="text-sm text-slate-800 leading-relaxed">{req}</span>
                    </li>
                  ))}
                </ol>

                {lead.raw_text && (
                  <div className="mt-6 pt-5 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => setShowRawText((prev) => !prev)}
                      className="text-xs font-semibold text-slate-700 hover:text-slate-950"
                    >
                      {showRawText ? 'Hide Original Source Text' : 'Inspect Original Source Text'}
                    </button>
                    {showRawText && (
                      <pre className="mt-3 p-4 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700 whitespace-pre-wrap font-sans leading-relaxed">
                        {lead.raw_text}
                      </pre>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        </div>

        {/* Right Action Rail */}
        <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-24">
          <div className="bg-white border border-slate-200 rounded-lg p-6">
            <h2 className="font-display text-lg font-semibold text-slate-950">
              Generate Tailored Deliverable
            </h2>
            <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
              Gemini reads every requirement in this brief and injects your saved Agency Profile
              before generating an editable document.
            </p>

            {genError && (
              <div className="mt-4 p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md">
                {genError}
              </div>
            )}
            {saveNotice && (
              <div className="mt-4 p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md">
                {saveNotice}
              </div>
            )}

            <button
              type="button"
              disabled={savingLead || locked}
              onClick={handleSaveLead}
              className="mt-4 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 disabled:opacity-50"
            >
              <Bookmark className="w-3.5 h-3.5" />
              {savingLead ? 'Saving…' : 'Save to Vault'}
            </button>

            <div className="mt-5 space-y-3">
              <button
                type="button"
                disabled={locked || generatingMode !== null || user?.feature_pdf_exports === false}
                onClick={() => handleGenerate('PDF Proposal')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-50 transition-colors"
              >
                <FileText className="w-4 h-4" />
                {generatingMode === 'PDF Proposal'
                  ? 'Drafting Proposal PDF...'
                  : 'Generate PDF Proposal'}
              </button>

              <button
                type="button"
                disabled={locked || generatingMode !== null}
                onClick={() => handleGenerate('Email Pitch')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors"
              >
                <Mail className="w-4 h-4 text-blue-700" />
                {generatingMode === 'Email Pitch'
                  ? 'Drafting Email Pitch...'
                  : 'Generate Email Pitch'}
              </button>

              <button
                type="button"
                disabled={locked || generatingMode !== null || user?.feature_outreach_scripts === false}
                onClick={() => handleGenerate('Outreach Script')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors"
              >
                <MessageSquare className="w-4 h-4" />
                {generatingMode === 'Outreach Script'
                  ? 'Drafting Outreach Scripts...'
                  : 'Generate Outreach Script'}
              </button>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-100 space-y-1.5 text-xs text-slate-500">
              <div className="flex items-center justify-between">
                <span>Recommended mode</span>
                <span className="font-semibold text-slate-800">{lead.recommended_output_type}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>PDF quota</span>
                <span className="font-mono font-semibold text-slate-800 tabular-nums">
                  {!user
                    ? 'Sign in required'
                    : isAdmin || user.tier === 'Agency'
                      ? 'Unlimited'
                      : `${user.proposals_remaining} PDF left`}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Email &amp; outreach scripts</span>
                <span className="font-medium text-emerald-700">Does not use PDF quota</span>
              </div>
              <div className="flex items-center justify-between">
                <span>White-label sender</span>
                <span className="font-medium text-slate-800 truncate max-w-[140px]">
                  {user?.agency_name || 'Default Consultancy'}
                </span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

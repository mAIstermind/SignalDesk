import { ArrowUpRight, FileText, Mail, MessageSquare } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchProposals } from '../lib/api';
import type { ProposalRecord, UserProfile } from '../lib/types';

interface ProposalsListPageProps {
  user: UserProfile | null;
  navigate: (to: string) => void;
  onOpenAuth: () => void;
}

export function ProposalsListPage({ user, navigate, onOpenAuth }: ProposalsListPageProps) {
  const [proposals, setProposals] = useState<ProposalRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) {
      setProposals([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchProposals()
      .then((res) => {
        if (!cancelled) setProposals(res.proposals);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load proposals.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-slate-950">Saved Proposals &amp; Scripts</h1>
        <p className="mt-2 text-sm text-slate-600">
          Sign in to access your generated white-label PDF proposals and copy-paste outreach scripts.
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

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Workspace · {proposals.length} saved deliverables
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
            Proposals &amp; Outreach Library
          </h1>
        </div>
        <button
          type="button"
          onClick={() => navigate('/leads')}
          className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          Generate from Marketplace
        </button>
      </div>

      {error && (
        <div className="mt-6 p-4 text-sm text-red-800 bg-red-50 border border-red-200 rounded-md">
          {error}
        </div>
      )}

      <div className="mt-6 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        {loading ? (
          <div className="p-8 space-y-4">
            {[1, 2].map((n) => (
              <div key={n} className="animate-pulse h-14 bg-slate-100 rounded" />
            ))}
          </div>
        ) : proposals.length === 0 ? (
          <div className="p-12 text-center">
            <p className="font-display text-lg font-semibold text-slate-950">
              No deliverables generated yet
            </p>
            <p className="mt-1 text-sm text-slate-600">
              Open any unlocked opportunity—including the Free Sample RFP—and click Generate PDF
              Proposal or Generate Outreach Script.
            </p>
            <button
              type="button"
              onClick={() => navigate('/leads')}
              className="mt-5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800"
            >
              Browse Leads
            </button>
          </div>
        ) : (
          proposals.map((prop) => (
            <div
              key={prop.id}
              className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                    {prop.output_type === 'PDF Proposal' ? (
                      <FileText className="w-3.5 h-3.5 text-blue-700" />
                    ) : prop.output_type === 'Email Pitch' ? (
                      <Mail className="w-3.5 h-3.5 text-emerald-700" />
                    ) : (
                      <MessageSquare className="w-3.5 h-3.5 text-slate-700" />
                    )}
                    {prop.output_type}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{prop.lead_source_type}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Updated {new Date(prop.updated_at).toLocaleDateString()}
                  </span>
                </div>
                <h2 className="mt-1 font-display text-base sm:text-lg font-semibold text-slate-950 truncate">
                  {prop.lead_title}
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">{prop.lead_company}</p>
              </div>

              <button
                type="button"
                onClick={() => navigate(`/proposals/${prop.id}`)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                Open Workspace
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

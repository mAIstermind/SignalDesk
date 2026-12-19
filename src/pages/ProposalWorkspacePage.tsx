import { ArrowLeft, Check, Copy, Plus, Printer, Save, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchProposalById, saveProposalEdits } from '../lib/api';
import type {
  DualModeProposalContent,
  PdfProposalContent,
  ProposalRecord,
  UserProfile,
} from '../lib/types';

interface ProposalWorkspacePageProps {
  proposalId: string;
  user: UserProfile | null;
  navigate: (to: string) => void;
  onOpenAuth: () => void;
}

export function ProposalWorkspacePage({
  proposalId,
  user,
  navigate,
  onOpenAuth,
}: ProposalWorkspacePageProps) {
  const [proposal, setProposal] = useState<ProposalRecord | null>(null);
  const [content, setContent] = useState<DualModeProposalContent | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchProposalById(proposalId)
      .then((res) => {
        if (!cancelled) {
          setProposal(res.proposal);
          setContent(res.proposal.content);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load proposal.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [proposalId, user]);

  async function handleSave() {
    if (!proposal || !content) return;
    setSaving(true);
    setSavedNotice('');
    setError('');
    try {
      const res = await saveProposalEdits(proposal.id, content);
      setProposal(res.proposal);
      setSavedNotice('Changes saved');
      setTimeout(() => setSavedNotice(''), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  }

  async function handleCopy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      setError('Clipboard copy unavailable in this browser context.');
    }
  }

  function buildProposalMarkdown(
    rec: ProposalRecord,
    pdf: PdfProposalContent,
    sender: string
  ): string {
    const lines = [
      `# ${rec.lead_title}`,
      `**Prepared by:** ${sender}  `,
      `**Prepared for:** ${rec.lead_company}`,
      '',
      '## 01. Executive Summary',
      pdf.executive_summary,
      '',
      '## 02. Project Understanding',
      pdf.project_understanding,
      '',
      '## 03. Proposed Architecture & Implementation',
      pdf.proposed_solution,
      '',
      '## 04. Requirement Coverage Matrix',
      '| Requirement | How We Solve It | Included |',
      '| --- | --- | --- |',
      ...pdf.requirement_coverage_matrix.map(
        (r) =>
          `| ${r.requirement.replace(/\|/g, '/')} | ${r.how_we_solve_it.replace(/\|/g, '/')} | ${r.included ? 'Yes' : 'Optional'} |`
      ),
      '',
      '## 05. Delivery Timeline & Milestones',
      ...pdf.timeline_milestones.map((m) => `- **${m.phase} (${m.duration}):** ${m.deliverables}`),
      '',
      '## 06. Pricing & Investment',
      pdf.pricing_investment.summary,
      ...pdf.pricing_investment.line_items.map((li) => `- **${li.item}:** ${li.cost}`),
      '',
      '## 07. Next Steps',
      pdf.next_steps,
    ];
    return lines.join('\n');
  }

  function updatePdf(updater: (pdf: PdfProposalContent) => PdfProposalContent) {
    setContent((prev) => {
      if (!prev || !prev.pdf_proposal) return prev;
      return { ...prev, pdf_proposal: updater(prev.pdf_proposal) };
    });
  }

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-slate-950">Sign in to open proposal</h1>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-5 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800"
        >
          Sign In
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12">
        <div className="animate-pulse space-y-4">
          <div className="h-5 w-44 bg-slate-200 rounded" />
          <div className="h-64 w-full bg-slate-100 rounded-lg" />
        </div>
      </div>
    );
  }

  if (error && !proposal) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-slate-950">Proposal not found</h1>
        <p className="mt-2 text-sm text-slate-600">{error}</p>
        <button
          type="button"
          onClick={() => navigate('/proposals')}
          className="mt-6 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md"
        >
          Back to Proposals
        </button>
      </div>
    );
  }

  if (!proposal || !content) return null;

  const agencyName = user.agency_name || user.name || 'Independent Digital Consultancy';
  const agencyLogo = user.agency_logo_url || '';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      {/* Sticky Workspace Toolbar (hidden during @media print) */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 mb-6 border-b border-slate-200">
        <div>
          <button
            type="button"
            onClick={() => navigate('/proposals')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-950"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            All Proposals
          </button>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
            <span className="font-semibold text-slate-900">{proposal.output_type}</span>
            <span aria-hidden="true">·</span>
            <span>{proposal.lead_company}</span>
            <span aria-hidden="true">·</span>
            <span>{proposal.lead_source_type}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {savedNotice && <span className="text-xs font-semibold text-emerald-700">{savedNotice}</span>}
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Changes'}
          </button>

          {proposal.output_type === 'PDF Proposal' && content.pdf_proposal && (
            <>
              <button
                type="button"
                onClick={() =>
                  handleCopy(
                    'pdf-markdown',
                    buildProposalMarkdown(proposal, content.pdf_proposal!, agencyName)
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {copiedKey === 'pdf-markdown' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    Copied Markdown
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Markdown
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                Download PDF
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="no-print mb-5 p-3.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md">
          {error}
        </div>
      )}

      {/* ================================================================= */}
      {/* MODE A: WHITE-LABEL PDF PROPOSAL WORKSPACE                        */}
      {/* ================================================================= */}
      {proposal.output_type === 'PDF Proposal' && content.pdf_proposal && (
        <article className="print-sheet bg-white border border-slate-200 rounded-lg p-6 sm:p-10 space-y-9">
          {/* White-Label Agency Header */}
          <header className="pb-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              {agencyLogo && (
                <img
                  src={agencyLogo}
                  alt={`${agencyName} logo`}
                  referrerPolicy="no-referrer"
                  className="h-11 w-auto max-w-[160px] object-contain"
                />
              )}
              <div>
                <div className="font-display text-xl font-bold text-slate-950">{agencyName}</div>
                <div className="text-xs text-slate-500">Prepared for {proposal.lead_company}</div>
              </div>
            </div>
            <div className="text-left sm:text-right text-xs text-slate-500 font-mono tabular-nums">
              <div>Proposal Reference</div>
              <div className="text-slate-900 font-semibold">
                {new Date(proposal.created_at).toISOString().slice(0, 10)}
              </div>
            </div>
          </header>

          {/* Proposal Title */}
          <div>
            <p className="text-xs font-medium text-blue-700">Project Proposal</p>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
              {proposal.lead_title}
            </h1>
          </div>

          {/* 1. Executive Summary */}
          <section className="print-break-inside-avoid space-y-2">
            <h2 className="font-display text-lg font-semibold text-slate-950">
              01. Executive Summary
            </h2>
            <textarea
              rows={4}
              value={content.pdf_proposal.executive_summary}
              onChange={(e) =>
                updatePdf((pdf) => ({ ...pdf, executive_summary: e.target.value }))
              }
              className="w-full p-3 text-sm text-slate-800 leading-relaxed bg-slate-50/70 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </section>

          {/* 2. Project Understanding */}
          <section className="print-break-inside-avoid space-y-2">
            <h2 className="font-display text-lg font-semibold text-slate-950">
              02. Project Understanding
            </h2>
            <textarea
              rows={4}
              value={content.pdf_proposal.project_understanding}
              onChange={(e) =>
                updatePdf((pdf) => ({ ...pdf, project_understanding: e.target.value }))
              }
              className="w-full p-3 text-sm text-slate-800 leading-relaxed bg-slate-50/70 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </section>

          {/* 3. Proposed Solution */}
          <section className="print-break-inside-avoid space-y-2">
            <h2 className="font-display text-lg font-semibold text-slate-950">
              03. Proposed Architecture &amp; Implementation
            </h2>
            <textarea
              rows={5}
              value={content.pdf_proposal.proposed_solution}
              onChange={(e) =>
                updatePdf((pdf) => ({ ...pdf, proposed_solution: e.target.value }))
              }
              className="w-full p-3 text-sm text-slate-800 leading-relaxed bg-slate-50/70 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </section>

          {/* 4. Requirement Coverage Matrix */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-lg font-semibold text-slate-950">
                04. Requirement Coverage Matrix
              </h2>
              <button
                type="button"
                onClick={() =>
                  updatePdf((pdf) => ({
                    ...pdf,
                    requirement_coverage_matrix: [
                      ...pdf.requirement_coverage_matrix,
                      { requirement: '', how_we_solve_it: '', included: true },
                    ],
                  }))
                }
                className="no-print inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Requirement Row
              </button>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-3 w-[34%]">Client Requirement</th>
                    <th className="py-2.5 px-3">Implementation Plan</th>
                    <th className="py-2.5 px-3 w-24 text-center">Included</th>
                    <th className="no-print py-2.5 px-2 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {content.pdf_proposal.requirement_coverage_matrix.map((row, idx) => (
                    <tr key={idx} className="align-top">
                      <td className="p-2.5">
                        <textarea
                          rows={2}
                          value={row.requirement}
                          onChange={(e) =>
                            updatePdf((pdf) => {
                              const next = [...pdf.requirement_coverage_matrix];
                              next[idx] = { ...next[idx], requirement: e.target.value };
                              return { ...pdf, requirement_coverage_matrix: next };
                            })
                          }
                          className="w-full p-1.5 text-xs font-medium text-slate-900 bg-transparent border border-slate-200 rounded focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-700"
                        />
                      </td>
                      <td className="p-2.5">
                        <textarea
                          rows={2}
                          value={row.how_we_solve_it}
                          onChange={(e) =>
                            updatePdf((pdf) => {
                              const next = [...pdf.requirement_coverage_matrix];
                              next[idx] = { ...next[idx], how_we_solve_it: e.target.value };
                              return { ...pdf, requirement_coverage_matrix: next };
                            })
                          }
                          className="w-full p-1.5 text-xs text-slate-700 bg-transparent border border-slate-200 rounded focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-700"
                        />
                      </td>
                      <td className="p-2.5 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            updatePdf((pdf) => {
                              const next = [...pdf.requirement_coverage_matrix];
                              next[idx] = { ...next[idx], included: !next[idx].included };
                              return { ...pdf, requirement_coverage_matrix: next };
                            })
                          }
                          className={`text-xs font-semibold ${
                            row.included ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {row.included ? 'Included' : 'Optional'}
                        </button>
                      </td>
                      <td className="no-print p-2.5 text-center">
                        <button
                          type="button"
                          aria-label="Remove requirement row"
                          onClick={() =>
                            updatePdf((pdf) => ({
                              ...pdf,
                              requirement_coverage_matrix: pdf.requirement_coverage_matrix.filter(
                                (_, i) => i !== idx
                              ),
                            }))
                          }
                          className="p-1 text-slate-400 hover:text-red-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 5. Timeline & Milestones */}
          <section className="print-break-inside-avoid space-y-3">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-lg font-semibold text-slate-950">
                05. Delivery Timeline &amp; Milestones
              </h2>
              <button
                type="button"
                onClick={() =>
                  updatePdf((pdf) => ({
                    ...pdf,
                    timeline_milestones: [
                      ...pdf.timeline_milestones,
                      { phase: 'New Phase', duration: 'Week X', deliverables: '' },
                    ],
                  }))
                }
                className="no-print inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Phase
              </button>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-3 w-[24%]">Phase</th>
                    <th className="py-2.5 px-3 w-[18%]">Duration</th>
                    <th className="py-2.5 px-3">Key Deliverables</th>
                    <th className="no-print py-2.5 px-2 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {content.pdf_proposal.timeline_milestones.map((m, idx) => (
                    <tr key={idx} className="align-top">
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={m.phase}
                          onChange={(e) =>
                            updatePdf((pdf) => {
                              const next = [...pdf.timeline_milestones];
                              next[idx] = { ...next[idx], phase: e.target.value };
                              return { ...pdf, timeline_milestones: next };
                            })
                          }
                          className="w-full p-1.5 text-xs font-semibold text-slate-900 border border-slate-200 rounded"
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={m.duration}
                          onChange={(e) =>
                            updatePdf((pdf) => {
                              const next = [...pdf.timeline_milestones];
                              next[idx] = { ...next[idx], duration: e.target.value };
                              return { ...pdf, timeline_milestones: next };
                            })
                          }
                          className="w-full p-1.5 font-mono text-xs text-slate-700 border border-slate-200 rounded tabular-nums"
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={m.deliverables}
                          onChange={(e) =>
                            updatePdf((pdf) => {
                              const next = [...pdf.timeline_milestones];
                              next[idx] = { ...next[idx], deliverables: e.target.value };
                              return { ...pdf, timeline_milestones: next };
                            })
                          }
                          className="w-full p-1.5 text-xs text-slate-700 border border-slate-200 rounded"
                        />
                      </td>
                      <td className="no-print p-2.5 text-center">
                        <button
                          type="button"
                          aria-label="Remove phase"
                          onClick={() =>
                            updatePdf((pdf) => ({
                              ...pdf,
                              timeline_milestones: pdf.timeline_milestones.filter((_, i) => i !== idx),
                            }))
                          }
                          className="p-1 text-slate-400 hover:text-red-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 6. Pricing & Investment */}
          <section className="print-break-inside-avoid space-y-3">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-lg font-semibold text-slate-950">
                06. Pricing &amp; Investment
              </h2>
              <button
                type="button"
                onClick={() =>
                  updatePdf((pdf) => ({
                    ...pdf,
                    pricing_investment: {
                      ...pdf.pricing_investment,
                      line_items: [
                        ...pdf.pricing_investment.line_items,
                        { item: 'Additional Line Item', cost: '$0' },
                      ],
                    },
                  }))
                }
                className="no-print inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Line Item
              </button>
            </div>

            <textarea
              rows={2}
              value={content.pdf_proposal.pricing_investment.summary}
              onChange={(e) =>
                updatePdf((pdf) => ({
                  ...pdf,
                  pricing_investment: {
                    ...pdf.pricing_investment,
                    summary: e.target.value,
                  },
                }))
              }
              className="w-full p-3 text-sm text-slate-800 bg-slate-50/70 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
            />

            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-3">Deliverable / Scope Component</th>
                    <th className="py-2.5 px-3 w-44 text-right">Investment</th>
                    <th className="no-print py-2.5 px-2 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {content.pdf_proposal.pricing_investment.line_items.map((li, idx) => (
                    <tr key={idx}>
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={li.item}
                          onChange={(e) =>
                            updatePdf((pdf) => {
                              const next = [...pdf.pricing_investment.line_items];
                              next[idx] = { ...next[idx], item: e.target.value };
                              return {
                                ...pdf,
                                pricing_investment: { ...pdf.pricing_investment, line_items: next },
                              };
                            })
                          }
                          className="w-full p-1.5 text-xs text-slate-900 border border-slate-200 rounded"
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={li.cost}
                          onChange={(e) =>
                            updatePdf((pdf) => {
                              const next = [...pdf.pricing_investment.line_items];
                              next[idx] = { ...next[idx], cost: e.target.value };
                              return {
                                ...pdf,
                                pricing_investment: { ...pdf.pricing_investment, line_items: next },
                              };
                            })
                          }
                          className="w-full p-1.5 text-right font-mono text-xs font-semibold text-slate-950 border border-slate-200 rounded tabular-nums"
                        />
                      </td>
                      <td className="no-print p-2.5 text-center">
                        <button
                          type="button"
                          aria-label="Remove pricing line"
                          onClick={() =>
                            updatePdf((pdf) => ({
                              ...pdf,
                              pricing_investment: {
                                ...pdf.pricing_investment,
                                line_items: pdf.pricing_investment.line_items.filter(
                                  (_, i) => i !== idx
                                ),
                              },
                            }))
                          }
                          className="p-1 text-slate-400 hover:text-red-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 7. Next Steps */}
          <section className="print-break-inside-avoid space-y-2 pt-2 border-t border-slate-200">
            <h2 className="font-display text-lg font-semibold text-slate-950">07. Next Steps</h2>
            <textarea
              rows={3}
              value={content.pdf_proposal.next_steps}
              onChange={(e) => updatePdf((pdf) => ({ ...pdf, next_steps: e.target.value }))}
              className="w-full p-3 text-sm text-slate-800 leading-relaxed bg-slate-50/70 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </section>
        </article>
      )}

      {/* ================================================================= */}
      {/* MODE B: CHANNEL-NATIVE COPY-PASTE OUTREACH SCRIPTS                */}
      {/* ================================================================= */}
      {proposal.output_type === 'Outreach Script' && content.outreach_scripts && (
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">
              {proposal.lead_title}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Calibrated for <strong className="text-slate-900">{proposal.lead_source_type}</strong>
              . Edit any line directly and copy with one click.
            </p>
          </div>

          {(
            [
              {
                key: 'public_reply',
                title: '01. Public Reply',
                subtitle: 'Value-first comment or thread response designed to earn trust without sounding promotional.',
                value: content.outreach_scripts.public_reply,
              },
              {
                key: 'direct_message',
                title: '02. Direct Message',
                subtitle: 'Concise 1-to-1 message tying your agency capability to their specific bottleneck.',
                value: content.outreach_scripts.direct_message,
              },
              {
                key: 'follow_up_script',
                title: '03. 3-Day Follow-Up',
                subtitle: 'Low-friction bump referencing a concrete deliverable or quick diagnostic.',
                value: content.outreach_scripts.follow_up_script,
              },
            ] as const
          ).map((card) => (
            <section
              key={card.key}
              className="bg-white border border-slate-200 rounded-lg p-6 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-950">{card.title}</h2>
                  <p className="text-xs text-slate-500">{card.subtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(card.key, card.value)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedKey === card.key ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy Script
                    </>
                  )}
                </button>
              </div>

              <textarea
                rows={5}
                value={card.value}
                onChange={(e) =>
                  setContent((prev) => {
                    if (!prev || !prev.outreach_scripts) return prev;
                    return {
                      ...prev,
                      outreach_scripts: {
                        ...prev.outreach_scripts,
                        [card.key]: e.target.value,
                      },
                    };
                  })
                }
                className="w-full p-3.5 text-sm text-slate-800 leading-relaxed bg-slate-50/70 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </section>
          ))}
        </div>
      )}

      {/* ================================================================= */}
      {/* MODE C: DIRECT EMAIL PITCH & FOLLOW-UP WORKSPACE                  */}
      {/* ================================================================= */}
      {proposal.output_type === 'Email Pitch' && content.email_pitch && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">
                {proposal.lead_title}
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Direct email pitch for <strong className="text-slate-900">{proposal.lead_company}</strong>.
                Edit any line and copy straight into your inbox.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                handleCopy(
                  'email-full',
                  `Subject: ${content.email_pitch!.subject_line}\n\n${content.email_pitch!.email_body}`
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
            >
              {copiedKey === 'email-full' ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copied Subject + Body
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy Subject + Body
                </>
              )}
            </button>
          </div>

          <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-950">
                  01. Subject Line
                </h2>
                <p className="text-xs text-slate-500">
                  Specific, curiosity-driven subject referencing their location or detected gap.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('email-subject', content.email_pitch!.subject_line)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                {copiedKey === 'email-subject' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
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
              value={content.email_pitch.subject_line}
              onChange={(e) =>
                setContent((prev) =>
                  prev?.email_pitch
                    ? {
                        ...prev,
                        email_pitch: { ...prev.email_pitch, subject_line: e.target.value },
                      }
                    : prev
                )
              }
              className="w-full px-3.5 py-2.5 text-sm font-semibold text-slate-950 bg-slate-50/70 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </section>

          <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-950">
                  02. Email Body
                </h2>
                <p className="text-xs text-slate-500">
                  Concise peer-level email highlighting one concrete gap and a low-friction next step.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('email-body', content.email_pitch!.email_body)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                {copiedKey === 'email-body' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Body
                  </>
                )}
              </button>
            </div>

            <textarea
              rows={8}
              value={content.email_pitch.email_body}
              onChange={(e) =>
                setContent((prev) =>
                  prev?.email_pitch
                    ? {
                        ...prev,
                        email_pitch: { ...prev.email_pitch, email_body: e.target.value },
                      }
                    : prev
                )
              }
              className="w-full p-3.5 text-sm text-slate-800 leading-relaxed bg-slate-50/70 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </section>

          <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-950">
                  03. 3-Day Follow-Up Email
                </h2>
                <p className="text-xs text-slate-500">
                  Short, no-pressure follow-up offering a quick Loom audit or one-page sample.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('email-followup', content.email_pitch!.follow_up_email)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                {copiedKey === 'email-followup' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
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
              rows={5}
              value={content.email_pitch.follow_up_email}
              onChange={(e) =>
                setContent((prev) =>
                  prev?.email_pitch
                    ? {
                        ...prev,
                        email_pitch: { ...prev.email_pitch, follow_up_email: e.target.value },
                      }
                    : prev
                )
              }
              className="w-full p-3.5 text-sm text-slate-800 leading-relaxed bg-slate-50/70 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </section>
        </div>
      )}
    </div>
  );
}

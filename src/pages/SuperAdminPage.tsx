import { Search, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  fetchSuperAdminAccount,
  fetchSuperAdminAccounts,
  patchSuperAdminAccount,
} from '../lib/api';
import type { SuperAdminAccountDetail } from '../lib/types';

interface SuperAdminPageProps {
  isSuperAdmin: boolean;
  onOpenAuth: () => void;
}

export function SuperAdminPage({ isSuperAdmin, onOpenAuth }: SuperAdminPageProps) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [accounts, setAccounts] = useState<Awaited<ReturnType<typeof fetchSuperAdminAccounts>>>({
    items: [],
    total: 0,
    page: 1,
    limit: 25,
  });
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<SuperAdminAccountDetail | null>(null);
  const [capInput, setCapInput] = useState('');
  const [capOverride, setCapOverride] = useState(false);
  const [bidVault, setBidVault] = useState(true);
  const [pdfExports, setPdfExports] = useState(true);
  const [outreachScripts, setOutreachScripts] = useState(true);
  const [creditDelta, setCreditDelta] = useState('');
  const [pricingNotes, setPricingNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function loadAccounts(q = search) {
    setLoading(true);
    setError('');
    try {
      setAccounts(await fetchSuperAdminAccounts({ q, limit: 25 }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load accounts.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (isSuperAdmin) void loadAccounts('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuperAdmin]);

  function applyAccount(account: SuperAdminAccountDetail) {
    setSelected(account);
    setCapInput(String(account.saved_leads_limit));
    setCapOverride(account.saved_leads_limit_override);
    setBidVault(account.feature_bid_vault);
    setPdfExports(account.feature_pdf_exports);
    setOutreachScripts(account.feature_outreach_scripts);
    setCreditDelta('');
    setPricingNotes(account.pricing_notes_override);
  }

  async function selectAccount(id: string) {
    setError('');
    setNotice('');
    try {
      const res = await fetchSuperAdminAccount(id);
      applyAccount(res.account);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load account details.');
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const patch: Parameters<typeof patchSuperAdminAccount>[1] = {
        saved_leads_limit: Number(capInput),
        saved_leads_limit_override: capOverride,
        feature_bid_vault: bidVault,
        feature_pdf_exports: pdfExports,
        feature_outreach_scripts: outreachScripts,
        pricing_notes_override: pricingNotes,
      };
      const delta = Number(creditDelta);
      if (creditDelta.trim() && Number.isInteger(delta)) patch.lead_pack_credits_delta = delta;
      const res = await patchSuperAdminAccount(selected.id, patch);
      applyAccount(res.account);
      setNotice('Account updated and logged to the audit trail.');
      await loadAccounts(search);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update account.');
    } finally {
      setSaving(false);
    }
  }

  if (!isSuperAdmin) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-16 text-center">
        <ShieldAlert className="w-10 h-10 text-amber-600 mx-auto" />
        <h1 className="mt-4 font-display text-2xl font-bold text-slate-950">
          SuperAdmin Access Required
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          This dashboard is restricted to verified sessions on the{' '}
          <code className="font-mono">SUPERADMIN_EMAILS</code> allowlist. Passcode-only lead
          moderation lives at <code className="font-mono">/admin</code>.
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
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="flex items-start gap-3 pb-6 border-b border-slate-200">
        <ShieldCheck className="w-6 h-6 text-blue-700 mt-1 shrink-0" />
        <div>
          <p className="text-xs font-medium text-slate-500">Platform Owner Tools</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-950">
            SuperAdmin Dashboard
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            Session + role gated. Separate from passcode-only lead moderation at /admin.
          </p>
        </div>
      </div>

      {error && (
        <div className="p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-md">{error}</div>
      )}
      {notice && (
        <div className="p-3.5 text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md">
          {notice}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(search);
          void loadAccounts(search);
        }}
        className="flex flex-wrap gap-2"
      >
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by email, name, agency, or tier"
          className="flex-1 min-w-[240px] px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800"
        >
          <Search className="w-3.5 h-3.5" /> Search
        </button>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <section className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-700">
            Accounts ({accounts.total})
          </div>
          {loading && <p className="p-4 text-xs text-slate-600">Loading accounts…</p>}
          {!loading && accounts.items.length === 0 && (
            <p className="p-4 text-xs text-slate-600">No matching accounts.</p>
          )}
          <div className="divide-y divide-slate-100 max-h-[560px] overflow-y-auto">
            {accounts.items.map((account) => (
              <button
                key={account.id}
                type="button"
                onClick={() => void selectAccount(account.id)}
                className={`w-full text-left px-4 py-3 hover:bg-slate-50 ${
                  selected?.id === account.id ? 'bg-blue-50' : ''
                }`}
              >
                <p className="text-sm font-semibold text-slate-950 truncate">{account.email}</p>
                <p className="mt-0.5 text-xs text-slate-600">
                  {account.tier} · {account.saved_leads_count.toLocaleString()} /{' '}
                  {account.saved_leads_limit.toLocaleString()}
                  {account.saved_leads_limit_override ? ' (locked override)' : ''}
                </p>
              </button>
            ))}
          </div>
        </section>

        <section className="lg:col-span-3 bg-white border border-slate-200 rounded-lg p-6">
          {!selected ? (
            <p className="text-sm text-slate-600">Select an account to manage overrides.</p>
          ) : (
            <form onSubmit={handleSave} className="space-y-5">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-950">{selected.email}</h2>
                <p className="text-xs text-slate-600">
                  {selected.agency_name || selected.name} · {selected.tier} ·{' '}
                  {selected.lead_pack_credits} lead credits · {selected.proposals_remaining} PDF left
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="sa-cap" className="block text-xs font-semibold text-slate-700 mb-1">
                    Saved Leads Limit Override
                  </label>
                  <input
                    id="sa-cap"
                    type="number"
                    min={1}
                    max={1000000}
                    value={capInput}
                    onChange={(e) => setCapInput(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <label className="flex items-start gap-2 text-xs text-slate-800 pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={capOverride}
                    onChange={(e) => setCapOverride(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-blue-700"
                  />
                  <span>
                    <strong>Lock cap across Stripe webhooks</strong>
                    <span className="block text-slate-600">
                      Preserves this limit through checkout, renewals, and cancellations.
                    </span>
                  </span>
                </label>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700">Feature Flags</p>
                {[
                  { label: 'Bid Vault', value: bidVault, set: setBidVault },
                  { label: 'PDF Exports', value: pdfExports, set: setPdfExports },
                  { label: 'Outreach Scripts', value: outreachScripts, set: setOutreachScripts },
                ].map((flag) => (
                  <label key={flag.label} className="flex items-center gap-2 text-xs text-slate-800">
                    <input
                      type="checkbox"
                      checked={flag.value}
                      onChange={(e) => flag.set(e.target.checked)}
                      className="w-4 h-4 accent-blue-700"
                    />
                    {flag.label}
                  </label>
                ))}
              </div>

              <div>
                <label htmlFor="sa-delta" className="block text-xs font-semibold text-slate-700 mb-1">
                  Adjust Lead-Pack Credits (delta, e.g. +10 or -5)
                </label>
                <input
                  id="sa-delta"
                  type="number"
                  value={creditDelta}
                  onChange={(e) => setCreditDelta(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
                <p className="mt-1 text-xs text-slate-600">
                  Every adjustment is appended to this account&apos;s audit log.
                </p>
              </div>

              <div>
                <label htmlFor="sa-notes" className="block text-xs font-semibold text-slate-700 mb-1">
                  Internal Pricing Notes / Manual Override Notes
                </label>
                <textarea
                  id="sa-notes"
                  rows={3}
                  value={pricingNotes}
                  onChange={(e) => setPricingNotes(e.target.value)}
                  placeholder="Internal note only — does not change Stripe subscription pricing."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
                <p className="mt-1 text-xs text-amber-800">
                  Notes / overrides only. This field never changes a live Stripe price; actual price
                  changes must be executed in Stripe.
                </p>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Account Overrides'}
              </button>

              <div className="pt-4 border-t border-slate-200">
                <h3 className="text-xs font-semibold text-slate-700">Audit Log</h3>
                {selected.audit_log.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-600">No SuperAdmin changes recorded yet.</p>
                ) : (
                  <ul className="mt-2 space-y-2 max-h-48 overflow-y-auto text-xs text-slate-700">
                    {[...selected.audit_log].reverse().map((entry, index) => (
                      <li key={`${entry.at}-${index}`} className="p-2 bg-slate-50 rounded border border-slate-200">
                        <span className="font-mono text-slate-500">{entry.at}</span> ·{' '}
                        <strong>{entry.actor_email}</strong> · {entry.action}: {entry.detail}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}

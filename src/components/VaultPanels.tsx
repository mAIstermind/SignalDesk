import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Plus,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { fetchSavedLeads, purgeBidVault, removeSavedLead, updateProfile } from '../lib/api';
import { optimizeImageToWebp } from '../lib/image';
import { emptyBidVault, type BidVault, type SavedLead, type UserProfile } from '../lib/types';

interface PanelProps {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

const WARNING =
  'Optional—do not upload government IDs, tax/financial docs, or sensitive personal data.';

export function BidVaultPanel({ user, onUserUpdated, onNotice, onError }: PanelProps) {
  const [vault, setVault] = useState<BidVault>(user.bid_vault || emptyBidVault());
  const [saving, setSaving] = useState(false);
  const [purging, setPurging] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const vaultEnabled = user.feature_bid_vault !== false;

  useEffect(() => {
    setVault(user.bid_vault || emptyBidVault());
  }, [user.bid_vault]);

  async function handleAvatarUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const webp = await optimizeImageToWebp(file, 320);
      setVault((prev) => ({ ...prev, avatar_webp_url: webp }));
      onNotice('Avatar compressed to WebP. Click Save Vault to store.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to optimize avatar.');
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    onError('');
    try {
      const res = await updateProfile({ bid_vault: vault });
      if (res.user) onUserUpdated(res.user);
      onNotice('Optional Bid Vault saved.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not save Bid Vault.');
    } finally {
      setSaving(false);
    }
  }

  async function handlePurge() {
    setPurging(true);
    onError('');
    try {
      const res = await purgeBidVault();
      if (res.user) onUserUpdated(res.user);
      setVault(emptyBidVault());
      setConfirmPurge(false);
      onNotice('Bid Vault cleared. Billing, plan tier, and quota counters were preserved.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not clear Bid Vault.');
    } finally {
      setPurging(false);
    }
  }

  function updateLetter(index: number, value: string) {
    setVault((prev) => ({
      ...prev,
      cover_letters: prev.cover_letters.map((letter, i) => (i === index ? value : letter)),
    }));
  }

  function updateCertificate(index: number, value: string) {
    setVault((prev) => ({
      ...prev,
      certificates: prev.certificates.map((cert, i) => (i === index ? value : cert)),
    }));
  }

  return (
    <div className="space-y-6">
      <div className="p-4 bg-amber-50 border border-amber-300 rounded-lg flex gap-3">
        <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-semibold text-amber-900">{WARNING}</p>
          <p className="mt-1 text-xs text-amber-800">
            This vault is optional and is only used to pre-fill your own PDF proposals / SOW drafts
            when you switch on auto-populate below.
          </p>
        </div>
      </div>

      {!vaultEnabled && (
        <div className="p-4 bg-slate-100 border border-slate-300 rounded-lg text-xs text-slate-700">
          Bid Vault is disabled for this account by the platform administrator. You can still clear
          previously stored optional vault data below.
        </div>
      )}

      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8">
        <fieldset disabled={!vaultEnabled} className="space-y-6">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-950">Optional Bid Vault</h2>
          <p className="mt-1 text-xs text-slate-600">
            Reusable, non-sensitive bid assets. Clearing the vault never touches billing, plan tier,
            or PDF quota.
          </p>
        </div>

        <label className="flex items-start gap-3 p-3 bg-blue-50 border border-blue-200 rounded-md cursor-pointer">
          <input
            type="checkbox"
            checked={vault.auto_populate_proposals}
            onChange={(e) =>
              setVault((prev) => ({ ...prev, auto_populate_proposals: e.target.checked }))
            }
            className="mt-0.5 w-4 h-4 accent-blue-700"
          />
          <span className="text-xs text-slate-800">
            <strong>Auto-populate PDF proposals &amp; SOW sections</strong> from my Bid Vault.
            Server-side lead redaction and the Solo PDF quota still apply.
          </span>
        </label>

        <div>
          <label htmlFor="vault-bio" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Short Bio / Capability Statement
          </label>
          <textarea
            id="vault-bio"
            rows={4}
            value={vault.bio}
            onChange={(e) => setVault((prev) => ({ ...prev, bio: e.target.value }))}
            placeholder="Brief, non-sensitive summary of your practice and delivering capacity."
            className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-700"
          />
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">Reusable Cover Letters</span>
            <button
              type="button"
              onClick={() =>
                setVault((prev) => ({
                  ...prev,
                  cover_letters: [...prev.cover_letters, ''].slice(0, 10),
                }))
              }
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-900"
            >
              <Plus className="w-3.5 h-3.5" /> Add template
            </button>
          </div>
          {vault.cover_letters.length === 0 && (
            <p className="text-xs text-slate-500">No cover-letter templates saved.</p>
          )}
          {vault.cover_letters.map((letter, index) => (
            <div key={`letter-${index}`} className="flex gap-2">
              <textarea
                rows={3}
                value={letter}
                onChange={(e) => updateLetter(index, e.target.value)}
                placeholder={`Cover letter template ${index + 1}`}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
              <button
                type="button"
                title="Remove template"
                onClick={() =>
                  setVault((prev) => ({
                    ...prev,
                    cover_letters: prev.cover_letters.filter((_, i) => i !== index),
                  }))
                }
                className="p-1.5 text-slate-500 hover:text-red-700 h-fit"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-semibold text-slate-700">
            Compressed WebP Avatar URL
          </span>
          <div className="flex flex-wrap items-center gap-4">
            {vault.avatar_webp_url && (
              <img
                src={vault.avatar_webp_url}
                alt="Bid Vault avatar preview"
                className="h-12 w-12 rounded-full object-cover border border-slate-200"
              />
            )}
            <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md cursor-pointer hover:bg-slate-50">
              <Upload className="w-3.5 h-3.5" />
              Upload &amp; compress to WebP
              <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
            </label>
          </div>
          <input
            type="url"
            value={vault.avatar_webp_url.startsWith('data:') ? '' : vault.avatar_webp_url}
            onChange={(e) => setVault((prev) => ({ ...prev, avatar_webp_url: e.target.value }))}
            placeholder="https://… (or upload above)"
            className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-700"
          />
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              Non-sensitive Certifications / Credentials
            </span>
            <button
              type="button"
              onClick={() =>
                setVault((prev) => ({
                  ...prev,
                  certificates: [...prev.certificates, ''].slice(0, 20),
                }))
              }
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-900"
            >
              <Plus className="w-3.5 h-3.5" /> Add credential
            </button>
          </div>
          {vault.certificates.map((cert, index) => (
            <div key={`cert-${index}`} className="flex gap-2">
              <input
                type="text"
                value={cert}
                onChange={(e) => updateCertificate(index, e.target.value)}
                placeholder="e.g. Google Cloud Certified Professional Cloud Architect"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
              <button
                type="button"
                title="Remove credential"
                onClick={() =>
                  setVault((prev) => ({
                    ...prev,
                    certificates: prev.certificates.filter((_, i) => i !== index),
                  }))
                }
                className="p-2 text-slate-500 hover:text-red-700 h-fit"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-60"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save Vault'}
        </button>
        </fieldset>
      </form>

      <section className="bg-white border border-red-200 rounded-lg p-6">
        <h3 className="text-sm font-semibold text-slate-950">Clear Optional Bid Vault</h3>
        <p className="mt-1 text-xs text-slate-600">
          Removes the bio, cover-letter templates, WebP avatar URL, and certificates only.
        </p>
        {!confirmPurge ? (
          <button
            type="button"
            onClick={() => setConfirmPurge(true)}
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Purge Vault / Clear Optional Bid Vault
          </button>
        ) : (
          <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-md flex flex-wrap items-center gap-3">
            <p className="text-xs font-semibold text-red-900">
              Clear all optional vault fields? This cannot be undone.
            </p>
            <button
              type="button"
              disabled={purging}
              onClick={handlePurge}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-red-700 rounded-md hover:bg-red-800 disabled:opacity-60"
            >
              {purging ? 'Clearing...' : 'Yes, clear everything'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmPurge(false)}
              className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md"
            >
              Cancel
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

export function SavedVaultPanel({ user, onUserUpdated, onNotice, onError }: PanelProps) {
  const [items, setItems] = useState<Array<SavedLead & { lead?: SavedLead['lead'] }>>([]);
  const [total, setTotal] = useState(0);
  const [count, setCount] = useState(user.saved_leads_count || 0);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const limit = user.saved_leads_limit || 200;
  const pages = Math.max(1, Math.ceil(total / 20));

  async function load(targetPage = page, q = search) {
    setLoading(true);
    onError('');
    try {
      const res = await fetchSavedLeads({ page: targetPage, limit: 20, q });
      setItems(res.items);
      setTotal(res.total);
      setCount(res.count);
      setPage(res.page);
      onUserUpdated({
        ...user,
        saved_leads_count: res.count,
        saved_leads_limit: res.saved_leads_limit,
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load your Saved Vault.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(1, '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

  async function handleRemove(id: string) {
    setRemovingId(id);
    onError('');
    try {
      const res = await removeSavedLead(id);
      setCount(res.count);
      onNotice('Saved item removed. A slot is now free.');
      await load(page, search);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not remove saved item.');
    } finally {
      setRemovingId(null);
    }
  }

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    setPage(1);
    void load(1, query);
  }

  const pct = Math.min(100, Math.round((count / Math.max(1, limit)) * 100));

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-950">Saved Vault</h2>
            <p className="mt-1 text-xs text-slate-600">
              Hard cap enforces regular triage: delete older RFPs/leads to swap in newer ones. No
              automatic expiry sweeper runs.
            </p>
          </div>
          <p className="font-mono text-sm font-semibold text-slate-950 tabular-nums">
            {count.toLocaleString()} / {limit.toLocaleString()}
          </p>
        </div>

        <div className="mt-4 h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full ${pct >= 90 ? 'bg-red-600' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-600'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="mt-2 text-xs text-slate-600">
          {count > limit
            ? `Plan changed — ${(count - limit).toLocaleString()} saved item${count - limit === 1 ? '' : 's'} over your new limit. Remove items before saving more.`
            : pct >= 90
              ? 'Vault nearly full — remove stale items to keep saving new opportunities.'
              : 'Live saved-lead meter. Removing an item frees a slot immediately.'}
        </p>

        <form onSubmit={handleSearch} className="mt-5 flex flex-wrap gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search saved RFPs/leads"
            className="flex-1 min-w-[220px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-700"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800"
          >
            <Search className="w-3.5 h-3.5" /> Search
          </button>
        </form>
      </section>

      <section className="space-y-3">
        {loading && <p className="text-sm text-slate-600">Loading saved items…</p>}
        {!loading && items.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
            <p className="text-sm font-semibold text-slate-900">No saved items found.</p>
            <p className="mt-1 text-xs text-slate-600">
              Save RFPs/leads from the Marketplace or Daily Hub to build your vault.
            </p>
          </div>
        )}
        {items.map((item) => {
          const lead = item.lead;
          return (
            <div
              key={item.id}
              className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-950 truncate">
                  {lead?.title || 'Saved opportunity'}
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  {lead?.company || 'Company withheld'} · {lead?.location || 'Location withheld'}
                  {lead?.deadline ? ` · Due ${lead.deadline}` : ''}
                </p>
              </div>
              <button
                type="button"
                disabled={removingId === item.id}
                onClick={() => void handleRemove(item.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {removingId === item.id ? 'Removing…' : 'Remove'}
              </button>
            </div>
          );
        })}
      </section>

      {pages > 1 && (
        <div className="flex items-center justify-center gap-4">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => void load(page - 1, search)}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md disabled:opacity-50"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Prev
          </button>
          <span className="text-xs text-slate-600 tabular-nums">
            Page {page} of {pages}
          </span>
          <button
            type="button"
            disabled={page >= pages}
            onClick={() => void load(page + 1, search)}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md disabled:opacity-50"
          >
            Next <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

import { ArrowUpRight, Globe2, Lock, Plus, Search, X } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { calculateMatchScore, getDeadlineUrgency } from '../lib/matchScore';
import {
  loadPipelineMap,
  PIPELINE_STAGES,
  setLeadPipelineStage,
  type PipelineMap,
  type PipelineStage,
} from '../lib/pipeline';
import {
  ALL_SOURCE_TYPES,
  type Lead,
  type SourceType,
  type UserProfile,
} from '../lib/types';
import { extractLeadCountries, getLeadVocationTags } from '../lib/vocations';

interface MarketplacePageProps {
  leads: Lead[];
  loading: boolean;
  user: UserProfile | null;
  navigate: (to: string) => void;
  onOpenAuth: () => void;
}

const MAX_VISIBLE_VOCATIONS = 10;
const CUSTOM_VOCATIONS_KEY = 'signaldesk_custom_vocations_v1';

function loadCustomVocations(): string[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_VOCATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((s) => String(s || '').trim().slice(0, 48))
      .filter(Boolean)
      .slice(0, 12);
  } catch {
    return [];
  }
}

function saveCustomVocations(list: string[]) {
  try {
    window.localStorage.setItem(CUSTOM_VOCATIONS_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {
    // Ignore storage quota errors
  }
}

export function MarketplacePage({
  leads,
  loading,
  user,
  navigate,
  onOpenAuth,
}: MarketplacePageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceType | 'All'>('All');
  const [vocationFilter, setVocationFilter] = useState<string>('All');
  const [customVocations, setCustomVocations] = useState<string[]>(() => loadCustomVocations());
  const [customJobInput, setCustomJobInput] = useState('');
  const [countryFilter, setCountryFilter] = useState<string>('All');
  const [showAllVocations, setShowAllVocations] = useState(false);
  const [minScore, setMinScore] = useState<number>(0);
  const [sortBy, setSortBy] = useState<'match' | 'score' | 'recent'>('match');
  const [onlyPipeline, setOnlyPipeline] = useState(false);
  const [pipelineMap, setPipelineMap] = useState<PipelineMap>(() => loadPipelineMap());

  const userServices = user?.services || [];
  const userMinBudget = user?.min_budget ?? 0;
  const userTargetNiches = user?.target_niches || '';
  const userTargetLocations = user?.target_locations || '';

  const pipelineCount = Object.values(pipelineMap).filter((s) => s !== 'Pass').length;

  function handleStageChange(leadId: string, stage: PipelineStage) {
    setPipelineMap(setLeadPipelineStage(leadId, stage));
  }

  // Dynamically derive available vocations/niches from live leads (never locked to a fixed agency list)
  const dynamicVocations = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const lead of leads) {
      for (const tag of getLeadVocationTags(lead)) {
        const key = tag.toLowerCase();
        const existing = counts.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          counts.set(key, { label: tag, count: 1 });
        }
      }
    }
    return Array.from(counts.values())
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .map((entry) => entry.label);
  }, [leads]);

  // Dynamically derive available countries/regions from live leads
  const dynamicCountries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const lead of leads) {
      for (const country of extractLeadCountries(lead.location)) {
        counts.set(country, (counts.get(country) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([country]) => country);
  }, [leads]);

  const visibleVocations = showAllVocations
    ? dynamicVocations
    : dynamicVocations.slice(0, MAX_VISIBLE_VOCATIONS);
  const hiddenVocationCount = Math.max(0, dynamicVocations.length - visibleVocations.length);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    sourceFilter !== 'All' ||
    vocationFilter !== 'All' ||
    countryFilter !== 'All' ||
    minScore > 0 ||
    onlyPipeline;

  function resetAllFilters() {
    setSearchQuery('');
    setSourceFilter('All');
    setVocationFilter('All');
    setCountryFilter('All');
    setMinScore(0);
    setOnlyPipeline(false);
  }

  function handleAddCustomJobTitle(e: FormEvent) {
    e.preventDefault();
    const clean = customJobInput.trim().slice(0, 48);
    if (!clean) return;
    setCustomVocations((prev) => {
      if (prev.some((t) => t.toLowerCase() === clean.toLowerCase())) return prev;
      const next = [clean, ...prev].slice(0, 12);
      saveCustomVocations(next);
      return next;
    });
    setVocationFilter(clean);
    setCustomJobInput('');
  }

  function handleRemoveCustomJobTitle(tag: string) {
    setCustomVocations((prev) => {
      const next = prev.filter((t) => t.toLowerCase() !== tag.toLowerCase());
      saveCustomVocations(next);
      return next;
    });
    if (vocationFilter.toLowerCase() === tag.toLowerCase()) {
      setVocationFilter('All');
    }
  }

  const enrichedLeads = useMemo(() => {
    return leads
      .map((lead) => {
        const vocations = getLeadVocationTags(lead);
        const countries = extractLeadCountries(lead.location);
        return {
          lead,
          vocations,
          countries,
          match: calculateMatchScore(
            lead,
            userServices,
            userMinBudget,
            userTargetNiches,
            userTargetLocations
          ),
          urgency: getDeadlineUrgency(lead.deadline),
          stage: pipelineMap[lead.id] || ('None' as PipelineStage),
        };
      })
      .filter(({ lead, vocations, countries, stage }) => {
        if (onlyPipeline && (stage === 'None' || stage === 'Pass')) return false;
        if (sourceFilter !== 'All' && lead.source_type !== sourceFilter) return false;
        if (vocationFilter !== 'All') {
          const vf = vocationFilter.toLowerCase();
          const searchable = `${lead.title} ${vocations.join(' ')} ${lead.ai_analysis} ${lead.requirements.join(' ')} ${lead.gap_signals.join(' ')}`.toLowerCase();
          const words = vf.split(/\s+/).filter((w) => w.length >= 2);
          const matchesExactTag = vocations.some((v) => v.toLowerCase() === vf);
          const matchesPhrase = searchable.includes(vf);
          const matchesAllWords = words.length > 1 && words.every((w) => searchable.includes(w));
          if (!matchesExactTag && !matchesPhrase && !matchesAllWords) {
            return false;
          }
        }
        if (
          countryFilter !== 'All' &&
          !countries.some((c) => c.toLowerCase() === countryFilter.toLowerCase())
        ) {
          return false;
        }
        if (lead.opportunity_score < minScore) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const haystack = `${lead.title} ${lead.company} ${lead.location} ${countries.join(' ')} ${lead.ai_analysis} ${vocations.join(' ')} ${lead.gap_signals.join(' ')}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'match') return b.match.score - a.match.score;
        if (sortBy === 'score') return b.lead.opportunity_score - a.lead.opportunity_score;
        return b.lead.created_at.localeCompare(a.lead.created_at);
      });
  }, [
    leads,
    userServices,
    userMinBudget,
    userTargetNiches,
    userTargetLocations,
    sourceFilter,
    vocationFilter,
    countryFilter,
    minScore,
    searchQuery,
    sortBy,
    onlyPipeline,
    pipelineMap,
  ]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Curated Directory · {enrichedLeads.length} published{' '}
            {enrichedLeads.length === 1 ? 'opportunity' : 'opportunities'} across{' '}
            {dynamicCountries.length} {dynamicCountries.length === 1 ? 'region' : 'regions'}
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
            Published Lead Directory
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Filters reflect vocations and countries currently published in the directory. Need a
            vocation or city not listed yet? Request targeted sourcing in{' '}
            <a
              href="/daily-hub"
              onClick={(e) => {
                e.preventDefault();
                navigate('/daily-hub');
              }}
              className="font-semibold text-blue-700 hover:underline"
            >
              Daily Hub
            </a>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setOnlyPipeline((prev) => !prev)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              onlyPipeline
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
            }`}
          >
            My Pipeline ({pipelineCount})
          </button>
          {!user ? (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              Sign In to Personalize Match Scores
            </button>
          ) : user.tier === 'Free' ? (
            <button
              type="button"
              onClick={() => navigate('/profile')}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              Upgrade to Unlock All Companies
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/profile')}
              className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Edit Match Preferences
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="mt-6 space-y-4">
        {/* Top Search, Country Dropdown, Score & Sort */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search any vocation, trade, city, country..."
              aria-label="Search opportunities by vocation, trade, city, or country"
              className="w-full pl-10 pr-3.5 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-950 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          <div className="lg:col-span-3 relative">
            <Globe2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              aria-label="Filter by country or region"
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
            >
              <option value="All">All Countries &amp; Regions</option>
              {dynamicCountries.map((country) => (
                <option key={country} value={country}>
                  {country}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3 flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
            {([0, 75, 85] as const).map((threshold) => (
              <button
                key={threshold}
                type="button"
                onClick={() => setMinScore(threshold)}
                className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  minScore === threshold
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {threshold === 0 ? 'All Scores' : `${threshold}+`}
              </button>
            ))}
          </div>

          <div className="lg:col-span-2 flex items-center">
            <select
              aria-label="Sort opportunities"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'match' | 'score' | 'recent')}
              className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
            >
              <option value="match">Sort: Best Match</option>
              <option value="score">Sort: Top Score</option>
              <option value="recent">Sort: Newest</option>
            </select>
          </div>
        </div>

        {/* Open Job Title / Vocation Filter Row (User-Added + Sample Listings) */}
        <div className="space-y-2.5 pt-1">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <form
              onSubmit={handleAddCustomJobTitle}
              className="flex items-center gap-1.5 w-full sm:w-auto sm:min-w-[320px]"
            >
              <input
                type="text"
                value={customJobInput}
                onChange={(e) => setCustomJobInput(e.target.value)}
                placeholder="Add your own job title or gig to search (e.g. Electrician, Photographer)..."
                aria-label="Add your own job title or gig to search"
                className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-950 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Title
              </button>
            </form>
            <span className="text-[11px] text-slate-500">
              Any gig or profession—add your own title or pick a sample below.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-slate-500 mr-1">Vocations &amp; Gigs:</span>
            <button
              type="button"
              onClick={() => setVocationFilter('All')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                vocationFilter === 'All'
                  ? 'bg-blue-700 text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-950 hover:border-slate-300'
              }`}
            >
              All
            </button>

            {/* User-added custom job titles */}
            {customVocations.map((tag) => {
              const active = vocationFilter.toLowerCase() === tag.toLowerCase();
              return (
                <span
                  key={`custom-${tag}`}
                  className={`inline-flex items-center rounded-md border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-blue-50 text-blue-900 border-blue-200 hover:border-blue-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setVocationFilter(active ? 'All' : tag)}
                    className="pl-2.5 pr-1.5 py-1 cursor-pointer"
                  >
                    {tag}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveCustomJobTitle(tag)}
                    aria-label={`Remove custom job title ${tag}`}
                    className={`pr-1.5 pl-0.5 py-1 cursor-pointer ${
                      active ? 'text-blue-100 hover:text-white' : 'text-blue-500 hover:text-blue-900'
                    }`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}

            {/* Sample / currently published vocations */}
            {visibleVocations
              .filter(
                (tag) => !customVocations.some((c) => c.toLowerCase() === tag.toLowerCase())
              )
              .map((tag) => {
                const active = vocationFilter.toLowerCase() === tag.toLowerCase();
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setVocationFilter(active ? 'All' : tag)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-blue-700 text-white'
                        : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-950 hover:border-slate-300'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            {hiddenVocationCount > 0 && (
              <button
                type="button"
                onClick={() => setShowAllVocations(true)}
                className="px-2.5 py-1 text-xs font-semibold text-blue-700 hover:text-blue-900 whitespace-nowrap shrink-0"
              >
                +{hiddenVocationCount} more samples
              </button>
            )}
            {showAllVocations && dynamicVocations.length > MAX_VISIBLE_VOCATIONS && (
              <button
                type="button"
                onClick={() => setShowAllVocations(false)}
                className="px-2.5 py-1 text-xs font-semibold text-slate-600 hover:text-slate-950 whitespace-nowrap shrink-0"
              >
                Show fewer
              </button>
            )}
          </div>

          {/* Channel Filter Row + Active Reset */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-slate-500 mr-1">Channel:</span>
              {(['All', ...ALL_SOURCE_TYPES] as const).map((src) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setSourceFilter(src)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    sourceFilter === src
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-950 hover:border-slate-300'
                  }`}
                >
                  {src}
                </button>
              ))}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-950 whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                Clear filters
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Results List */}
      <div className="mt-8 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        {loading ? (
          <div className="p-8 space-y-6">
            {[1, 2, 3].map((row) => (
              <div key={row} className="animate-pulse space-y-2.5">
                <div className="h-3 w-48 bg-slate-200 rounded" />
                <div className="h-5 w-3/4 bg-slate-200 rounded" />
                <div className="h-3 w-1/2 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : enrichedLeads.length === 0 ? (
          <div className="p-12 text-center">
            <p className="font-display text-lg font-semibold text-slate-900">
              {vocationFilter !== 'All'
                ? `No currently published listings match "${vocationFilter}" yet`
                : searchQuery.trim()
                  ? `No currently published listings match "${searchQuery.trim()}" yet`
                  : 'No currently published listings match these filters'}
            </p>
            <p className="mt-1 text-sm text-slate-600 max-w-lg mx-auto">
              The directory only displays curated leads currently published. Want targeted leads
              sourced specifically for your gig and location? Request them in Daily Hub.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={resetAllFilters}
                className="px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Reset Filters
              </button>
              <button
                type="button"
                onClick={() => {
                  const params = new URLSearchParams();
                  const desiredNiche =
                    vocationFilter !== 'All' ? vocationFilter : searchQuery.trim();
                  if (desiredNiche) params.set('niche', desiredNiche);
                  if (countryFilter !== 'All') params.set('location', countryFilter);
                  const qs = params.toString();
                  navigate(qs ? `/daily-hub?${qs}` : '/daily-hub');
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800"
              >
                {vocationFilter !== 'All'
                  ? `Request "${vocationFilter}" Leads in Daily Hub`
                  : 'Request Custom Niche in Daily Hub'}
              </button>
            </div>
          </div>
        ) : (
          enrichedLeads.map(({ lead, vocations, match, urgency, stage }) => {
            const locked = Boolean(lead.is_locked);
            const urgencyColor =
              urgency.tone === 'urgent'
                ? 'text-red-700 font-semibold'
                : urgency.tone === 'soon'
                  ? 'text-amber-700 font-semibold'
                  : 'text-slate-500';

            return (
              <article
                key={lead.id}
                className="p-6 hover:bg-slate-50/70 transition-colors flex flex-col lg:flex-row lg:items-start justify-between gap-6"
              >
                <div className="min-w-0 flex-1">
                  {/* Quiet unboxed metadata line */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    <span className="font-semibold text-slate-900">{lead.source_type}</span>
                    <span aria-hidden="true">·</span>
                    <span>{lead.location}</span>
                    <span aria-hidden="true">·</span>
                    <span className={urgencyColor}>{urgency.label}</span>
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
                        <span className="font-semibold text-blue-700">Free Sample</span>
                      </>
                    )}
                    {stage !== 'None' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-slate-900">Stage: {stage}</span>
                      </>
                    )}
                  </div>

                  {/* Primary Title */}
                  <h2 className="mt-2 font-display text-lg font-semibold text-slate-950 leading-snug">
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
                  </h2>

                  {/* Company & Unified Vocations (unboxed, click any tag to filter) */}
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                    {locked ? (
                      <span className="inline-flex items-center gap-1.5 text-slate-500">
                        <Lock className="w-3.5 h-3.5" />
                        <span className="blur-[3px] select-none">{lead.company}</span>
                        <span>(Upgrade to reveal)</span>
                      </span>
                    ) : (
                      <span className="font-medium text-slate-900">{lead.company}</span>
                    )}
                    {vocations.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          {vocations.map((tag, idx) => (
                            <span key={tag} className="inline-flex items-center gap-1.5">
                              {idx > 0 && (
                                <span aria-hidden="true" className="text-slate-300">
                                  /
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => setVocationFilter(tag)}
                                className="hover:text-blue-700 hover:underline transition-colors cursor-pointer"
                              >
                                {tag}
                              </button>
                            </span>
                          ))}
                        </span>
                      </>
                    )}
                  </div>

                  {/* AI Analysis */}
                  <p className="mt-3 text-sm text-slate-600 leading-relaxed max-w-[72ch]">
                    {lead.ai_analysis}
                  </p>
                </div>

                {/* Right Tabular Metrics + Action */}
                <div className="lg:w-64 shrink-0 flex flex-row lg:flex-col justify-between lg:items-end gap-4 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                  <div className="grid grid-cols-3 lg:grid-cols-2 gap-x-5 gap-y-2 text-left lg:text-right">
                    <div className="col-span-3 lg:col-span-2">
                      <div className="text-[11px] text-slate-500">Budget Range</div>
                      <div className="font-mono text-sm font-medium text-slate-950 tabular-nums">
                        {lead.budget_range || 'Budget not stated'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Opportunity</div>
                      <div
                        className={`font-mono text-sm font-semibold tabular-nums ${
                          lead.opportunity_score >= 85
                            ? 'text-emerald-700'
                            : lead.opportunity_score >= 70
                              ? 'text-slate-900'
                              : 'text-amber-700'
                        }`}
                      >
                        {lead.opportunity_score}/100
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Your Match</div>
                      <div
                        className={`font-mono text-sm font-semibold tabular-nums ${
                          match.score >= 75 ? 'text-blue-700' : 'text-slate-700'
                        }`}
                        title={match.reason}
                      >
                        {match.score}/100
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      aria-label={`Pipeline stage for ${lead.title}`}
                      value={stage}
                      onChange={(e) => handleStageChange(lead.id, e.target.value as PipelineStage)}
                      className="px-2.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
                    >
                      <option value="None">Track...</option>
                      {PIPELINE_STAGES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => navigate(`/leads/${lead.id}`)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
                    >
                      {locked ? 'Preview' : 'View Brief'}
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}

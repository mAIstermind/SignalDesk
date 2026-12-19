import type { Lead, ServiceTag } from './types';

export interface MatchScoreResult {
  score: number;
  matchedServices: string[];
  budgetAligned: boolean;
  locationMatched: boolean;
  parsedBudgetMax: number | null;
  reason: string;
}

/**
 * Extracts the highest numeric dollar/pound/euro value found in a budget string.
 */
export function parseBudgetMax(budgetRange: string): number | null {
  if (!budgetRange) return null;
  const normalized = budgetRange.toLowerCase();
  if (
    normalized.includes('not stated') ||
    normalized.includes('not disclosed') ||
    normalized.includes('unknown') ||
    normalized.includes('tbd')
  ) {
    return null;
  }

  const matches = normalized.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(k|m)?/g);
  if (!matches || matches.length === 0) return null;

  let maxVal = 0;
  for (const raw of matches) {
    const clean = raw.replace(/,/g, '').trim();
    const num = parseFloat(clean);
    if (Number.isNaN(num)) continue;
    let scaled = num;
    if (clean.endsWith('m')) {
      scaled = num * 1_000_000;
    } else if (clean.endsWith('k')) {
      scaled = num * 1_000;
    }
    if (
      normalized.includes('/mo') ||
      normalized.includes('monthly') ||
      normalized.includes('retainer')
    ) {
      scaled = Math.max(scaled, scaled * 3);
    }
    if (scaled > maxVal) maxVal = scaled;
  }

  return maxVal > 0 ? Math.round(maxVal) : null;
}

function tokenizeList(text?: string): string[] {
  if (!text) return [];
  return text
    .split(/[,;\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2);
}

/**
 * Pure client-safe function calculating a 0-100 Personalized Match Score
 * comparing user's services, target_niches, target_locations & min_budget
 * against lead's niche_tags, service_tags, title, location, and budget_range.
 */
export function calculateMatchScore(
  lead: Pick<Lead, 'title' | 'location' | 'service_tags' | 'niche_tags' | 'budget_range' | 'opportunity_score'>,
  userServices: ServiceTag[],
  minBudget: number,
  targetNiches = '',
  targetLocations = ''
): MatchScoreResult {
  const safeUserServices = userServices.length > 0 ? userServices : [];
  const nicheTerms = tokenizeList(targetNiches);
  const locationTerms = tokenizeList(targetLocations);

  const leadTags = Array.from(
    new Set([...(lead.niche_tags || []), ...(lead.service_tags || [])])
  );
  const leadSearchBlob = `${lead.title} ${leadTags.join(' ')}`.toLowerCase();
  const leadLocLower = (lead.location || '').toLowerCase();

  const matchedTags: string[] = [];
  for (const svc of safeUserServices) {
    if (
      lead.service_tags?.includes(svc) ||
      leadSearchBlob.includes(svc.toLowerCase())
    ) {
      matchedTags.push(svc);
    }
  }
  for (const term of nicheTerms) {
    const words = term.split(/\s+/).filter((w) => w.length >= 3 && w !== 'and' && w !== 'for');
    if (leadSearchBlob.includes(term) || (words.length > 0 && words.every((w) => leadSearchBlob.includes(w)))) {
      if (!matchedTags.includes(term)) matchedTags.push(term);
    }
  }

  // 1. Niche & service relevance (0-45 pts)
  let nichePts = 22;
  const hasPrefs = safeUserServices.length > 0 || nicheTerms.length > 0;
  if (hasPrefs) {
    if (matchedTags.length >= 2) {
      nichePts = 45;
    } else if (matchedTags.length === 1) {
      nichePts = 36;
    } else {
      nichePts = 10;
    }
  }

  // 2. Location alignment (0-15 pts)
  let locationPts = 10;
  let locationMatched = true;
  if (locationTerms.length > 0) {
    const hits = locationTerms.some(
      (loc) =>
        loc === 'global' ||
        loc === 'worldwide' ||
        loc === 'any' ||
        leadLocLower.includes(loc) ||
        (loc === 'remote' && leadLocLower.includes('remote')) ||
        (loc === 'us' && /\b(us|usa|tx|co|az|or|il|ma|ny|ca|wa|fl)\b/i.test(lead.location)) ||
        (loc === 'uk' && /\b(uk|united kingdom|london|manchester|edinburgh|scotland)\b/i.test(lead.location))
    );
    locationMatched = hits;
    locationPts = hits ? 15 : 4;
  }

  // 3. Budget fit (0-20 pts)
  const parsedBudgetMax = parseBudgetMax(lead.budget_range);
  let budgetPts = 12;
  let budgetAligned = true;

  if (parsedBudgetMax !== null && minBudget > 0) {
    if (parsedBudgetMax >= minBudget) {
      budgetPts = 20;
      budgetAligned = true;
    } else if (parsedBudgetMax >= minBudget * 0.7) {
      budgetPts = 13;
      budgetAligned = true;
    } else {
      budgetPts = 5;
      budgetAligned = false;
    }
  } else if (parsedBudgetMax !== null && minBudget <= 0) {
    budgetPts = 18;
    budgetAligned = true;
  }

  // 4. Opportunity score weight (0-20 pts)
  const qualityPts = Math.round(((lead.opportunity_score || 0) / 100) * 20);

  const score = Math.max(5, Math.min(100, nichePts + locationPts + budgetPts + qualityPts));

  let reason = 'Baseline fit across general marketplace opportunities.';
  if (!hasPrefs && locationTerms.length === 0) {
    reason = 'Set your target niches and locations in Daily Hub or Profile to personalize scores.';
  } else if (matchedTags.length > 0 && locationMatched && budgetAligned) {
    reason = `Matches ${matchedTags.slice(0, 3).join(', ')} in your target market & budget.`;
  } else if (matchedTags.length > 0 && !locationMatched) {
    reason = `Matches ${matchedTags.slice(0, 2).join(', ')}, outside your preferred locations.`;
  } else if (matchedTags.length > 0 && !budgetAligned) {
    reason = `Matches ${matchedTags.slice(0, 2).join(', ')}, though budget sits below your floor.`;
  } else {
    reason = 'Outside your active niche watchlist.';
  }

  return {
    score,
    matchedServices: matchedTags,
    budgetAligned,
    locationMatched,
    parsedBudgetMax,
    reason,
  };
}

export function getDeadlineUrgency(deadline: string): {
  label: string;
  tone: 'urgent' | 'soon' | 'normal' | 'flexible';
  daysLeft: number | null;
} {
  if (!deadline || !/^\d{4}-\d{2}-\d{2}/.test(deadline)) {
    return { label: 'Deadline flexible', tone: 'flexible', daysLeft: null };
  }
  const target = new Date(`${deadline.slice(0, 10)}T23:59:59Z`);
  if (Number.isNaN(target.getTime())) {
    return { label: 'Deadline flexible', tone: 'flexible', daysLeft: null };
  }
  const diffMs = target.getTime() - Date.now();
  const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (daysLeft < 0) {
    return { label: `Closed ${Math.abs(daysLeft)}d ago`, tone: 'urgent', daysLeft };
  }
  if (daysLeft <= 4) {
    return { label: `Due in ${daysLeft}d`, tone: 'urgent', daysLeft };
  }
  if (daysLeft <= 12) {
    return { label: `Due in ${daysLeft}d`, tone: 'soon', daysLeft };
  }
  return { label: `Due ${deadline.slice(0, 10)}`, tone: 'normal', daysLeft };
}

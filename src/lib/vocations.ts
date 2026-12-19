import type { Lead } from './types';

/**
 * Returns deduplicated vocation/niche tags for any lead (niche_tags first, then any unique service_tags).
 * Open to any trade, vocation, profession, or digital service worldwide.
 */
export function getLeadVocationTags(
  lead: Pick<Lead, 'niche_tags' | 'service_tags'>
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const tag of [...(lead.niche_tags || []), ...(lead.service_tags || [])]) {
    const clean = String(tag || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }

  return result;
}

const COUNTRY_PATTERNS: Array<{ match: RegExp; label: string }> = [
  { match: /\b(usa|u\.s\.a\.|u\.s\.|united states|austin|denver|new york|california|texas|florida|colorado|seattle|chicago|boston|miami|tx|ca|ny|co|fl|wa|il|ma|az|or)\b/i, label: 'United States' },
  { match: /\b(uk|u\.k\.|united kingdom|england|scotland|wales|edinburgh|london|manchester|bristol|glasgow|birmingham)\b/i, label: 'United Kingdom' },
  { match: /\b(mexico|playa del carmen|cancun|tulum|cdmx|mexico city|guadalajara|monterrey)\b/i, label: 'Mexico' },
  { match: /\b(france|paris|lyon|marseille|bordeaux|toulouse|nice)\b/i, label: 'France' },
  { match: /\b(indonesia|bali|ubud|canggu|jakarta)\b/i, label: 'Indonesia' },
  { match: /\b(canada|toronto|vancouver|montreal|calgary|ottawa)\b/i, label: 'Canada' },
  { match: /\b(australia|sydney|melbourne|brisbane|perth|adelaide)\b/i, label: 'Australia' },
  { match: /\b(germany|berlin|munich|hamburg|frankfurt)\b/i, label: 'Germany' },
  { match: /\b(spain|madrid|barcelona|valencia|malaga|seville)\b/i, label: 'Spain' },
  { match: /\b(italy|rome|milan|florence|turin)\b/i, label: 'Italy' },
  { match: /\b(netherlands|amsterdam|rotterdam|utrecht)\b/i, label: 'Netherlands' },
  { match: /\b(ireland|dublin|cork|galway)\b/i, label: 'Ireland' },
  { match: /\b(portugal|lisbon|porto|algarve)\b/i, label: 'Portugal' },
  { match: /\b(uae|dubai|abu dhabi)\b/i, label: 'UAE' },
  { match: /\b(singapore)\b/i, label: 'Singapore' },
  { match: /\b(japan|tokyo|osaka|kyoto)\b/i, label: 'Japan' },
  { match: /\b(brazil|sao paulo|rio de janeiro)\b/i, label: 'Brazil' },
  { match: /\b(india|bengaluru|bangalore|mumbai|delhi)\b/i, label: 'India' },
  { match: /\b(south africa|cape town|johannesburg)\b/i, label: 'South Africa' },
  { match: /\b(new zealand|auckland|wellington)\b/i, label: 'New Zealand' },
];

/**
 * Extracts normalized country/region labels from any free-form location string
 * (e.g., "Edinburgh, UK" -> ["United Kingdom"], "Lyon, France (Remote)" -> ["France", "Remote"]).
 */
export function extractLeadCountries(location: string): string[] {
  const raw = (location || '').trim();
  if (!raw) return ['Global / Unspecified'];

  const labels: string[] = [];
  for (const entry of COUNTRY_PATTERNS) {
    if (entry.match.test(raw) && !labels.includes(entry.label)) {
      labels.push(entry.label);
    }
  }

  if (/\bremote\b/i.test(raw) && !labels.includes('Remote')) {
    labels.push('Remote');
  }

  if (labels.length > 0) return labels;

  // Fallback: take the last comma-separated segment (usually country)
  const cleaned = raw.replace(/\([^)]*\)/g, '').trim();
  const segments = cleaned.split(',').map((s) => s.trim()).filter(Boolean);
  const candidate = segments[segments.length - 1];
  return [candidate || 'Global / Unspecified'];
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AdminAuditEntry,
  BidVault,
  DailyReport,
  Lead,
  LeadStatus,
  ProposalOutputType,
  ProposalRecord,
  SavedLead,
  ServiceTag,
  SourceType,
  SuperAdminAccount,
  SuperAdminAccountDetail,
  UserProfile,
} from '../src/lib/types';
import { emptyBidVault, savedLeadsLimitForTier } from '../src/lib/types';

// Internal server-only user record (never returned verbatim to client; raw BYOK key and push JSON stripped)
interface ServerUserRecord extends UserProfile {
  byok_gemini_key?: string;
  push_subscription_json?: string;
  /** JSON-encoded recent Stripe event ids (legacy single-id values still supported). */
  last_quota_reset_event?: string;
  plan_tier?: 'Solo' | 'Agency' | '';
  solo_pdf_used_month?: number;
  quota_period_ym?: string;
  /** Internal-only notes and audit trail; never returned to ordinary client responses. */
  pricing_notes_override?: string;
  admin_audit_json?: string;
}

interface LocalDatabase {
  leads: Lead[];
  users: ServerUserRecord[];
  proposals: ProposalRecord[];
  reports: DailyReport[];
  savedLeads: SavedLead[];
  adminCredentialHash?: string;
}

const DATA_FILE = path.resolve(
  process.cwd(),
  process.env.SIGNALDESK_DATA_FILE?.trim() || '.signaldesk-data.json'
);

interface TeableConfig {
  baseUrl: string;
  token: string;
  leadsTableId: string;
  usersTableId: string;
  proposalsTableId: string;
  reportsTableId: string;
  savedLeadsTableId?: string;
}

function getTeableConfig(): TeableConfig | null {
  const token = process.env.TEABLE_API_TOKEN?.trim();
  const leadsTableId = process.env.TEABLE_TABLE_LEADS_ID?.trim();
  const usersTableId = process.env.TEABLE_TABLE_USERS_ID?.trim();
  const proposalsTableId = process.env.TEABLE_TABLE_PROPOSALS_ID?.trim();
  const reportsTableId = process.env.TEABLE_TABLE_REPORTS_ID?.trim();
  if (!token || !leadsTableId || !usersTableId || !proposalsTableId || !reportsTableId) {
    return null;
  }
  return {
    baseUrl: (process.env.TEABLE_BASE_URL?.trim() || 'https://app.teable.io/api').replace(/\/$/, ''),
    token,
    leadsTableId,
    usersTableId,
    proposalsTableId,
    reportsTableId,
    savedLeadsTableId: process.env.TEABLE_TABLE_SAVED_LEADS_ID?.trim() || undefined,
  };
}

export function isTeableConnected(): boolean {
  return getTeableConfig() !== null;
}

function currentNewYorkYearMonth(date = new Date()): string {
  return currentNewYorkDateString(date).slice(0, 7);
}

function currentNewYorkDateString(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value || '1970';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  return `${year}-${month}-${day}`;
}

function parseJsonStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v || '').trim()).filter(Boolean);
  }
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((v) => String(v || '').trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

function normalizeUserTier(fields: Record<string, unknown>): UserProfile['tier'] {
  if (fields.tier === 'Agency' || fields.plan_tier === 'Agency') return 'Agency';
  if (fields.tier === 'Solo' || fields.plan_tier === 'Solo') return 'Solo';
  return 'Free';
}

function parseBidVault(f: Record<string, unknown>): BidVault {
  const fallback = emptyBidVault();
  let raw: unknown = f.bid_vault_json ?? f.bid_vault;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = null;
    }
  }
  const v = raw && typeof raw === 'object' ? (raw as Partial<BidVault>) : {};
  return {
    bio:
      typeof f.bio_optional === 'string'
        ? f.bio_optional
        : typeof v.bio === 'string'
          ? v.bio
          : fallback.bio,
    cover_letters:
      parseJsonStringArray(f.cover_letter_templates_json).length > 0
        ? parseJsonStringArray(f.cover_letter_templates_json)
        : Array.isArray(v.cover_letters)
          ? v.cover_letters.filter((s) => typeof s === 'string')
          : fallback.cover_letters,
    avatar_webp_url:
      typeof f.profile_image_webp_url === 'string'
        ? f.profile_image_webp_url
        : typeof v.avatar_webp_url === 'string'
          ? v.avatar_webp_url
          : fallback.avatar_webp_url,
    certificates:
      parseJsonStringArray(f.certificates_json).length > 0
        ? parseJsonStringArray(f.certificates_json)
        : Array.isArray(v.certificates)
          ? v.certificates.filter((s) => typeof s === 'string')
          : fallback.certificates,
    auto_populate_proposals: Boolean(v.auto_populate_proposals),
  };
}

function bidVaultToField(vault: BidVault | undefined): string {
  const v = { ...emptyBidVault(), ...(vault || {}) };
  return JSON.stringify({
    bio: v.bio,
    cover_letters: v.cover_letters,
    avatar_webp_url: v.avatar_webp_url,
    certificates: v.certificates,
    auto_populate_proposals: Boolean(v.auto_populate_proposals),
  });
}

function bidVaultToFields(vault: BidVault | undefined): Record<string, unknown> {
  const v = { ...emptyBidVault(), ...(vault || {}) };
  return {
    bid_vault_json: bidVaultToField(v),
    bio_optional: v.bio,
    cover_letter_templates_json: JSON.stringify(v.cover_letters || []),
    profile_image_webp_url: v.avatar_webp_url,
    certificates_json: JSON.stringify(v.certificates || []),
  };
}

type TeableRecord = { id: string; fields: Record<string, unknown>; createdTime?: string };

async function listTeableRecords(
  cfg: TeableConfig,
  tableId: string,
  opts: { take?: number; skip?: number; filter?: unknown } = {}
): Promise<{ records: TeableRecord[]; total?: number }> {
  const take = Math.max(1, Math.min(200, Math.floor(opts.take || 200)));
  const params = new URLSearchParams({ take: String(take) });
  if (typeof opts.skip === 'number' && Number.isFinite(opts.skip) && opts.skip > 0) {
    params.set('skip', String(Math.floor(opts.skip)));
  }
  if (opts.filter !== undefined) {
    params.set('filter', JSON.stringify(opts.filter));
  }
  return teableFetch<{ records: TeableRecord[]; total?: number }>(
    cfg,
    `/table/${tableId}/record?${params.toString()}`
  );
}

async function listAllTeableRecords(
  cfg: TeableConfig,
  tableId: string,
  opts: { take?: number; filter?: unknown } = {}
): Promise<TeableRecord[]> {
  const take = Math.max(1, Math.min(200, Math.floor(opts.take || 200)));
  const all: TeableRecord[] = [];
  let skip = 0;
  while (true) {
    const res = await listTeableRecords(cfg, tableId, { take, skip, filter: opts.filter });
    const batch = res.records || [];
    all.push(...batch);
    if (batch.length < take) break;
    skip += batch.length;
    if (skip > 50_000) break;
  }
  return all;
}

export function computeLeadFingerprint(input: {
  source_url?: string;
  title: string;
  company: string;
  location: string;
}): string {
  const cleanUrl = (input.source_url || '').trim().toLowerCase().replace(/\/+$/, '').replace(/^https?:\/\/(www\.)?/, '');
  const basis = cleanUrl
    ? `url:${cleanUrl}`
    : `sig:${input.title.trim().toLowerCase()}|${input.company.trim().toLowerCase()}|${input.location.trim().toLowerCase()}`;
  return crypto.createHash('sha256').update(basis).digest('hex').slice(0, 24);
}

/** Feature flags default ON so pre-existing accounts keep their capabilities. */
function featureEnabled(value: boolean | undefined): boolean {
  return value !== false;
}

function parseAuditLog(raw: string | undefined): AdminAuditEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => {
        const e = entry as Partial<AdminAuditEntry>;
        return {
          at: typeof e.at === 'string' ? e.at : '',
          actor_email: typeof e.actor_email === 'string' ? e.actor_email : '',
          action: typeof e.action === 'string' ? e.action : '',
          detail: typeof e.detail === 'string' ? e.detail : '',
        };
      })
      .filter((entry) => Boolean(entry.action));
  } catch {
    return [];
  }
}

function toClientUser(rec: ServerUserRecord): UserProfile {
  const {
    byok_gemini_key,
    push_subscription_json: _sub,
    last_quota_reset_event: _evt,
    pricing_notes_override: _notes,
    admin_audit_json: _audit,
    ...safe
  } = rec;
  return {
    ...safe,
    target_niches: safe.target_niches || '',
    target_locations: safe.target_locations || '',
    lead_pack_credits: Number(safe.lead_pack_credits) || 0,
    lead_pack_lots_purchased: Number(safe.lead_pack_lots_purchased) || 0,
    saved_leads_count: Number(safe.saved_leads_count) || 0,
    saved_leads_limit: Number(safe.saved_leads_limit) || savedLeadsLimitForTier(safe.tier),
    saved_leads_limit_override: Boolean(safe.saved_leads_limit_override),
    feature_bid_vault: featureEnabled(safe.feature_bid_vault),
    feature_pdf_exports: featureEnabled(safe.feature_pdf_exports),
    feature_outreach_scripts: featureEnabled(safe.feature_outreach_scripts),
    bid_vault: safe.bid_vault || emptyBidVault(),
    push_enabled: Boolean(safe.push_enabled),
    has_custom_key: Boolean(byok_gemini_key && byok_gemini_key.trim().length > 0),
  };
}

function daysFromNow(days: number): string {
  const d = new Date(Date.now() + days * 86400_000);
  return d.toISOString().slice(0, 10);
}

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3600_000).toISOString();
}

function createInitialSeed(): LocalDatabase {
  const seedRaw: Array<Omit<Lead, 'fingerprint'>> = [
    {
      id: 'lead_sample_northstar_rfp',
      title: 'Regional Dental Group Website Redesign, Local SEO & AI Call Receptionist',
      company: 'Northstar Dental Partners (7 Clinics)',
      location: 'Austin & San Antonio, TX',
      source_type: 'Formal RFP',
      source_url: 'https://procurement.northstardentalpartners.example/rfp-2026-digital',
      budget_range: '$24,000 – $38,000 + $3,500/mo retainer',
      deadline: daysFromNow(9),
      difficulty: 'Moderate',
      service_tags: ['Web Design', 'SEO', 'AEO / GEO', 'AI Receptionist'],
      niche_tags: ['Dental Healthcare', 'Web Design', 'Local SEO', 'AI Receptionist'],
      requirements: [
        'Redesign multi-location website on modern CMS with sub-1.5s Core Web Vitals and ADA WCAG 2.1 AA compliance.',
        'Build dedicated local SEO + AEO/GEO service pages for 7 Texas clinic locations targeting implant and emergency dental intent.',
        'Deploy 24/7 HIPAA-conscious AI voice receptionist to capture missed after-hours calls and route directly into OpenDental scheduling.',
        'Implement structured LocalBusiness, MedicalClinic, and FAQ schema to capture AI Overview citations in Google and ChatGPT Search.',
        'Provide 90-day transition training and monthly conversion attribution reporting per clinic.',
      ],
      gap_signals: [
        '34% missed-call rate during lunch hours and evenings',
        'Legacy WordPress site failing mobile Core Web Vitals',
        'Zero LocalBusiness or MedicalClinic JSON-LD schema across 7 clinics',
      ],
      raw_text:
        'Northstar Dental Partners operates 7 multi-specialty dental practices across Austin and San Antonio, TX. We are issuing this RFP to replace our outdated WordPress site and solve a 34% missed-call rate during lunch hours and evenings. Selected vendor will deliver a fast multi-location site, local SEO + AI search optimization (AEO/GEO) for high-value implant procedures, and an AI receptionist that books directly into our calendar. Budget allocated: $24,000 to $38,000 for phase 1 build plus $3,500/month ongoing optimization. Proposal submissions due within 9 days.',
      opportunity_score: 94,
      ai_analysis:
        'High-intent multi-location healthcare RFP with explicit capital budget, recurring retainer, and quantified missed-call pain. Pitch a phased 8-week launch anchored around immediate after-hours call recovery ROI.',
      recommended_output_type: 'PDF Proposal',
      status: 'Published',
      is_free_sample: true,
      internal_only: false,
      pitch_count: 3,
      created_at: hoursAgo(4),
    },
    {
      id: 'lead_playa_yoga_audit',
      title: 'Boutique Beachfront Yoga Retreat Missing Direct Booking & Multilingual SEO',
      company: 'Casa Sol Yoga & Wellness',
      location: 'Playa del Carmen, Mexico',
      source_type: 'Local Audit',
      source_url: 'https://casasolyoga.example/retreats',
      budget_range: '$2,800 – $5,000 + $900/mo',
      deadline: daysFromNow(12),
      difficulty: 'Low',
      service_tags: ['Web Design', 'Booking Chatbot', 'SEO'],
      niche_tags: ['Yoga Studio', 'Wellness Retreat', 'Local Marketing', 'Booking Chatbot'],
      requirements: [
        'Replace manual Instagram DM retreat inquiries with an instant bilingual (EN/ES) WhatsApp & web booking chatbot.',
        'Optimize local Google Maps and retreat-intent SEO pages targeting North American winter travelers.',
        'Integrate direct Stripe deposit checkout to cut third-party marketplace commission fees (18%).',
      ],
      gap_signals: [
        'No online retreat booking checkout — relies exclusively on manual WhatsApp replies',
        'Paying 18% commission on third-party yoga retreat directories',
        'Missing English-language schema & mobile speed score 41/100',
      ],
      raw_text:
        'Local audit in Playa del Carmen: Casa Sol Yoga & Wellness hosts 16-guest beachfront yoga teacher trainings and weekly retreats. Website has no online booking or deposit flow; guests wait 14+ hours for manual DM quotes and over half book via third-party directories taking 18% commission. Owner confirmed looking for direct booking automation and SEO before high season.',
      opportunity_score: 85,
      ai_analysis:
        'Clear margin leak from 18% directory commissions makes a direct booking chatbot and SEO sprint immediately self-funding. Lead with a concise Email Pitch showing how 2 direct retreat bookings cover the entire build.',
      recommended_output_type: 'Email Pitch',
      status: 'Published',
      is_free_sample: false,
      internal_only: false,
      pitch_count: 1,
      created_at: hoursAgo(5),
    },
    {
      id: 'lead_edinburgh_bathroom_fitter',
      title: 'Edinburgh Bathroom Fitting Specialist Needs Instant Quote Funnel & Missed-Call Capture',
      company: 'Forth & Lothian Bathroom Co.',
      location: 'Edinburgh, UK',
      source_type: 'Local Audit',
      source_url: 'https://forthlothianbathrooms.example',
      budget_range: '£3,500 – £6,000',
      deadline: daysFromNow(8),
      difficulty: 'Low',
      service_tags: ['Web Design', 'AI Receptionist', 'SEO'],
      niche_tags: ['Bathroom Fitting', 'Home Renovation', 'Local SEO', 'AI Receptionist'],
      requirements: [
        'Capture inbound calls missed while fitters are on-site using an automated UK-accent AI call responder + SMS callback.',
        'Add a 4-step bathroom renovation ballpark quote calculator (room size, wetroom/tub, postcode) to filter tyre-kickers.',
        'Rank Google Business Profile in top 3 across Morningside, Stockbridge, and Leith.',
      ],
      gap_signals: [
        'Calls go straight to generic voicemail during 08:00–17:00 installation hours',
        'No online quote estimator; outdated non-HTTPS brochure site',
      ],
      raw_text:
        'Edinburgh trades audit: Forth & Lothian Bathroom Co. handles £9k–£18k full bathroom refits across Edinburgh. Director mentioned losing 8–10 showroom enquiries per week because installers cannot answer phones on-site and the current site lacks a project estimator.',
      opportunity_score: 83,
      ai_analysis:
        'High-ticket local trade (£9k–£18k average job) losing leads strictly to on-site phone unavailability. Send a short, jargon-free Email Pitch offering a 14-day missed-call SMS/AI receptionist pilot.',
      recommended_output_type: 'Email Pitch',
      status: 'Published',
      is_free_sample: false,
      internal_only: false,
      pitch_count: 2,
      created_at: hoursAgo(7),
    },
    {
      id: 'lead_hvac_booking_reddit',
      title: 'Emergency HVAC Dispatch Missing 40+ Weekend Calls — Need AI Booking Agent',
      company: 'Summit Mechanical & Cooling LLC',
      location: 'Denver, CO',
      source_type: 'Reddit',
      source_url: 'https://reddit.com/r/HVACbusiness/comments/example_missed_calls',
      budget_range: '$4,500 setup + $1,200/mo',
      deadline: daysFromNow(3),
      difficulty: 'Low',
      service_tags: ['AI Receptionist', 'Booking Chatbot'],
      niche_tags: ['HVAC', 'Home Services', 'AI Receptionist', 'Booking Chatbot'],
      requirements: [
        'Answer inbound emergency cooling/heating phone calls within 2 rings on nights and weekends.',
        'Qualify zip code, equipment issue, and homeowner status before pushing jobs into ServiceTitan.',
        'Add SMS + website booking chatbot for non-urgent maintenance tune-ups.',
      ],
      gap_signals: [
        'Dropped 42 emergency calls during a single cold-snap weekend (~$18k lost)',
        'Current third-party answering service lacks ServiceTitan integration',
      ],
      raw_text:
        'Posted in r/HVACbusiness: Running 9 trucks in Denver metro. Our answering service dropped 42 calls last weekend during the cold snap and cost us at least $18k in emergency dispatches. Has anyone implemented an AI voice receptionist + web booking bot that actually integrates with ServiceTitan without sounding robotic? Willing to pay $4-5k setup plus monthly if it works by next week.',
      opportunity_score: 89,
      ai_analysis:
        'Urgent revenue leak with verified truck fleet size and clear willingness to pay immediately. Send a non-salesy Reddit reply demonstrating a ServiceTitan webhook flow followed by a live demo DM.',
      recommended_output_type: 'Outreach Script',
      status: 'Published',
      is_free_sample: false,
      internal_only: false,
      pitch_count: 4,
      created_at: hoursAgo(6),
    },
    {
      id: 'lead_france_copywriter_linkedin',
      title: 'Bilingual B2B SaaS Copywriter & AEO Content Partner for European Expansion',
      company: 'Clairvoyance Cloud SAS',
      location: 'Lyon, France (Remote EU)',
      source_type: 'LinkedIn Hiring',
      source_url: 'https://linkedin.com/jobs/view/example-france-copywriter',
      budget_range: '€4,500 – €7,000/mo retainer',
      deadline: daysFromNow(14),
      difficulty: 'Moderate',
      service_tags: ['SEO', 'AEO / GEO'],
      niche_tags: ['Copywriter', 'B2B SaaS', 'France', 'AEO / GEO'],
      requirements: [
        'Rewrite 18 core product & vertical landing pages in crisp English and French for EU mid-market buyers.',
        'Build structured comparison guides optimized for ChatGPT Search & Google AI Overviews.',
        'Deliver 6 customer case studies and quarterly outbound email sequences.',
      ],
      gap_signals: [
        'Direct literal French-to-English translations hurting UK/US demo conversion',
        'Zero citation presence in AI answer engines for core compliance queries',
      ],
      raw_text:
        'Clairvoyance Cloud (Lyon, France) is seeking a senior B2B SaaS copywriter (freelance retainer or FTE) to overhaul English & French product messaging, launch 6 enterprise case studies, and build AI-search-ready comparison hubs. Retainer budget €4.5k–€7k/mo.',
      opportunity_score: 86,
      ai_analysis:
        'Well-funded European SaaS team open to a specialized monthly retainer over a slow full-time hire. Position a 30-day messaging sprint + AEO landing page overhaul.',
      recommended_output_type: 'Email Pitch',
      status: 'Published',
      is_free_sample: false,
      internal_only: false,
      pitch_count: 1,
      created_at: hoursAgo(9),
    },
    {
      id: 'lead_bali_furniture_upwork',
      title: 'Artisan Teak Furniture Repair & Custom Restoration Workshop — Web Catalog & Booking',
      company: 'Ubud Heritage Timber & Restoration',
      location: 'Ubud, Bali, Indonesia',
      source_type: 'Upwork',
      source_url: 'https://upwork.com/jobs/example-bali-furniture-restoration',
      budget_range: '$3,200 – $5,500',
      deadline: daysFromNow(7),
      difficulty: 'Low',
      service_tags: ['Web Design', 'Booking Chatbot', 'SEO'],
      niche_tags: ['Furniture Repair', 'Hospitality Design', 'Bali', 'Web Design'],
      requirements: [
        'Build photo-forward restoration portfolio targeting boutique villa managers and luxury resorts in Bali.',
        'Add WhatsApp-connected quote form allowing villa owners to upload damaged furniture photos for fast estimates.',
        'Local Google Maps SEO for "teak restoration Bali" and "villa furniture repair Canggu / Ubud".',
      ],
      gap_signals: [
        'Zero web presence beyond an outdated Facebook page',
        'Losing luxury resort maintenance contracts to competitors with online quote portals',
      ],
      raw_text:
        'Upwork post from Bali workshop owner: We restore antique teak and custom hospitality furniture for villas across Ubud, Canggu, and Seminyak. Need a clean website with photo quote upload connected to WhatsApp and local SEO so resort managers find us directly. Budget $3,200–$5,500.',
      opportunity_score: 82,
      ai_analysis:
        'Clean, well-scoped international niche brief with an explicit budget and clear B2B hospitality buyer angle. Pitch a lightweight photo-upload quote flow + local SEO launch in 3 weeks.',
      recommended_output_type: 'PDF Proposal',
      status: 'Published',
      is_free_sample: false,
      internal_only: false,
      pitch_count: 0,
      created_at: hoursAgo(11),
    },
    {
      id: 'lead_internal_pe_rollups',
      title: 'Private Equity Home Services Roll-Up — 19 Brands AI Receptionist & AEO Audit',
      company: 'Redwood Industrial Holdings (19 Portfolio Co.)',
      location: 'Chicago, IL',
      source_type: 'Local Audit',
      source_url: 'https://redwoodholdings.example/portfolio-ops',
      budget_range: '$85,000 pilot + $14,000/mo rollout',
      deadline: daysFromNow(5),
      difficulty: 'High',
      service_tags: ['AI Receptionist', 'AEO / GEO', 'SEO'],
      niche_tags: ['Private Equity', 'Home Services', 'AI Receptionist', 'AEO / GEO'],
      requirements: [
        'Standardize after-hours AI call answering across 19 plumbing, roofing, and electrical subsidiaries.',
        'Audit and unify Google Business Profiles, schema markup, and AI search citation authority across all 19 markets.',
        'Executive revenue attribution dashboard reporting booked job value per subsidiary.',
      ],
      gap_signals: [
        'Fragmented answering services across 19 acquired brands with 29% average missed calls',
      ],
      raw_text:
        'Internal warm intelligence: Operating partner at Redwood Industrial Holdings confirmed Q1 mandate to deploy unified AI voice receptionists and local AEO across 19 acquired Midwest home-services brands. Pilot budget $85k with $14k/mo ongoing management.',
      opportunity_score: 98,
      ai_analysis:
        'Flagship private-equity portfolio opportunity with multi-location expansion economics. Flagged internal-only for direct partner outreach before marketplace syndication.',
      recommended_output_type: 'PDF Proposal',
      status: 'Published',
      is_free_sample: false,
      internal_only: true,
      pitch_count: 0,
      created_at: hoursAgo(3),
    },
  ];

  const leads: Lead[] = seedRaw.map((l) => ({
    ...l,
    fingerprint: computeLeadFingerprint(l),
  }));

  const reports: DailyReport[] = [
    {
      id: 'rep_initial_morning',
      report_date: currentNewYorkDateString(),
      total_leads_found: leads.length,
      high_score_count: leads.length,
      summary_markdown: [
        `### Morning Lead Digest — ${currentNewYorkDateString()} (06:00 America/New_York)`,
        '',
        `- **Total Ingested (24h):** ${leads.length} qualified global opportunities`,
        `- **High-Score Leads (≥ 65):** ${leads.length} opportunities (1 marked Internal Only)`,
        '- **Top Global Signals:**',
        '  1. **98/100 [Internal]** Redwood Industrial Holdings — 19-Brand AI Receptionist & AEO ($85k pilot)',
        '  2. **94/100 [Sample]** Northstar Dental Partners (Texas) — Web Redesign, SEO & AI Receptionist ($24k–$38k)',
        '  3. **89/100** Summit Mechanical & Cooling (Denver) — HVAC AI Booking Agent ($4.5k + $1.2k/mo)',
        '  4. **86/100** Clairvoyance Cloud (Lyon, France) — B2B SaaS Copywriter & AEO (€4.5k–€7k/mo)',
        '  5. **85/100** Casa Sol Yoga (Playa del Carmen) — Direct Booking & Retreat SEO ($2.8k–$5k)',
      ].join('\n'),
      created_at: hoursAgo(2),
    },
  ];

  return {
    leads,
    users: [],
    proposals: [],
    reports,
    savedLeads: [],
  };
}

function readLocalDb(): LocalDatabase {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as LocalDatabase;
      if (parsed && Array.isArray(parsed.leads)) {
        // Backfill newly added optional fields seamlessly on existing local data
        parsed.leads = parsed.leads.map((l) => ({
          ...l,
          niche_tags: Array.isArray(l.niche_tags) && l.niche_tags.length > 0 ? l.niche_tags : l.service_tags || [],
          gap_signals: Array.isArray(l.gap_signals) ? l.gap_signals : [],
          pitch_count: Number(l.pitch_count) || 0,
          fingerprint: l.fingerprint || computeLeadFingerprint(l),
          dedupe_hash: l.dedupe_hash || l.fingerprint || computeLeadFingerprint(l),
        }));
        parsed.users = (parsed.users || []).map((u) => ({
          ...u,
          saved_leads_count: Number(u.saved_leads_count) || 0,
          saved_leads_limit: Number(u.saved_leads_limit) || savedLeadsLimitForTier(u.tier),
          bid_vault: u.bid_vault || emptyBidVault(),
        }));
        parsed.savedLeads = Array.isArray(parsed.savedLeads) ? parsed.savedLeads : [];
        return parsed;
      }
    }
  } catch {
    // Re-seed if unreadable
  }
  const seeded = createInitialSeed();
  writeLocalDb(seeded);
  return seeded;
}

function writeLocalDb(db: LocalDatabase): void {
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2), 'utf-8');
}

async function teableFetch<T>(
  cfg: TeableConfig,
  endpoint: string,
  options?: RequestInit
): Promise<T> {
  const res = await fetch(`${cfg.baseUrl}${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Teable API error (${res.status}): ${body.slice(0, 240)}`);
  }
  return (await res.json()) as T;
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw !== 'string') return (raw as T) ?? fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeStringArrayParse(raw: unknown): string[] {
  const parsed = safeJsonParse<unknown>(raw, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.map((item) => String(item ?? '').trim()).filter(Boolean);
}

function parseTagList(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((t) => String(t).trim()).filter(Boolean);
  if (typeof raw === 'string') {
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function mapTeableRecordToLead(record: {
  id: string;
  fields: Record<string, unknown>;
  createdTime?: string;
}): Lead {
  const f = record.fields || {};
  const nicheTags = parseTagList(f.niche_tags ?? f.service_tags);
  const serviceTags = parseTagList(f.service_tags) as ServiceTag[];
  const baseLead: Lead = {
    id: record.id,
    title: String(f.title || 'Untitled Opportunity'),
    company: String(f.company || 'Not disclosed'),
    location: String(f.location || 'Remote / Global'),
    source_type: (f.source_type as SourceType) || 'Formal RFP',
    source_url: String(f.source_url || ''),
    budget_range: String(f.budget_range || 'Budget not stated'),
    deadline: typeof f.deadline === 'string' ? f.deadline.slice(0, 10) : '',
    difficulty: (f.difficulty as Lead['difficulty']) || 'Moderate',
    service_tags: serviceTags,
    niche_tags: nicheTags.length > 0 ? nicheTags : serviceTags,
    requirements: safeStringArrayParse(f.requirements_json),
    gap_signals: safeStringArrayParse(f.gap_signals_json),
    raw_text: String(f.raw_text || ''),
    opportunity_score: Number(f.opportunity_score) || 0,
    ai_analysis: String(f.ai_analysis || ''),
    recommended_output_type:
      f.recommended_output_type === 'Outreach Script' || f.recommended_output_type === 'Email Pitch'
        ? (f.recommended_output_type as ProposalOutputType)
        : 'PDF Proposal',
    status: (f.status as LeadStatus) || 'Published',
    is_free_sample: Boolean(f.is_free_sample),
    internal_only: Boolean(f.internal_only),
    assigned_buyer_email: typeof f.assigned_buyer_email === 'string' ? f.assigned_buyer_email : undefined,
    assigned_user_id: typeof f.assigned_user_id === 'string' ? f.assigned_user_id : undefined,
    pack_delivered_at: typeof f.pack_delivered_at === 'string' ? f.pack_delivered_at : undefined,
    fingerprint: typeof f.fingerprint === 'string' ? f.fingerprint : undefined,
    dedupe_hash: typeof f.dedupe_hash === 'string' ? f.dedupe_hash : undefined,
    pitch_count: Number(f.pitch_count) || 0,
    created_at: record.createdTime || new Date().toISOString(),
  };
  if (!baseLead.fingerprint) {
    baseLead.fingerprint = computeLeadFingerprint(baseLead);
  }
  if (!baseLead.dedupe_hash) {
    baseLead.dedupe_hash = baseLead.fingerprint;
  }
  return baseLead;
}

function mapLeadToTeableFields(lead: Omit<Lead, 'id' | 'created_at'>): Record<string, unknown> {
  return {
    title: lead.title,
    company: lead.company,
    location: lead.location,
    source_type: lead.source_type,
    source_url: lead.source_url,
    budget_range: lead.budget_range,
    deadline: lead.deadline || null,
    difficulty: lead.difficulty,
    niche_tags: (lead.niche_tags || []).join(', '),
    requirements_json: JSON.stringify(lead.requirements ?? []),
    gap_signals_json: JSON.stringify(lead.gap_signals ?? []),
    raw_text: lead.raw_text,
    opportunity_score: lead.opportunity_score,
    ai_analysis: lead.ai_analysis,
    status: lead.status,
    is_free_sample: lead.is_free_sample,
    internal_only: lead.internal_only,
    assigned_buyer_email: lead.assigned_buyer_email || '',
    assigned_user_id: lead.assigned_user_id || '',
    pack_delivered_at: lead.pack_delivered_at || null,
    fingerprint: lead.fingerprint || computeLeadFingerprint(lead),
    dedupe_hash: lead.dedupe_hash || lead.fingerprint || computeLeadFingerprint(lead),
  };
}

export interface ViewerContext {
  user: UserProfile | null;
  isAdmin: boolean;
}

function redactIdentifyingDetails(text: string, company: string): string {
  if (!text) return '';
  let cleaned = text.replace(/https?:\/\/\S+/gi, '[link hidden]');
  const trimmedCompany = company.trim();
  if (
    trimmedCompany &&
    trimmedCompany.length >= 3 &&
    !/^(not disclosed|unknown)$/i.test(trimmedCompany)
  ) {
    const escaped = trimmedCompany.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(escaped, 'gi'), 'this organization');
    const coreWords = trimmedCompany
      .replace(/\(.*?\)/g, '')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !/^(llc|inc|ltd|group|partners|corp|systems|co\.?|sas)$/i.test(w));
    if (coreWords.length >= 2) {
      const prefix = coreWords.slice(0, 2).join(' ').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      cleaned = cleaned.replace(new RegExp(prefix, 'gi'), 'this organization');
    }
  }
  return cleaned;
}

/**
 * Enforces Database Visibility Guardrail strictly on the server:
 * - Never returns internal_only === true or status !== 'Published' to non-admin callers
 *   (even if accidentally flagged is_free_sample === true).
 * - Redacts company, source_url, raw_text, requirements, gap_signals, and identifying strings
 *   on non-sample leads for Free / unauthenticated viewers before sending to the browser.
 */
export function sanitizeLeadForViewer(lead: Lead, viewer: ViewerContext): Lead | null {
  if (!viewer.isAdmin) {
    if (lead.internal_only) return null;
    if (lead.status !== 'Published') return null;
  }

  const isAssignedPackBuyer =
    Boolean(viewer.user) &&
    (lead.assigned_user_id === viewer.user?.id ||
      (Boolean(lead.assigned_buyer_email) &&
        lead.assigned_buyer_email?.toLowerCase() === viewer.user?.email.toLowerCase()));

  const hasFullAccess =
    viewer.isAdmin ||
    isAssignedPackBuyer ||
    (lead.is_free_sample && !lead.internal_only && lead.status === 'Published') ||
    (viewer.user !== null && viewer.user.tier !== 'Free');

  if (hasFullAccess) {
    return {
      ...lead,
      is_locked: false,
      requirements_count: lead.requirements.length,
    };
  }

  return {
    ...lead,
    title: redactIdentifyingDetails(lead.title, lead.company),
    company: 'Verified Organization (Upgrade to Reveal)',
    source_url: '',
    raw_text: '',
    requirements: [],
    gap_signals: [],
    assigned_buyer_email: undefined,
    assigned_user_id: undefined,
    fingerprint: undefined,
    ai_analysis: redactIdentifyingDetails(lead.ai_analysis, lead.company),
    requirements_count: lead.requirements.length,
    is_locked: true,
  };
}

// ============================================================================
// LEADS CRUD, DEDUPLICATION & EXPIRY SWEEPER
// ============================================================================

export async function getAllLeadsRaw(): Promise<Lead[]> {
  const cfg = getTeableConfig();
  if (cfg) {
    const records = await listAllTeableRecords(cfg, cfg.leadsTableId, { take: 200 });
    return records.map(mapTeableRecordToLead);
  }
  const db = readLocalDb();
  return [...db.leads].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function listLeadsForViewer(viewer: ViewerContext): Promise<Lead[]> {
  const raw = await getAllLeadsRaw();
  const visible: Lead[] = [];
  for (const lead of raw) {
    const sanitized = sanitizeLeadForViewer(lead, viewer);
    if (sanitized) visible.push(sanitized);
  }
  return visible;
}

export async function getLeadByIdRaw(id: string): Promise<Lead | null> {
  const cfg = getTeableConfig();
  if (cfg) {
    try {
      const rec = await teableFetch<{ id: string; fields: Record<string, unknown>; createdTime?: string }>(
        cfg,
        `/table/${cfg.leadsTableId}/record/${encodeURIComponent(id)}`
      );
      return rec?.id ? mapTeableRecordToLead(rec) : null;
    } catch {
      return null;
    }
  }
  const leads = await getAllLeadsRaw();
  return leads.find((l) => l.id === id) || null;
}

export async function getLeadsByIdsRaw(ids: string[]): Promise<Map<string, Lead>> {
  const uniqueIds = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  const out = new Map<string, Lead>();
  await Promise.all(
    uniqueIds.map(async (id) => {
      const lead = await getLeadByIdRaw(id);
      if (lead) out.set(id, lead);
    })
  );
  return out;
}

export async function findLeadByFingerprint(fingerprint: string): Promise<Lead | null> {
  const leads = await getAllLeadsRaw();
  return leads.find((l) => l.fingerprint === fingerprint) || null;
}

export async function findLeadByDedupeHash(hash: string): Promise<Lead | null> {
  const leads = await getAllLeadsRaw();
  return (
    leads.find((l) => (l.dedupe_hash || l.fingerprint) === hash) ||
    null
  );
}

export async function createLead(
  input: Omit<Lead, 'id' | 'created_at' | 'pitch_count'> & { pitch_count?: number }
): Promise<Lead> {
  const fingerprint = input.fingerprint || computeLeadFingerprint(input);
  const fullInput: Omit<Lead, 'id' | 'created_at'> = {
    ...input,
    niche_tags: input.niche_tags?.length ? input.niche_tags : input.service_tags || [],
    gap_signals: input.gap_signals || [],
    pitch_count: input.pitch_count ?? 0,
    fingerprint,
  };

  const cfg = getTeableConfig();
  if (cfg) {
    const res = await teableFetch<{
      records: Array<{ id: string; fields: Record<string, unknown>; createdTime?: string }>;
    }>(cfg, `/table/${cfg.leadsTableId}/record`, {
      method: 'POST',
      body: JSON.stringify({
        records: [{ fields: mapLeadToTeableFields(fullInput) }],
      }),
    });
    return mapTeableRecordToLead(res.records[0]);
  }

  const db = readLocalDb();
  const created: Lead = {
    ...fullInput,
    id: `lead_${crypto.randomBytes(6).toString('hex')}`,
    created_at: new Date().toISOString(),
  };
  db.leads.unshift(created);
  writeLocalDb(db);
  return created;
}

export async function updateLead(
  id: string,
  patch: Partial<Omit<Lead, 'id' | 'created_at'>>
): Promise<Lead | null> {
  const cfg = getTeableConfig();
  if (cfg) {
    const existing = await getLeadByIdRaw(id);
    if (!existing) return null;
    const merged: Omit<Lead, 'id' | 'created_at'> = {
      ...existing,
      ...patch,
    };
    const res = await teableFetch<{
      id: string;
      fields: Record<string, unknown>;
      createdTime?: string;
    }>(cfg, `/table/${cfg.leadsTableId}/record/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        record: { fields: mapLeadToTeableFields(merged) },
      }),
    });
    return mapTeableRecordToLead(res);
  }

  const db = readLocalDb();
  const idx = db.leads.findIndex((l) => l.id === id);
  if (idx === -1) return null;
  db.leads[idx] = { ...db.leads[idx], ...patch };
  writeLocalDb(db);
  return db.leads[idx];
}

export async function incrementLeadPitchCount(id: string): Promise<void> {
  const cfg = getTeableConfig();
  if (cfg) return; // Pitch count optional in Teable schema
  const db = readLocalDb();
  const idx = db.leads.findIndex((l) => l.id === id);
  if (idx !== -1) {
    db.leads[idx].pitch_count = (Number(db.leads[idx].pitch_count) || 0) + 1;
    writeLocalDb(db);
  }
}

export async function deleteLead(id: string): Promise<boolean> {
  const cfg = getTeableConfig();
  if (cfg) {
    await teableFetch(cfg, `/table/${cfg.leadsTableId}/record/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    return true;
  }

  const db = readLocalDb();
  const before = db.leads.length;
  db.leads = db.leads.filter((l) => l.id !== id);
  if (db.leads.length === before) return false;
  writeLocalDb(db);
  return true;
}

// ============================================================================
// USERS CRUD (BYOK key & Push subscription stay strictly server-side)
// ============================================================================

function mapTeableRecordToServerUser(record: {
  id: string;
  fields: Record<string, unknown>;
  createdTime?: string;
}): ServerUserRecord {
  const f = record.fields || {};
  const byok = typeof f.byok_gemini_key === 'string' ? f.byok_gemini_key.trim() : '';
  const tier = normalizeUserTier(f);
  return {
    id: record.id,
    email: String(f.email || ''),
    name: String(f.name || ''),
    agency_name: String(f.agency_name || ''),
    agency_logo_url: String(f.agency_logo_url || ''),
    services: Array.isArray(f.services) ? (f.services as ServiceTag[]) : [],
    target_niches: String(f.target_niches || ''),
    target_locations: String(f.target_locations || ''),
    min_budget: Number(f.min_budget) || 0,
    portfolio_summary: String(f.portfolio_summary || ''),
    tier,
    proposals_remaining: Number(f.proposals_remaining) || 0,
    lead_pack_credits: Number(f.lead_pack_credits) || 0,
    lead_pack_lots_purchased: Number(f.lead_pack_lots_purchased) || 0,
    saved_leads_count: Number(f.saved_leads_count) || 0,
    saved_leads_limit: Number(f.saved_leads_limit) || savedLeadsLimitForTier(tier),
    saved_leads_limit_override: Boolean(f.saved_leads_limit_override),
    feature_bid_vault: featureEnabled(f.feature_bid_vault as boolean | undefined),
    feature_pdf_exports: featureEnabled(f.feature_pdf_exports as boolean | undefined),
    feature_outreach_scripts: featureEnabled(f.feature_outreach_scripts as boolean | undefined),
    pricing_notes_override: typeof f.pricing_notes_override === 'string' ? f.pricing_notes_override : '',
    admin_audit_json: typeof f.admin_audit_json === 'string' ? f.admin_audit_json : '',
    bid_vault: parseBidVault(f),
    has_custom_key: byok.length > 0,
    byok_gemini_key: byok,
    push_subscription_json: typeof f.push_subscription_json === 'string' ? f.push_subscription_json : '',
    last_quota_reset_event: typeof f.last_quota_reset_event === 'string' ? f.last_quota_reset_event : '',
    plan_tier:
      f.plan_tier === 'Solo' || f.plan_tier === 'Agency'
        ? (f.plan_tier as 'Solo' | 'Agency')
        : tier === 'Solo' || tier === 'Agency'
          ? tier
          : '',
    solo_pdf_used_month: Number(f.solo_pdf_used_month) || 0,
    quota_period_ym: typeof f.quota_period_ym === 'string' ? f.quota_period_ym : '',
    push_enabled: Boolean(f.push_enabled),
    stripe_customer_id: String(f.stripe_customer_id || ''),
    created_at: record.createdTime || new Date().toISOString(),
  };
}

async function findServerUserById(id: string): Promise<ServerUserRecord | null> {
  const cfg = getTeableConfig();
  if (cfg) {
    const res = await teableFetch<{
      records: Array<{ id: string; fields: Record<string, unknown>; createdTime?: string }>;
    }>(cfg, `/table/${cfg.usersTableId}/record?take=200`);
    const match = (res.records || []).find((r) => r.id === id);
    return match ? mapTeableRecordToServerUser(match) : null;
  }

  const db = readLocalDb();
  return db.users.find((u) => u.id === id) || null;
}

export interface BillingUserState {
  id: string;
  tier: UserProfile['tier'];
  proposals_remaining: number;
  lead_pack_credits: number;
  lead_pack_lots_purchased: number;
  stripe_customer_id: string;
  saved_leads_limit: number;
  saved_leads_limit_override: boolean;
  plan_tier?: 'Solo' | 'Agency' | '';
  solo_pdf_used_month?: number;
  quota_period_ym?: string;
  last_quota_reset_event?: string;
}

/** Server-only billing snapshot used by Stripe webhooks (includes idempotency marker). */
export async function getBillingUserState(id: string): Promise<BillingUserState | null> {
  const rec = await findServerUserById(id);
  if (!rec) return null;
  return {
    id: rec.id,
    tier: rec.tier,
    proposals_remaining: rec.proposals_remaining,
    lead_pack_credits: rec.lead_pack_credits,
    lead_pack_lots_purchased: rec.lead_pack_lots_purchased,
    stripe_customer_id: rec.stripe_customer_id,
    saved_leads_limit: rec.saved_leads_limit,
    saved_leads_limit_override: Boolean(rec.saved_leads_limit_override),
    plan_tier: rec.plan_tier,
    solo_pdf_used_month: rec.solo_pdf_used_month,
    quota_period_ym: rec.quota_period_ym,
    last_quota_reset_event: rec.last_quota_reset_event,
  };
}

export async function getUserByokKeyServerOnly(userId: string): Promise<string | null> {
  const rec = await findServerUserById(userId);
  if (!rec || rec.tier !== 'Agency') return null;
  return rec.byok_gemini_key?.trim() || null;
}

export async function findUserByEmail(email: string): Promise<UserProfile | null> {
  const normalized = email.trim().toLowerCase();
  const cfg = getTeableConfig();
  if (cfg) {
    const res = await teableFetch<{
      records: Array<{ id: string; fields: Record<string, unknown>; createdTime?: string }>;
    }>(cfg, `/table/${cfg.usersTableId}/record?take=200`);
    const match = (res.records || []).find(
      (r) => String(r.fields?.email || '').trim().toLowerCase() === normalized
    );
    return match ? toClientUser(mapTeableRecordToServerUser(match)) : null;
  }

  const db = readLocalDb();
  const found = db.users.find((u) => u.email.toLowerCase() === normalized);
  return found ? toClientUser(found) : null;
}

export async function findUserByStripeCustomerId(
  customerId: string
): Promise<UserProfile | null> {
  const needle = customerId.trim();
  if (!needle) return null;
  const cfg = getTeableConfig();
  if (cfg) {
    const res = await teableFetch<{
      records: Array<{ id: string; fields: Record<string, unknown>; createdTime?: string }>;
    }>(cfg, `/table/${cfg.usersTableId}/record?take=200`);
    const match = (res.records || []).find(
      (r) => String(r.fields.stripe_customer_id || '').trim() === needle
    );
    return match ? toClientUser(mapTeableRecordToServerUser(match)) : null;
  }
  const db = readLocalDb();
  const found = db.users.find((u) => String(u.stripe_customer_id || '').trim() === needle);
  return found ? toClientUser(found) : null;
}

export async function findUserById(id: string): Promise<UserProfile | null> {
  const rec = await findServerUserById(id);
  return rec ? toClientUser(rec) : null;
}

export async function listPushSubscribedUsers(): Promise<
  Array<{ id: string; email: string; target_niches: string; target_locations: string }>
> {
  const cfg = getTeableConfig();
  if (cfg) {
    const res = await teableFetch<{
      records: Array<{ id: string; fields: Record<string, unknown>; createdTime?: string }>;
    }>(cfg, `/table/${cfg.usersTableId}/record?take=200`);
    return (res.records || [])
      .map(mapTeableRecordToServerUser)
      .filter((u) => u.push_enabled)
      .map((u) => ({
        id: u.id,
        email: u.email,
        target_niches: u.target_niches,
        target_locations: u.target_locations,
      }));
  }

  const db = readLocalDb();
  return db.users
    .filter((u) => u.push_enabled)
    .map((u) => ({
      id: u.id,
      email: u.email,
      target_niches: u.target_niches,
      target_locations: u.target_locations,
    }));
}

export async function upsertUserByEmail(
  email: string,
  defaults?: Partial<UserProfile>
): Promise<UserProfile> {
  const existing = await findUserByEmail(email);
  if (existing) return existing;

  const normalized = email.trim().toLowerCase();
  const base: Omit<ServerUserRecord, 'id' | 'created_at'> = {
    email: normalized,
    name: defaults?.name || normalized.split('@')[0],
    agency_name: defaults?.agency_name || '',
    agency_logo_url: defaults?.agency_logo_url || '',
    services: defaults?.services || ['SEO', 'AEO / GEO', 'Web Design'],
    target_niches: defaults?.target_niches || 'SEO, AEO / GEO, AI Receptionist, Web Design',
    target_locations: defaults?.target_locations || 'US, UK, Canada, Remote',
    min_budget: defaults?.min_budget ?? 3500,
    portfolio_summary: defaults?.portfolio_summary || '',
    tier: defaults?.tier || 'Free',
    proposals_remaining: defaults?.proposals_remaining ?? 1,
    lead_pack_credits: defaults?.lead_pack_credits ?? 0,
    lead_pack_lots_purchased: defaults?.lead_pack_lots_purchased ?? 0,
    saved_leads_count: defaults?.saved_leads_count ?? 0,
    saved_leads_limit: defaults?.saved_leads_limit ?? savedLeadsLimitForTier(defaults?.tier || 'Free'),
    saved_leads_limit_override: Boolean(defaults?.saved_leads_limit_override),
    feature_bid_vault: featureEnabled(defaults?.feature_bid_vault),
    feature_pdf_exports: featureEnabled(defaults?.feature_pdf_exports),
    feature_outreach_scripts: featureEnabled(defaults?.feature_outreach_scripts),
    pricing_notes_override: '',
    admin_audit_json: '[]',
    bid_vault: defaults?.bid_vault || emptyBidVault(),
    has_custom_key: false,
    plan_tier: defaults?.tier === 'Solo' || defaults?.tier === 'Agency' ? defaults.tier : '',
    solo_pdf_used_month: 0,
    quota_period_ym: currentNewYorkYearMonth(),
    push_enabled: false,
    stripe_customer_id: defaults?.stripe_customer_id || '',
  };

  const cfg = getTeableConfig();
  if (cfg) {
    const res = await teableFetch<{
      records: Array<{ id: string; fields: Record<string, unknown>; createdTime?: string }>;
    }>(cfg, `/table/${cfg.usersTableId}/record`, {
      method: 'POST',
      body: JSON.stringify({
        records: [
          {
            fields: {
              email: base.email,
              name: base.name,
              agency_name: base.agency_name,
              agency_logo_url: base.agency_logo_url,
              target_niches: base.target_niches,
              target_locations: base.target_locations,
              min_budget: base.min_budget,
              portfolio_summary: base.portfolio_summary,
              tier: base.tier,
              plan_tier: base.plan_tier || null,
              proposals_remaining: base.proposals_remaining,
              solo_pdf_used_month: base.solo_pdf_used_month || 0,
              quota_period_ym: base.quota_period_ym || currentNewYorkYearMonth(),
              lead_pack_credits: base.lead_pack_credits,
              lead_pack_lots_purchased: base.lead_pack_lots_purchased,
              saved_leads_count: base.saved_leads_count,
              saved_leads_limit: base.saved_leads_limit,
              saved_leads_limit_override: Boolean(base.saved_leads_limit_override),
              feature_bid_vault: featureEnabled(base.feature_bid_vault),
              feature_pdf_exports: featureEnabled(base.feature_pdf_exports),
              feature_outreach_scripts: featureEnabled(base.feature_outreach_scripts),
              pricing_notes_override: base.pricing_notes_override || '',
              admin_audit_json: base.admin_audit_json || '[]',
              ...bidVaultToFields(base.bid_vault),
              push_enabled: base.push_enabled,
              stripe_customer_id: base.stripe_customer_id,
            },
          },
        ],
      }),
    });
    return toClientUser({
      ...base,
      id: res.records[0].id,
      created_at: res.records[0].createdTime || new Date().toISOString(),
    });
  }

  const db = readLocalDb();
  const created: ServerUserRecord = {
    ...base,
    id: `usr_${crypto.randomBytes(6).toString('hex')}`,
    created_at: new Date().toISOString(),
  };
  db.users.push(created);
  writeLocalDb(db);
  return toClientUser(created);
}

export async function updateUser(
  id: string,
  patch: Partial<
    Omit<ServerUserRecord, 'id' | 'email' | 'created_at' | 'has_custom_key'>
  >
): Promise<UserProfile | null> {
  const cfg = getTeableConfig();
  if (cfg) {
    const existing = await findServerUserById(id);
    if (!existing) return null;
    const merged: ServerUserRecord = { ...existing, ...patch };
    await teableFetch(cfg, `/table/${cfg.usersTableId}/record/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        record: {
          fields: {
            name: merged.name,
            agency_name: merged.agency_name,
            agency_logo_url: merged.agency_logo_url,
            services: merged.services || [],
            target_niches: merged.target_niches,
            target_locations: merged.target_locations,
            min_budget: merged.min_budget,
            portfolio_summary: merged.portfolio_summary,
            tier: merged.tier,
            plan_tier:
              merged.plan_tier || (merged.tier === 'Solo' || merged.tier === 'Agency' ? merged.tier : null),
            proposals_remaining: merged.proposals_remaining,
            solo_pdf_used_month: merged.solo_pdf_used_month || 0,
            quota_period_ym: merged.quota_period_ym || currentNewYorkYearMonth(),
            lead_pack_credits: merged.lead_pack_credits || 0,
            lead_pack_lots_purchased: merged.lead_pack_lots_purchased || 0,
            saved_leads_count: merged.saved_leads_count || 0,
            saved_leads_limit: merged.saved_leads_limit || savedLeadsLimitForTier(merged.tier),
            saved_leads_limit_override: Boolean(merged.saved_leads_limit_override),
            feature_bid_vault: featureEnabled(merged.feature_bid_vault),
            feature_pdf_exports: featureEnabled(merged.feature_pdf_exports),
            feature_outreach_scripts: featureEnabled(merged.feature_outreach_scripts),
            pricing_notes_override: merged.pricing_notes_override || '',
            admin_audit_json: merged.admin_audit_json || '[]',
            ...bidVaultToFields(merged.bid_vault),
            push_enabled: merged.push_enabled,
            push_subscription_json: merged.push_subscription_json || '',
            last_quota_reset_event: merged.last_quota_reset_event || '',
            stripe_customer_id: merged.stripe_customer_id,
          },
        },
      }),
    });
    return toClientUser(merged);
  }

  const db = readLocalDb();
  const idx = db.users.findIndex((u) => u.id === id);
  if (idx === -1) return null;
  db.users[idx] = { ...db.users[idx], ...patch };
  writeLocalDb(db);
  return toClientUser(db.users[idx]);
}

// ============================================================================
// SUPERADMIN ACCOUNT MANAGEMENT (role-gated at the route layer)
// ============================================================================

export interface SuperAdminAccountPatch {
  saved_leads_limit?: number;
  saved_leads_limit_override?: boolean;
  feature_bid_vault?: boolean;
  feature_pdf_exports?: boolean;
  feature_outreach_scripts?: boolean;
  lead_pack_credits_delta?: number;
  pricing_notes_override?: string;
}

function toSuperAdminAccount(rec: ServerUserRecord): SuperAdminAccount {
  return {
    id: rec.id,
    email: rec.email,
    name: rec.name,
    agency_name: rec.agency_name,
    tier: rec.tier,
    plan_tier: rec.plan_tier || '',
    proposals_remaining: Number(rec.proposals_remaining) || 0,
    lead_pack_credits: Number(rec.lead_pack_credits) || 0,
    lead_pack_lots_purchased: Number(rec.lead_pack_lots_purchased) || 0,
    saved_leads_count: Number(rec.saved_leads_count) || 0,
    saved_leads_limit: Number(rec.saved_leads_limit) || savedLeadsLimitForTier(rec.tier),
    saved_leads_limit_override: Boolean(rec.saved_leads_limit_override),
    feature_bid_vault: featureEnabled(rec.feature_bid_vault),
    feature_pdf_exports: featureEnabled(rec.feature_pdf_exports),
    feature_outreach_scripts: featureEnabled(rec.feature_outreach_scripts),
    pricing_notes_override: rec.pricing_notes_override || '',
    is_super_admin: false,
    created_at: rec.created_at,
  };
}

async function listAllServerUsers(): Promise<ServerUserRecord[]> {
  const cfg = getTeableConfig();
  if (cfg) {
    const records = await listAllTeableRecords(cfg, cfg.usersTableId, { take: 200 });
    return records.map(mapTeableRecordToServerUser);
  }
  const db = readLocalDb();
  return db.users;
}

export async function listAccountsForSuperAdmin(opts: {
  q?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: SuperAdminAccount[]; total: number; page: number; limit: number }> {
  const q = (opts.q || '').trim().toLowerCase();
  const page = Math.max(1, Math.floor(opts.page || 1));
  const limit = Math.max(1, Math.min(100, Math.floor(opts.limit || 25)));
  const all = await listAllServerUsers();
  const filtered = q
    ? all.filter((u) =>
        [u.email, u.name, u.agency_name, u.tier]
          .map((v) => String(v || '').toLowerCase())
          .some((v) => v.includes(q))
      )
    : all;
  filtered.sort((a, b) => b.created_at.localeCompare(a.created_at));
  const start = (page - 1) * limit;
  return {
    items: filtered.slice(start, start + limit).map(toSuperAdminAccount),
    total: filtered.length,
    page,
    limit,
  };
}

export async function getAccountDetailForSuperAdmin(id: string): Promise<SuperAdminAccountDetail | null> {
  const rec = await findServerUserById(id);
  if (!rec) return null;
  return {
    ...toSuperAdminAccount(rec),
    audit_log: parseAuditLog(rec.admin_audit_json),
  };
}

export async function updateAccountForSuperAdmin(
  id: string,
  patch: SuperAdminAccountPatch,
  actorEmail: string
): Promise<SuperAdminAccountDetail | null> {
  const rec = await findServerUserById(id);
  if (!rec) return null;
  const now = new Date().toISOString();
  const entries: AdminAuditEntry[] = [];
  const changes: string[] = [];
  const fields: Partial<ServerUserRecord> = {};

  if (typeof patch.saved_leads_limit === 'number') {
    const next = Math.max(1, Math.min(1_000_000, Math.floor(patch.saved_leads_limit)));
    fields.saved_leads_limit = next;
    changes.push(`saved_leads_limit: ${rec.saved_leads_limit} -> ${next}`);
  }
  if (typeof patch.saved_leads_limit_override === 'boolean') {
    fields.saved_leads_limit_override = patch.saved_leads_limit_override;
    changes.push(`saved_leads_limit_override: ${Boolean(rec.saved_leads_limit_override)} -> ${patch.saved_leads_limit_override}`);
  }
  const flagKeys = ['feature_bid_vault', 'feature_pdf_exports', 'feature_outreach_scripts'] as const;
  for (const key of flagKeys) {
    const value = patch[key];
    if (typeof value === 'boolean') {
      fields[key] = value;
      changes.push(`${key}: ${featureEnabled(rec[key])} -> ${value}`);
    }
  }
  if (typeof patch.pricing_notes_override === 'string') {
    const note = patch.pricing_notes_override.trim().slice(0, 1000);
    fields.pricing_notes_override = note;
    changes.push(`pricing_notes_override updated (${note.length} chars; note only, no Stripe price change)`);
  }
  if (typeof patch.lead_pack_credits_delta === 'number') {
    const delta = Math.floor(patch.lead_pack_credits_delta);
    const current = Number(rec.lead_pack_credits) || 0;
    const next = Math.max(0, current + delta);
    fields.lead_pack_credits = next;
    entries.push({
      at: now,
      actor_email: actorEmail,
      action: 'lead_pack_credit_adjust',
      detail: `lead_pack_credits ${current} -> ${next} (delta ${delta >= 0 ? '+' : ''}${delta})`,
    });
  }
  if (changes.length > 0) {
    entries.push({ at: now, actor_email: actorEmail, action: 'account_settings', detail: changes.join('; ') });
  }
  if (entries.length === 0) return getAccountDetailForSuperAdmin(id);

  const existingAudit = parseAuditLog(rec.admin_audit_json);
  fields.admin_audit_json = JSON.stringify([...existingAudit, ...entries].slice(-100));
  const updated = await updateUser(id, fields);
  if (!updated) return null;
  return getAccountDetailForSuperAdmin(id);
}

// ============================================================================
// SAVED LEADS (hard caps, cap-driven pruning, paginated/searchable)
// ============================================================================

export class SavedLeadCapError extends Error {
  readonly count: number;
  readonly limit: number;
  constructor(count: number, limit: number) {
    super(
      `Saved Vault is full (${count.toLocaleString()} / ${limit.toLocaleString()}). ` +
        `Delete older saved RFPs/leads to free a slot.`
    );
    this.name = 'SavedLeadCapError';
    this.count = count;
    this.limit = limit;
  }
}

function savedLeadsTeableConfig(): TeableConfig | null {
  const cfg = getTeableConfig();
  return cfg?.savedLeadsTableId ? cfg : null;
}

function mapSavedLeadRecord(record: {
  id: string;
  fields: Record<string, unknown>;
  createdTime?: string;
}): SavedLead {
  const f = record.fields || {};
  return {
    id: record.id,
    user_id: String(f.user_id || ''),
    lead_id: String(f.lead_id || ''),
    dedupe_hash: String(f.dedupe_hash || ''),
    saved_at: typeof f.saved_at === 'string' ? f.saved_at : record.createdTime || new Date().toISOString(),
  };
}

function savedLeadToFields(item: SavedLead): Record<string, unknown> {
  return {
    user_id: item.user_id,
    lead_id: item.lead_id,
    dedupe_hash: item.dedupe_hash,
    saved_at: item.saved_at,
    stage: 'Saved',
    is_archived: false,
  };
}

export interface SavedLeadListResult {
  items: SavedLead[];
  total: number;
  count: number;
  limit: number;
  page: number;
}

export async function listAllSavedLeadsForUser(userId: string): Promise<SavedLead[]> {
  const cfg = savedLeadsTeableConfig();
  if (cfg) {
    const records = await listAllTeableRecords(cfg, cfg.savedLeadsTableId!, {
      take: 200,
      filter: { field: 'user_id', operator: 'is', value: userId },
    });
    return records
      .filter(
        (record) =>
          String(record.fields?.user_id || '') === userId && !Boolean(record.fields?.is_archived)
      )
      .map(mapSavedLeadRecord)
      .sort((a, b) => b.saved_at.localeCompare(a.saved_at));
  }
  const db = readLocalDb();
  return db.savedLeads
    .filter((s) => s.user_id === userId)
    .sort((a, b) => b.saved_at.localeCompare(a.saved_at));
}

export async function listSavedLeadsForUser(
  userId: string,
  opts: { page?: number; limit?: number; q?: string } = {}
): Promise<SavedLeadListResult> {
  const page = Math.max(1, Math.floor(opts.page || 1));
  const limit = Math.max(1, Math.min(100, Math.floor(opts.limit || 20)));
  const skip = (page - 1) * limit;
  const rows = await listAllSavedLeadsForUser(userId);
  return {
    items: rows.slice(skip, skip + limit),
    total: rows.length,
    count: rows.length,
    limit,
    page,
  };
}

export async function countSavedLeadsForUser(userId: string): Promise<number> {
  return (await listAllSavedLeadsForUser(userId)).length;
}

export async function getSavedLeadByUserAndLead(
  userId: string,
  leadId: string
): Promise<SavedLead | null> {
  const cfg = savedLeadsTeableConfig();
  if (cfg) {
    const filter = encodeURIComponent(
      JSON.stringify({
        and: [
          { field: 'user_id', operator: 'is', value: userId },
          { field: 'lead_id', operator: 'is', value: leadId },
        ],
      })
    );
    const res = await teableFetch<{
      records: Array<{ id: string; fields: Record<string, unknown>; createdTime?: string }>;
    }>(cfg, `/table/${cfg.savedLeadsTableId}/record?take=1&filter=${filter}`);
    const rec = (res.records || [])[0];
    return rec ? mapSavedLeadRecord(rec) : null;
  }
  const db = readLocalDb();
  return (
    db.savedLeads.find((s) => s.user_id === userId && s.lead_id === leadId) || null
  );
}

export async function createSavedLead(
  userId: string,
  leadId: string,
  dedupeHash: string,
  limit: number
): Promise<SavedLead> {
  const existing = await getSavedLeadByUserAndLead(userId, leadId);
  if (existing) return existing;

  const count = await countSavedLeadsForUser(userId);
  if (count >= limit) {
    throw new SavedLeadCapError(count, limit);
  }

  const item: SavedLead = {
    id: `saved_${crypto.randomBytes(6).toString('hex')}`,
    user_id: userId,
    lead_id: leadId,
    dedupe_hash: dedupeHash,
    saved_at: new Date().toISOString(),
  };

  const cfg = savedLeadsTeableConfig();
  if (cfg) {
    const res = await teableFetch<{ records: Array<{ id: string; createdTime?: string }> }>(
      cfg,
      `/table/${cfg.savedLeadsTableId}/record`,
      {
        method: 'POST',
        body: JSON.stringify({ records: [{ fields: savedLeadToFields(item) }] }),
      }
    );
    item.id = res.records[0]?.id || item.id;
    item.saved_at = res.records[0]?.createdTime || item.saved_at;
  } else {
    const db = readLocalDb();
    db.savedLeads.push(item);
    writeLocalDb(db);
  }

  await updateUser(userId, {
    saved_leads_count: count + 1,
    saved_leads_limit: limit,
  });
  return item;
}

export async function deleteSavedLead(id: string, userId: string): Promise<boolean> {
  const cfg = savedLeadsTeableConfig();
  if (cfg) {
    let byId: { fields?: Record<string, unknown> } | null = null;
    try {
      byId = await teableFetch<{ fields?: Record<string, unknown> }>(
        cfg,
        `/table/${cfg.savedLeadsTableId}/record/${encodeURIComponent(id)}`
      );
    } catch {
      byId = null;
    }
    if (!byId?.fields || String(byId.fields.user_id || '') !== userId) return false;
    await teableFetch(cfg, `/table/${cfg.savedLeadsTableId}/record/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  } else {
    const db = readLocalDb();
    const idx = db.savedLeads.findIndex((s) => s.id === id && s.user_id === userId);
    if (idx === -1) return false;
    db.savedLeads.splice(idx, 1);
    writeLocalDb(db);
  }

  const remaining = await countSavedLeadsForUser(userId);
  await updateUser(userId, { saved_leads_count: remaining });
  return true;
}

// ============================================================================
// PROPOSALS CRUD
// ============================================================================

export async function listProposalsForUser(userId: string): Promise<ProposalRecord[]> {
  const cfg = getTeableConfig();
  if (cfg) {
    const res = await teableFetch<{
      records: Array<{ id: string; fields: Record<string, unknown>; createdTime?: string }>;
    }>(cfg, `/table/${cfg.proposalsTableId}/record?take=200`);
    const leads = await getAllLeadsRaw();
    const leadMap = new Map(leads.map((l) => [l.id, l]));
    return (res.records || [])
      .filter((r) => String(r.fields?.user_id || '') === userId)
      .map((r) => {
        const leadId = String(r.fields?.lead_id || '');
        const lead = leadMap.get(leadId);
        const outputType: ProposalOutputType =
          r.fields?.output_type === 'Outreach Script' || r.fields?.output_type === 'Email Pitch'
            ? (r.fields.output_type as ProposalOutputType)
            : 'PDF Proposal';
        return {
          id: r.id,
          user_id: userId,
          lead_id: leadId,
          lead_title: lead?.title || 'Opportunity Deliverable',
          lead_company: lead?.company || 'Client Organization',
          lead_source_type: lead?.source_type || 'Formal RFP',
          output_type: outputType,
          idempotency_key: typeof r.fields?.idempotency_key === 'string' ? r.fields.idempotency_key : undefined,
          content: safeJsonParse(r.fields?.content_json, { mode: outputType }),
          created_at: r.createdTime || new Date().toISOString(),
          updated_at: r.createdTime || new Date().toISOString(),
        };
      });
  }

  const db = readLocalDb();
  return db.proposals
    .filter((p) => p.user_id === userId)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export async function getProposalById(id: string): Promise<ProposalRecord | null> {
  const cfg = getTeableConfig();
  if (cfg) {
    const res = await teableFetch<{
      records: Array<{ id: string; fields: Record<string, unknown>; createdTime?: string }>;
    }>(cfg, `/table/${cfg.proposalsTableId}/record?take=200`);
    const r = (res.records || []).find((rec) => rec.id === id);
    if (!r) return null;
    const leadId = String(r.fields?.lead_id || '');
    const lead = await getLeadByIdRaw(leadId);
    const outputType: ProposalOutputType =
      r.fields?.output_type === 'Outreach Script' || r.fields?.output_type === 'Email Pitch'
        ? (r.fields.output_type as ProposalOutputType)
        : 'PDF Proposal';
    return {
      id: r.id,
      user_id: String(r.fields?.user_id || ''),
      lead_id: leadId,
      lead_title: lead?.title || 'Opportunity Deliverable',
      lead_company: lead?.company || 'Client Organization',
      lead_source_type: lead?.source_type || 'Formal RFP',
      output_type: outputType,
      idempotency_key: typeof r.fields?.idempotency_key === 'string' ? r.fields.idempotency_key : undefined,
      content: safeJsonParse(r.fields?.content_json, { mode: outputType }),
      created_at: r.createdTime || new Date().toISOString(),
      updated_at: r.createdTime || new Date().toISOString(),
    };
  }

  const db = readLocalDb();
  return db.proposals.find((p) => p.id === id) || null;
}

export async function createProposal(
  input: Omit<ProposalRecord, 'id' | 'created_at' | 'updated_at'>
): Promise<ProposalRecord> {
  const cfg = getTeableConfig();
  if (cfg) {
    const res = await teableFetch<{
      records: Array<{ id: string; fields: Record<string, unknown>; createdTime?: string }>;
    }>(cfg, `/table/${cfg.proposalsTableId}/record`, {
      method: 'POST',
      body: JSON.stringify({
        records: [
          {
            fields: {
              user_id: input.user_id,
              lead_id: input.lead_id,
              output_type: input.output_type,
              content_json: JSON.stringify(input.content),
              idempotency_key: input.idempotency_key || '',
            },
          },
        ],
      }),
    });
    const now = res.records[0].createdTime || new Date().toISOString();
    return {
      ...input,
      id: res.records[0].id,
      created_at: now,
      updated_at: now,
    };
  }

  const db = readLocalDb();
  const now = new Date().toISOString();
  const created: ProposalRecord = {
    ...input,
    id: `prop_${crypto.randomBytes(6).toString('hex')}`,
    created_at: now,
    updated_at: now,
  };
  db.proposals.unshift(created);
  writeLocalDb(db);
  return created;
}

export async function updateProposalContent(
  id: string,
  content: ProposalRecord['content']
): Promise<ProposalRecord | null> {
  const cfg = getTeableConfig();
  if (cfg) {
    const existing = await getProposalById(id);
    if (!existing) return null;
    await teableFetch(cfg, `/table/${cfg.proposalsTableId}/record/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        record: {
          fields: {
            content_json: JSON.stringify(content),
          },
        },
      }),
    });
    return { ...existing, content, updated_at: new Date().toISOString() };
  }

  const db = readLocalDb();
  const idx = db.proposals.findIndex((p) => p.id === id);
  if (idx === -1) return null;
  db.proposals[idx] = {
    ...db.proposals[idx],
    content,
    updated_at: new Date().toISOString(),
  };
  writeLocalDb(db);
  return db.proposals[idx];
}

// ============================================================================
// DAILY REPORTS CRUD
// ============================================================================

export async function listDailyReports(): Promise<DailyReport[]> {
  const cfg = getTeableConfig();
  if (cfg) {
    const res = await teableFetch<{
      records: Array<{ id: string; fields: Record<string, unknown>; createdTime?: string }>;
    }>(cfg, `/table/${cfg.reportsTableId}/record?take=50`);
    return (res.records || [])
      .map((r) => ({
        id: r.id,
        report_date: String(r.fields?.report_date || '').slice(0, 10),
        total_leads_found: Number(r.fields?.total_leads_found) || 0,
        high_score_count: Number(r.fields?.high_score_count) || 0,
        summary_markdown: String(r.fields?.summary_markdown || ''),
        created_at: r.createdTime || new Date().toISOString(),
      }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  const db = readLocalDb();
  return [...db.reports].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function createDailyReport(
  input: Omit<DailyReport, 'id' | 'created_at'>
): Promise<DailyReport> {
  const cfg = getTeableConfig();
  if (cfg) {
    const res = await teableFetch<{
      records: Array<{ id: string; fields: Record<string, unknown>; createdTime?: string }>;
    }>(cfg, `/table/${cfg.reportsTableId}/record`, {
      method: 'POST',
      body: JSON.stringify({
        records: [
          {
            fields: {
              report_date: input.report_date,
              total_leads_found: input.total_leads_found,
              high_score_count: input.high_score_count,
              summary_markdown: input.summary_markdown,
            },
          },
        ],
      }),
    });
    return {
      ...input,
      id: res.records[0].id,
      created_at: res.records[0].createdTime || new Date().toISOString(),
    };
  }

  const db = readLocalDb();
  const created: DailyReport = {
    ...input,
    id: `rep_${crypto.randomBytes(6).toString('hex')}`,
    created_at: new Date().toISOString(),
  };
  db.reports.unshift(created);
  writeLocalDb(db);
  return created;
}

// ============================================================================
// ADMIN CREDENTIAL STORAGE (for first-run claim when ADMIN_PASSCODE env unset)
// ============================================================================

export function getStoredAdminHash(): string | null {
  const db = readLocalDb();
  return db.adminCredentialHash || null;
}

export function setStoredAdminHashIfUnset(hash: string): boolean {
  const db = readLocalDb();
  if (db.adminCredentialHash) return false;
  db.adminCredentialHash = hash;
  writeLocalDb(db);
  return true;
}

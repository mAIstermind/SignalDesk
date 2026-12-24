export type SourceType =
  | 'Formal RFP'
  | 'Upwork'
  | 'Reddit'
  | 'X / Twitter'
  | 'LinkedIn Hiring'
  | 'Local Audit'
  | 'Manual';

export type ServiceTag = string;

export type Difficulty = 'Low' | 'Moderate' | 'High';
export type LeadStatus = 'Draft' | 'Published' | 'Archived';
export type UserTier = 'Free' | 'Solo' | 'Agency';
export type ProposalOutputType = 'PDF Proposal' | 'Outreach Script' | 'Email Pitch';

/** Hard saved-lead caps. Cap-driven pruning replaces any expiry sweeper. */
export const SAVED_LEADS_LIMITS: Record<UserTier, number> = {
  Free: 1,
  Solo: 200,
  Agency: 20000,
};

export function savedLeadsLimitForTier(tier: UserTier): number {
  return SAVED_LEADS_LIMITS[tier] ?? SAVED_LEADS_LIMITS.Free;
}

export const ALL_SOURCE_TYPES: SourceType[] = [
  'Formal RFP',
  'Upwork',
  'Reddit',
  'X / Twitter',
  'LinkedIn Hiring',
  'Local Audit',
  'Manual',
];

export const SUGGESTED_VOCATIONS: string[] = [
  'Trades & Renovation',
  'Home Services',
  'Health & Wellness',
  'Hospitality & Events',
  'Marketing & SEO',
  'Web & Software',
  'AI & Automation',
  'Copywriting & Content',
  'Design & Craft',
  'Consulting & Advisory',
];

export const ALL_SERVICE_TAGS: ServiceTag[] = SUGGESTED_VOCATIONS;

export interface Lead {
  id: string;
  title: string;
  company: string;
  location: string;
  source_type: SourceType;
  source_url: string;
  budget_range: string;
  deadline: string; // YYYY-MM-DD or empty string if flexible
  difficulty: Difficulty;
  service_tags: ServiceTag[];
  niche_tags: string[]; // Universal niche tags (e.g., "Yoga Studio", "Bathroom Fitting", "SEO")
  requirements: string[];
  gap_signals: string[]; // Observable digital, booking, or operational gaps
  raw_text: string;
  opportunity_score: number;
  ai_analysis: string;
  recommended_output_type: ProposalOutputType;
  status: LeadStatus;
  is_free_sample: boolean;
  internal_only: boolean;
  assigned_buyer_email?: string;
  assigned_user_id?: string;
  pack_delivered_at?: string;
  fingerprint?: string;
  dedupe_hash?: string;
  pitch_count: number;
  created_at: string;
  // Set by server when redacted for Free/unauthenticated viewers
  is_locked?: boolean;
  requirements_count?: number;
}

export interface LeadAnalysisResult {
  title: string;
  company: string;
  location: string;
  budget_range: string;
  deadline: string;
  difficulty: Difficulty;
  service_tags: ServiceTag[];
  niche_tags: string[];
  requirements: string[];
  gap_signals: string[];
  opportunity_score: number;
  ai_analysis: string;
  recommended_output_type: ProposalOutputType;
}

/** Optional, non-sensitive bid assets. Never store government IDs, tax/financial docs, or PII. */
export interface BidVault {
  bio: string;
  cover_letters: string[];
  avatar_webp_url: string;
  certificates: string[];
  auto_populate_proposals: boolean;
}

export function emptyBidVault(): BidVault {
  return {
    bio: '',
    cover_letters: [],
    avatar_webp_url: '',
    certificates: [],
    auto_populate_proposals: false,
  };
}

export interface SavedLead {
  id: string;
  user_id: string;
  lead_id: string;
  dedupe_hash: string;
  saved_at: string;
  lead?: Lead;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  agency_name: string;
  agency_logo_url: string;
  services: ServiceTag[];
  target_niches: string; // e.g., "yoga in Playa del Carmen, bathroom fitting in Edinburgh, SEO"
  target_locations: string; // e.g., "US, UK, Playa del Carmen, Remote"
  min_budget: number;
  portfolio_summary: string;
  tier: UserTier;
  proposals_remaining: number;
  lead_pack_credits: number;
  lead_pack_lots_purchased: number;
  has_custom_key: boolean; // Server-only boolean; raw BYOK key is never returned to client
  push_enabled: boolean;
  stripe_customer_id: string;
  saved_leads_count: number;
  saved_leads_limit: number;
  /** When true, Stripe webhooks must not reset saved_leads_limit to the tier default. */
  saved_leads_limit_override: boolean;
  feature_bid_vault: boolean;
  feature_pdf_exports: boolean;
  feature_outreach_scripts: boolean;
  bid_vault: BidVault;
  is_admin?: boolean;
  is_super_admin?: boolean;
  created_at: string;
}

/** Server-readable SuperAdmin account projection. Never includes BYOK keys or raw push subscriptions. */
export interface SuperAdminAccount {
  id: string;
  email: string;
  name: string;
  agency_name: string;
  tier: UserTier;
  plan_tier: string;
  proposals_remaining: number;
  lead_pack_credits: number;
  lead_pack_lots_purchased: number;
  saved_leads_count: number;
  saved_leads_limit: number;
  saved_leads_limit_override: boolean;
  feature_bid_vault: boolean;
  feature_pdf_exports: boolean;
  feature_outreach_scripts: boolean;
  /** Internal note only. Not a Stripe price change. */
  pricing_notes_override: string;
  is_super_admin: boolean;
  created_at: string;
}

export interface SuperAdminAccountDetail extends SuperAdminAccount {
  audit_log: AdminAuditEntry[];
}

export interface AdminAuditEntry {
  at: string;
  actor_email: string;
  action: string;
  detail: string;
}

export interface TimelineMilestone {
  phase: string;
  duration: string;
  deliverables: string;
}

export interface PricingLineItem {
  item: string;
  cost: string;
}

export interface RequirementCoverageRow {
  requirement: string;
  how_we_solve_it: string;
  included: boolean;
}

export interface PdfProposalContent {
  executive_summary: string;
  project_understanding: string;
  proposed_solution: string;
  timeline_milestones: TimelineMilestone[];
  pricing_investment: {
    summary: string;
    line_items: PricingLineItem[];
  };
  requirement_coverage_matrix: RequirementCoverageRow[];
  next_steps: string;
}

export interface EmailPitchContent {
  subject_line: string;
  email_body: string;
  follow_up_email: string;
}

export interface OutreachScriptsContent {
  public_reply: string;
  direct_message: string;
  follow_up_script: string;
}

export interface DualModeProposalContent {
  mode: ProposalOutputType;
  pdf_proposal?: PdfProposalContent;
  email_pitch?: EmailPitchContent;
  outreach_scripts?: OutreachScriptsContent;
}

export interface ProposalRecord {
  id: string;
  user_id: string;
  lead_id: string;
  lead_title: string;
  lead_company: string;
  lead_source_type: SourceType;
  output_type: ProposalOutputType;
  content: DualModeProposalContent;
  idempotency_key?: string;
  created_at: string;
  updated_at: string;
}

export interface DailyReport {
  id: string;
  report_date: string;
  total_leads_found: number;
  high_score_count: number;
  summary_markdown: string;
  emailed_to?: string;
  created_at: string;
}

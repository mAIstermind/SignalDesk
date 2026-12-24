import type {
  BidVault,
  DailyReport,
  DualModeProposalContent,
  Lead,
  LeadAnalysisResult,
  ProposalOutputType,
  ProposalRecord,
  SavedLead,
  ServiceTag,
  SourceType,
  SuperAdminAccount,
  SuperAdminAccountDetail,
  UserProfile,
  UserTier,
} from './types';

// Keep auth token strictly in memory (never localStorage or sessionStorage)
let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (memoryAuthToken) {
    headers.Authorization = `Bearer ${memoryAuthToken}`;
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`
    );
  }
  return data as T;
}

export function fetchMe(): Promise<{
  user: UserProfile | null;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  storage: 'teable' | 'local_store';
}> {
  return apiRequest('/api/auth/me');
}

export function requestOtp(email: string): Promise<{
  ok: boolean;
  sentViaResend: boolean;
  previewCode?: string;
}> {
  return apiRequest('/api/auth/request-otp', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export function verifyOtp(
  email: string,
  code: string
): Promise<{ user: UserProfile; token: string; isAdmin: boolean; isSuperAdmin: boolean }> {
  return apiRequest('/api/auth/verify-otp', {
    method: 'POST',
    body: JSON.stringify({ email, code }),
  });
}

export function fetchAdminStatus(): Promise<{
  hasEnvPasscode: boolean;
  isClaimed: boolean;
  needsBootstrap: boolean;
}> {
  return apiRequest('/api/admin/status');
}

export function bootstrapAdmin(
  email: string,
  passcode: string
): Promise<{ user: UserProfile; token: string; isAdmin: boolean }> {
  return apiRequest('/api/admin/bootstrap', {
    method: 'POST',
    body: JSON.stringify({ email, passcode }),
  });
}

export function loginAdmin(
  email: string,
  passcode: string
): Promise<{ user: UserProfile; token: string; isAdmin: boolean }> {
  return apiRequest('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ email, passcode }),
  });
}

export function fetchLeads(scope: 'public' | 'admin' = 'public'): Promise<{ leads: Lead[] }> {
  const query = scope === 'admin' ? '?scope=admin' : '';
  return apiRequest(`/api/leads${query}`);
}

export function fetchLeadById(id: string): Promise<{ lead: Lead }> {
  return apiRequest(`/api/leads/${encodeURIComponent(id)}`);
}

export function analyzeLeadText(payload: {
  raw_text: string;
  source_url: string;
  source_type: SourceType;
}): Promise<{ analysis: LeadAnalysisResult }> {
  return apiRequest('/api/leads/analyze', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createLeadRecord(
  payload: Omit<Lead, 'id' | 'created_at' | 'is_locked' | 'requirements_count' | 'pitch_count'>
): Promise<{ lead: Lead }> {
  return apiRequest('/api/leads', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function patchLeadRecord(
  id: string,
  patch: Partial<Pick<Lead, 'internal_only' | 'is_free_sample' | 'status'>>
): Promise<{ lead: Lead }> {
  return apiRequest(`/api/leads/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function deleteLeadRecord(id: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/leads/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function fetchProposals(): Promise<{ proposals: ProposalRecord[] }> {
  return apiRequest('/api/proposals');
}

export function fetchProposalById(id: string): Promise<{ proposal: ProposalRecord }> {
  return apiRequest(`/api/proposals/${encodeURIComponent(id)}`);
}

export function generateProposal(
  leadId: string,
  mode: ProposalOutputType,
  idempotencyKey?: string
): Promise<{
  proposal: ProposalRecord;
  proposals_remaining: number;
  quota_charged?: boolean;
  used_byok?: boolean;
}> {
  return apiRequest('/api/proposals/generate', {
    method: 'POST',
    body: JSON.stringify({
      lead_id: leadId,
      mode,
      idempotency_key: idempotencyKey,
    }),
  });
}

export function saveProposalEdits(
  id: string,
  content: DualModeProposalContent
): Promise<{ proposal: ProposalRecord }> {
  return apiRequest(`/api/proposals/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ content }),
  });
}

export function updateProfile(payload: {
  name?: string;
  agency_name?: string;
  agency_logo_url?: string;
  services?: ServiceTag[];
  min_budget?: number;
  portfolio_summary?: string;
  target_niches?: string;
  target_locations?: string;
  push_enabled?: boolean;
  bid_vault?: BidVault;
}): Promise<{ user: UserProfile }> {
  return apiRequest('/api/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export interface SavedLeadsResponse {
  items: Array<SavedLead & { lead?: Lead }>;
  total: number;
  count: number;
  page: number;
  limit: number;
  saved_leads_limit: number;
}

export function fetchSavedLeads(opts: {
  page?: number;
  limit?: number;
  q?: string;
} = {}): Promise<SavedLeadsResponse> {
  const params = new URLSearchParams();
  if (opts.page) params.set('page', String(opts.page));
  if (opts.limit) params.set('limit', String(opts.limit));
  if (opts.q) params.set('q', opts.q);
  const suffix = params.toString();
  return apiRequest(`/api/saved-leads${suffix ? `?${suffix}` : ''}`);
}

export function saveLead(leadId: string): Promise<{
  saved: boolean;
  item: SavedLead;
  count: number;
  limit: number;
}> {
  return apiRequest('/api/saved-leads', {
    method: 'POST',
    body: JSON.stringify({ lead_id: leadId }),
  });
}

export function removeSavedLead(id: string): Promise<{ ok: boolean; count: number }> {
  return apiRequest(`/api/saved-leads/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function purgeBidVault(): Promise<{ ok: boolean; user: UserProfile }> {
  return apiRequest('/api/vault/purge', { method: 'DELETE' });
}

export function checkoutPlan(tier: UserTier): Promise<{
  checkoutUrl?: string;
  user?: UserProfile;
  previewMode?: boolean;
}> {
  return apiRequest('/api/billing/checkout', {
    method: 'POST',
    body: JSON.stringify({ tier }),
  });
}

export function purchaseLeadPack(): Promise<{
  checkoutUrl?: string;
  user?: UserProfile;
  previewMode?: boolean;
  creditsAdded?: number;
  priceUsd?: number;
  guarantee?: string;
}> {
  return apiRequest('/api/billing/lead-pack', {
    method: 'POST',
  });
}

export function fetchVapidPublicKey(): Promise<{
  publicKey: string;
  configured: boolean;
}> {
  return apiRequest('/api/push/vapid-public-key');
}

export function savePushSubscription(payload: {
  push_enabled: boolean;
  subscription?: Record<string, unknown> | null;
}): Promise<{ user: UserProfile; push_enabled: boolean }> {
  return apiRequest('/api/push/subscribe', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchDailyReports(): Promise<{ reports: DailyReport[] }> {
  return apiRequest('/api/admin/reports');
}

export function generateDailyReportNow(): Promise<{
  report: DailyReport;
  emailed: boolean;
}> {
  return apiRequest('/api/admin/reports/generate', {
    method: 'POST',
  });
}

export function openBillingPortal(): Promise<{ portalUrl: string | null }> {
  return apiRequest('/api/billing/portal', { method: 'POST' });
}

export interface SuperAdminAccountsResponse {
  items: SuperAdminAccount[];
  total: number;
  page: number;
  limit: number;
}

export function fetchSuperAdminAccounts(opts: {
  q?: string;
  page?: number;
  limit?: number;
} = {}): Promise<SuperAdminAccountsResponse> {
  const params = new URLSearchParams();
  if (opts.q) params.set('q', opts.q);
  if (opts.page) params.set('page', String(opts.page));
  if (opts.limit) params.set('limit', String(opts.limit));
  const suffix = params.toString();
  return apiRequest(`/api/superadmin/accounts${suffix ? `?${suffix}` : ''}`);
}

export function fetchSuperAdminAccount(
  id: string
): Promise<{ account: SuperAdminAccountDetail }> {
  return apiRequest(`/api/superadmin/accounts/${encodeURIComponent(id)}`);
}

export interface SuperAdminAccountPatch {
  saved_leads_limit?: number;
  saved_leads_limit_override?: boolean;
  feature_bid_vault?: boolean;
  feature_pdf_exports?: boolean;
  feature_outreach_scripts?: boolean;
  lead_pack_credits_delta?: number;
  pricing_notes_override?: string;
}

export function patchSuperAdminAccount(
  id: string,
  patch: SuperAdminAccountPatch
): Promise<{ account: SuperAdminAccountDetail }> {
  return apiRequest(`/api/superadmin/accounts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function isSafeExternalUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

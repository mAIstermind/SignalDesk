import 'dotenv/config';
import crypto from 'node:crypto';
import { ApiRouter, type ApiRequest, type ApiResponse } from './server/http';
import {
  claimAdminPasscode,
  extractBearerToken,
  getAdminSetupStatus,
  isSafeHttpUrl,
  isSafeLogoUrl,
  issueOtpCode,
  resolveAuthContext,
  signSessionToken,
  timingSafeEquals,
  verifyAdminPasscode,
  verifyOtpCode,
} from './server/auth';
import { analyzeRawLead, generateDualModeProposal } from './server/gemini';
import { isSuperAdminUser } from './server/roles';
import {
  computeLeadFingerprint,
  getAccountDetailForSuperAdmin,
  listAccountsForSuperAdmin,
  countSavedLeadsForUser,
  createDailyReport,
  createLead,
  createProposal,
  createSavedLead,
  deleteLead,
  deleteSavedLead,
  findLeadByDedupeHash,
  findLeadByFingerprint,
  findUserByStripeCustomerId,
  getAllLeadsRaw,
  getLeadByIdRaw,
  getLeadsByIdsRaw,
  getBillingUserState,
  getProposalById,
  getSavedLeadByUserAndLead,
  getUserByokKeyServerOnly,
  incrementLeadPitchCount,
  isTeableConnected,
  listDailyReports,
  listLeadsForViewer,
  listAllSavedLeadsForUser,
  listProposalsForUser,
  listPushSubscribedUsers,
  listSavedLeadsForUser,
  sanitizeLeadForViewer,
  SavedLeadCapError,
  updateLead,
  updateAccountForSuperAdmin,
  updateProposalContent,
  updateUser,
  type SuperAdminAccountPatch,
  upsertUserByEmail,
} from './server/teable';
import {
  ALL_SOURCE_TYPES,
  emptyBidVault,
  savedLeadsLimitForTier,
  type BidVault,
  type Lead,
  type ProposalOutputType,
  type SourceType,
  type UserTier,
} from './src/lib/types';

/** Serverless-ready router. No Express process and no `listen()` on Vercel. */
export const app = new ApiRouter();

// Stripe webhook needs the exact request bytes. `postRaw` bypasses JSON parsing;
// no Stripe SDK dependency is required.
app.postRaw('/api/stripe/webhook', async (req, res) => {
  try {
    const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
    const sigHeader = req.headers['stripe-signature'];
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    if (!secret || typeof sigHeader !== 'string' || !raw.length || raw.length > 1024 * 1024) {
      res.status(400).json({ error: 'Invalid webhook request.' });
      return;
    }
    if (!verifyStripeSignature(raw, sigHeader, secret)) {
      res.status(400).json({ error: 'Invalid Stripe signature.' });
      return;
    }
    const event = JSON.parse(raw.toString('utf-8')) as StripeWebhookEvent;
    await handleStripeWebhookEvent(event);
    res.json({ received: true });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

function verifyCronSecret(req: ApiRequest): boolean {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) return false;
  const headerSecret =
    (typeof req.headers['x-cron-secret'] === 'string' && req.headers['x-cron-secret'].trim()) ||
    extractBearerToken(req) ||
    '';
  if (!headerSecret) return false;
  return timingSafeEquals(headerSecret, expected);
}

function getErrorStatusAndMessage(err: unknown): { status: number; message: string } {
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: number }).status) || 500
      : 500;
  const rawMessage = err instanceof Error ? err.message : 'Unexpected server error.';

  if (
    status === 403 ||
    rawMessage.includes('PERMISSION_DENIED') ||
    rawMessage.includes('API_KEY_INVALID')
  ) {
    return {
      status: 403,
      message: 'Gemini API key is missing or invalid. Check your key in Settings > Secrets.',
    };
  }
  if (status === 429 || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'Gemini API rate limit reached. Try again shortly or attach a billing-enabled API key in Settings > Secrets.',
    };
  }
  return { status: status >= 400 && status < 600 ? status : 500, message: rawMessage };
}

function getNewYorkDateParts(date = new Date()): { dateString: string; yearMonth: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value || '1970';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  return {
    dateString: `${year}-${month}-${day}`,
    yearMonth: `${year}-${month}`,
  };
}

function parsePositiveInt(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(parsed)));
}

function parseProcessedStripeEventIds(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((v) => String(v || '').trim()).filter(Boolean);
    }
  } catch {
    // Legacy single-id string; keep supporting it.
  }
  return raw.trim() ? [raw.trim()] : [];
}

function encodeProcessedStripeEventIds(ids: string[]): string {
  return JSON.stringify([...new Set(ids.map((id) => id.trim()).filter(Boolean))].slice(-25));
}

function isSafeBidVaultAvatarUrl(url: string): boolean {
  if (!url) return true;
  if (/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(url)) {
    return url.length <= 400_000;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

// ============================================================================
// STRIPE WEBHOOK (tier sync, idempotent Solo quota reset, saved_leads_limit)
// ============================================================================

interface StripeWebhookEvent {
  id: string;
  type: string;
  data?: { object?: Record<string, unknown> };
}

function verifyStripeSignature(raw: Buffer, header: string, secret: string): boolean {
  const parts = header.split(',').map((p) => p.trim());
  const timestamp = parts.find((p) => p.startsWith('t='))?.slice(2) || '';
  const signature = parts.find((p) => p.startsWith('v1='))?.slice(3) || '';
  if (!/^\d+$/.test(timestamp) || !signature) return false;
  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (!Number.isFinite(ageSeconds) || ageSeconds > 300) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.`)
    .update(raw)
    .digest('hex');
  return timingSafeEquals(signature, expected);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function quotaForTier(tier: UserTier): number {
  return tier === 'Agency' ? 999 : tier === 'Solo' ? 20 : 1;
}

/** Stripe renewals keep the SuperAdmin's custom cap when the override flag is set. */
function billingSavedLeadsLimit(
  tier: UserTier,
  currentLimit: number,
  overrideFlag: boolean
): number {
  if (overrideFlag && Number.isFinite(currentLimit) && currentLimit >= 1) {
    return Math.floor(currentLimit);
  }
  return savedLeadsLimitForTier(tier);
}

async function resolveStripeUser(
  obj: Record<string, unknown>
): Promise<Awaited<ReturnType<typeof getBillingUserState>>> {
  const metadata = asRecord(obj.metadata);
  const subDetails = asRecord(obj.subscription_details);
  const subMetadata = asRecord(subDetails.metadata);
  const linesObj = asRecord(obj.lines);
  const lineItems = Array.isArray(linesObj.data) ? linesObj.data : [];
  const firstLine = asRecord(lineItems[0]);
  const lineMetadata = asRecord(firstLine.metadata);
  const candidateId =
    (typeof metadata.user_id === 'string' && metadata.user_id) ||
    (typeof subMetadata.user_id === 'string' && subMetadata.user_id) ||
    (typeof lineMetadata.user_id === 'string' && lineMetadata.user_id) ||
    '';

  if (candidateId) {
    const byId = await getBillingUserState(candidateId);
    if (byId) return byId;
  }
  const customerId =
    (typeof obj.customer === 'string' && obj.customer) ||
    (typeof obj.customer === 'object' && typeof (obj.customer as { id?: unknown }).id === 'string'
      ? ((obj.customer as { id: string }).id)
      : '');
  if (customerId) {
    const byCustomer = await findUserByStripeCustomerId(customerId);
    if (byCustomer) return getBillingUserState(byCustomer.id);
  }
  return null;
}

async function handleStripeWebhookEvent(event: StripeWebhookEvent): Promise<void> {
  const obj = asRecord(event.data?.object);
  const eventType = event.type;
  const user = await resolveStripeUser(obj);
  if (!user) return;
  const fresh = await getBillingUserState(user.id);
  if (!fresh) return;
  const processedEventIds = parseProcessedStripeEventIds(fresh.last_quota_reset_event);
  if (processedEventIds.includes(event.id)) return;
  const nextEventLog = encodeProcessedStripeEventIds([...processedEventIds, event.id]);
  const { yearMonth } = getNewYorkDateParts();

  if (eventType === 'customer.subscription.deleted') {
    await updateUser(fresh.id, {
      tier: 'Free',
      proposals_remaining: quotaForTier('Free'),
      saved_leads_limit: billingSavedLeadsLimit(
        'Free',
        fresh.saved_leads_limit,
        fresh.saved_leads_limit_override
      ),
      plan_tier: '',
      last_quota_reset_event: nextEventLog,
    });
    return;
  }

  if (eventType === 'invoice.payment_succeeded') {
    const currentTier: UserTier = fresh.tier;
    await updateUser(fresh.id, {
      proposals_remaining: quotaForTier(currentTier),
      saved_leads_limit: billingSavedLeadsLimit(
        currentTier,
        fresh.saved_leads_limit,
        fresh.saved_leads_limit_override
      ),
      solo_pdf_used_month: currentTier === 'Solo' ? 0 : fresh.solo_pdf_used_month,
      quota_period_ym: currentTier === 'Solo' ? yearMonth : fresh.quota_period_ym,
      last_quota_reset_event: nextEventLog,
    });
    return;
  }

  if (eventType === 'checkout.session.completed') {
    const metadata = asRecord(obj.metadata);
    const packType = typeof metadata.pack_type === 'string' ? metadata.pack_type : '';
    if (packType === '10_qualified_leads_300') {
      await updateUser(fresh.id, {
        lead_pack_credits: (fresh.lead_pack_credits || 0) + 10,
        lead_pack_lots_purchased: (fresh.lead_pack_lots_purchased || 0) + 1,
        tier: fresh.tier === 'Free' ? 'Solo' : fresh.tier,
        proposals_remaining: fresh.tier === 'Free' ? Math.max(20, fresh.proposals_remaining) : fresh.proposals_remaining,
        saved_leads_limit: billingSavedLeadsLimit(
          fresh.tier === 'Free' ? 'Solo' : fresh.tier,
          fresh.saved_leads_limit,
          fresh.saved_leads_limit_override
        ),
        plan_tier: fresh.tier === 'Free' ? 'Solo' : fresh.plan_tier || fresh.tier,
        solo_pdf_used_month: fresh.tier === 'Free' ? 0 : fresh.solo_pdf_used_month,
        quota_period_ym: fresh.tier === 'Free' ? yearMonth : fresh.quota_period_ym,
        last_quota_reset_event: nextEventLog,
      });
      return;
    }

    const targetTier =
      metadata.target_tier === 'Agency' || metadata.target_tier === 'Solo'
        ? (metadata.target_tier as UserTier)
        : fresh.tier;
    await updateUser(fresh.id, {
      tier: targetTier,
      proposals_remaining: quotaForTier(targetTier),
      saved_leads_limit: billingSavedLeadsLimit(
        targetTier,
        fresh.saved_leads_limit,
        fresh.saved_leads_limit_override
      ),
      plan_tier: targetTier === 'Solo' || targetTier === 'Agency' ? targetTier : '',
      solo_pdf_used_month: targetTier === 'Solo' ? 0 : fresh.solo_pdf_used_month,
      quota_period_ym: targetTier === 'Solo' ? yearMonth : fresh.quota_period_ym,
      last_quota_reset_event: nextEventLog,
      stripe_customer_id:
        (typeof obj.customer === 'string' && obj.customer) || fresh.stripe_customer_id || '',
    });
  }
}

// ============================================================================
// HEALTH & META
// ============================================================================

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    storage: isTeableConnected() ? 'teable' : 'local_store',
    resendConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
    stripeConfigured:
      Boolean(process.env.STRIPE_SECRET_KEY?.trim()) &&
      Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim()),
    vapidConfigured: Boolean(process.env.VAPID_PUBLIC_KEY?.trim()),
  });
});

// ============================================================================
// AUTHENTICATION (PASSWORDLESS OTP + ADMIN BOOTSTRAP/LOGIN)
// ============================================================================

app.get('/api/auth/me', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    res.json({
      user: auth.user,
      isAdmin: auth.isAdmin,
      isSuperAdmin: Boolean(auth.user && isSuperAdminUser(auth.user)),
      storage: isTeableConnected() ? 'teable' : 'local_store',
    });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/auth/request-otp', async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Enter a valid work email address.' });
      return;
    }
    const result = await issueOtpCode(email);
    res.json({
      ok: true,
      sentViaResend: result.sentViaResend,
      previewCode: result.previewCode,
    });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/auth/verify-otp', async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!email || !code) {
      res.status(400).json({ error: 'Email and 6-digit verification code are required.' });
      return;
    }
    const result = await verifyOtpCode(email, code);
    if (!result.ok) {
      res.status(401).json({ error: result.error || 'Verification failed.' });
      return;
    }
    res.json({
      user: result.user,
      token: result.token,
      isAdmin: Boolean(result.user?.is_admin),
      isSuperAdmin: Boolean(result.user && isSuperAdminUser(result.user)),
    });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.get('/api/admin/status', (_req, res) => {
  res.json(getAdminSetupStatus());
});

app.post('/api/admin/bootstrap', async (req, res) => {
  try {
    const email =
      typeof req.body?.email === 'string' && req.body.email.includes('@')
        ? req.body.email.trim().toLowerCase()
        : process.env.ADMIN_EMAIL?.trim().toLowerCase() || 'admin@signaldesk.local';
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';

    const claimed = claimAdminPasscode(passcode);
    if (!claimed.ok) {
      res.status(400).json({ error: claimed.error });
      return;
    }

    const user = await upsertUserByEmail(email, {
      name: 'Admin',
      agency_name: 'SignalDesk Internal Agency',
      tier: 'Agency',
      proposals_remaining: 999,
    });
    const token = signSessionToken({ userId: user.id, email: user.email, isAdmin: true });
    res.json({
      user: { ...user, is_admin: true },
      token,
      isAdmin: true,
    });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/admin/login', async (req, res) => {
  try {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const email =
      typeof req.body?.email === 'string' && req.body.email.includes('@')
        ? req.body.email.trim().toLowerCase()
        : process.env.ADMIN_EMAIL?.trim().toLowerCase() || 'admin@signaldesk.local';

    if (!passcode || !verifyAdminPasscode(passcode)) {
      res.status(401).json({ error: 'Invalid admin passcode.' });
      return;
    }

    const user = await upsertUserByEmail(email, {
      name: 'Admin',
      agency_name: 'SignalDesk Internal Agency',
      tier: 'Agency',
      proposals_remaining: 999,
    });
    const token = signSessionToken({ userId: user.id, email: user.email, isAdmin: true });
    res.json({
      user: { ...user, is_admin: true },
      token,
      isAdmin: true,
    });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

// ============================================================================
// LEADS MARKETPLACE & ADMIN CRUD
// ============================================================================

app.get('/api/leads', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    const includeInternal = req.query.scope === 'admin' && auth.isAdmin;
    const leads = await listLeadsForViewer({
      user: auth.user,
      isAdmin: includeInternal,
    });
    res.json({ leads });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.get('/api/leads/:id', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    const raw = await getLeadByIdRaw(req.params.id);
    if (!raw) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    const sanitized = sanitizeLeadForViewer(raw, {
      user: auth.user,
      isAdmin: auth.isAdmin,
    });
    if (!sanitized) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    res.json({ lead: sanitized });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/leads/analyze', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.isAdmin) {
      res.status(403).json({ error: 'Admin access is required to analyze raw leads.' });
      return;
    }
    const rawText = typeof req.body?.raw_text === 'string' ? req.body.raw_text.trim() : '';
    const sourceUrl = typeof req.body?.source_url === 'string' ? req.body.source_url.trim() : '';
    const sourceType = ALL_SOURCE_TYPES.includes(req.body?.source_type)
      ? (req.body.source_type as SourceType)
      : undefined;

    if (rawText.length < 20) {
      res.status(400).json({ error: 'Paste at least 20 characters of raw RFP, brief, or post text.' });
      return;
    }
    if (sourceUrl && !isSafeHttpUrl(sourceUrl)) {
      res.status(400).json({ error: 'Source URL must start with http:// or https://.' });
      return;
    }

    const analysis = await analyzeRawLead(rawText, sourceUrl, sourceType);
    res.json({ analysis });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/leads', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.isAdmin) {
      res.status(403).json({ error: 'Admin access is required to create leads.' });
      return;
    }

    const b = req.body || {};
    const sourceUrl = typeof b.source_url === 'string' ? b.source_url.trim() : '';
    if (sourceUrl && !isSafeHttpUrl(sourceUrl)) {
      res.status(400).json({ error: 'Source URL must be a valid http(s) URL.' });
      return;
    }

    const sanitizeTags = (raw: unknown): string[] => {
      if (!Array.isArray(raw)) return [];
      const seen = new Set<string>();
      const out: string[] = [];
      for (const item of raw) {
        const clean = String(item || '').trim().slice(0, 48);
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(clean);
        if (out.length >= 12) break;
      }
      return out;
    };

    const nicheTags = sanitizeTags(b.niche_tags);
    const serviceTags = sanitizeTags(b.service_tags);
    const mergedTags = nicheTags.length > 0 ? nicheTags : serviceTags.length > 0 ? serviceTags : ['General Opportunity'];
    const gapSignals = Array.isArray(b.gap_signals)
      ? b.gap_signals.map((g: unknown) => String(g).trim()).filter(Boolean)
      : [];

    const title = String(b.title || 'Untitled Opportunity').trim();
    const company = String(b.company || 'Not disclosed').trim();
    const location = String(b.location || 'Remote / Global').trim();
    const fingerprint = computeLeadFingerprint({ source_url: sourceUrl, title, company, location });

    const created = await createLead({
      title,
      company,
      location,
      source_type: ALL_SOURCE_TYPES.includes(b.source_type) ? b.source_type : 'Formal RFP',
      source_url: sourceUrl,
      budget_range: String(b.budget_range || 'Budget not stated').trim(),
      deadline: typeof b.deadline === 'string' ? b.deadline.trim() : '',
      difficulty:
        b.difficulty === 'Low' || b.difficulty === 'Moderate' || b.difficulty === 'High'
          ? b.difficulty
          : 'Moderate',
      service_tags: serviceTags.length > 0 ? serviceTags : mergedTags,
      niche_tags: mergedTags,
      requirements: Array.isArray(b.requirements)
        ? b.requirements.map((r: unknown) => String(r).trim()).filter(Boolean)
        : [],
      gap_signals: gapSignals,
      raw_text: String(b.raw_text || ''),
      opportunity_score: Math.max(0, Math.min(100, Math.round(Number(b.opportunity_score) || 50))),
      ai_analysis: String(b.ai_analysis || ''),
      recommended_output_type:
        b.recommended_output_type === 'Outreach Script' || b.recommended_output_type === 'Email Pitch'
          ? b.recommended_output_type
          : 'PDF Proposal',
      status:
        b.status === 'Draft' || b.status === 'Published' || b.status === 'Archived'
          ? b.status
          : 'Draft',
      is_free_sample: Boolean(b.is_free_sample),
      internal_only: Boolean(b.internal_only),
      fingerprint,
      dedupe_hash: fingerprint,
    });

    res.status(201).json({ lead: created });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.patch('/api/leads/:id', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.isAdmin) {
      res.status(403).json({ error: 'Admin access is required to update leads.' });
      return;
    }

    const patch: Partial<Omit<Lead, 'id' | 'created_at'>> = {};
    if (typeof req.body?.internal_only === 'boolean') patch.internal_only = req.body.internal_only;
    if (typeof req.body?.is_free_sample === 'boolean') patch.is_free_sample = req.body.is_free_sample;
    if (
      req.body?.status === 'Draft' ||
      req.body?.status === 'Published' ||
      req.body?.status === 'Archived'
    ) {
      patch.status = req.body.status;
    }

    const updated = await updateLead(req.params.id, patch);
    if (!updated) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    res.json({ lead: updated });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.delete('/api/leads/:id', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.isAdmin) {
      res.status(403).json({ error: 'Admin access is required to delete leads.' });
      return;
    }
    const ok = await deleteLead(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

// ============================================================================
// 3-MODE AI PROPOSALS, EMAIL PITCHES & OUTREACH SCRIPTS
// ============================================================================

const completedProposalRequests = new Map<string, { proposalId: string; createdAt: number }>();

app.get('/api/proposals', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.user) {
      res.status(401).json({ error: 'Sign in to view your saved proposals.' });
      return;
    }
    const proposals = await listProposalsForUser(auth.user.id);
    res.json({ proposals });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.get('/api/proposals/:id', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.user) {
      res.status(401).json({ error: 'Sign in to open this proposal.' });
      return;
    }
    const proposal = await getProposalById(req.params.id);
    if (!proposal || (proposal.user_id !== auth.user.id && !auth.isAdmin)) {
      res.status(404).json({ error: 'Proposal not found.' });
      return;
    }
    res.json({ proposal });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/proposals/generate', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.user) {
      res.status(401).json({ error: 'Sign in first to generate tailored proposals, email pitches, or outreach scripts.' });
      return;
    }

    const leadId = typeof req.body?.lead_id === 'string' ? req.body.lead_id : '';
    const mode: ProposalOutputType =
      req.body?.mode === 'Outreach Script'
        ? 'Outreach Script'
        : req.body?.mode === 'Email Pitch'
          ? 'Email Pitch'
          : 'PDF Proposal';
    if (mode === 'PDF Proposal' && auth.user.feature_pdf_exports === false) {
      res.status(403).json({ error: 'PDF exports are disabled for this account.' });
      return;
    }
    if (mode === 'Outreach Script' && auth.user.feature_outreach_scripts === false) {
      res.status(403).json({ error: 'Outreach scripts are disabled for this account.' });
      return;
    }

    const rawIdempotencyKey =
      typeof req.body?.idempotency_key === 'string'
        ? req.body.idempotency_key.trim().slice(0, 100)
        : '';
    const scopedIdempotencyKey = rawIdempotencyKey
      ? `${auth.user.id}:${leadId}:${mode}:${rawIdempotencyKey}`
      : '';

    // 1. Verify strict lead access via server visibility guardrail before doing any AI work
    const rawLead = await getLeadByIdRaw(leadId);
    if (!rawLead) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    const visibleLead = sanitizeLeadForViewer(rawLead, {
      user: auth.user,
      isAdmin: auth.isAdmin,
    });
    if (!visibleLead) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    if (visibleLead.is_locked) {
      res.status(403).json({
        error: 'Upgrade to Solo or Agency tier to generate deliverables for subscriber-only leads.',
      });
      return;
    }

    // 2. Durable idempotent retry check (fast in-memory cache + persisted Proposals table)
    if (scopedIdempotencyKey) {
      const prior = completedProposalRequests.get(scopedIdempotencyKey);
      if (prior) {
        const existingProposal = await getProposalById(prior.proposalId);
        if (existingProposal && (existingProposal.user_id === auth.user.id || auth.isAdmin)) {
          const billingState = await getBillingUserState(auth.user.id);
          res.status(200).json({
            proposal: existingProposal,
            proposals_remaining: billingState?.proposals_remaining ?? auth.user.proposals_remaining,
            quota_charged: false,
            deduplicated: true,
          });
          return;
        }
      }
    }

    const billingState = await getBillingUserState(auth.user.id);
    const { yearMonth: currentQuotaPeriod } = getNewYorkDateParts();
    let effectiveRemaining = auth.user.proposals_remaining;
    if (billingState?.tier === 'Solo') {
      const needsMonthlyReset = billingState.quota_period_ym !== currentQuotaPeriod;
      if (needsMonthlyReset) {
        await updateUser(auth.user.id, {
          solo_pdf_used_month: 0,
          quota_period_ym: currentQuotaPeriod,
          proposals_remaining: 20,
        });
        effectiveRemaining = 20;
      } else if (typeof billingState.solo_pdf_used_month === 'number') {
        effectiveRemaining = Math.max(0, 20 - billingState.solo_pdf_used_month);
      } else {
        effectiveRemaining = billingState.proposals_remaining;
      }
    } else if (billingState) {
      effectiveRemaining = billingState.proposals_remaining;
    }

    const isUnlimited = auth.isAdmin || auth.user.tier === 'Agency';
    const existingUserProposals =
      rawIdempotencyKey || (!isUnlimited && mode === 'PDF Proposal')
        ? await listProposalsForUser(auth.user.id)
        : [];

    if (rawIdempotencyKey) {
      const persistedMatch = existingUserProposals.find(
        (p) =>
          p.lead_id === rawLead.id &&
          p.output_type === mode &&
          p.idempotency_key === rawIdempotencyKey
      );
      if (persistedMatch) {
        if (scopedIdempotencyKey) {
          completedProposalRequests.set(scopedIdempotencyKey, {
            proposalId: persistedMatch.id,
            createdAt: Date.now(),
          });
        }
        res.status(200).json({
          proposal: persistedMatch,
          proposals_remaining: effectiveRemaining,
          quota_charged: false,
          deduplicated: true,
        });
        return;
      }
    }

    // 3. Quota rules:
    //    - Outreach Scripts and Email Pitches NEVER consume PDF quota.
    //    - Agency ($197/mo BYOK) & Admin are unlimited.
    //    - Solo ($79/mo) & Free count each unique (user_id, lead_id) successful PDF Proposal once.
    const alreadyGeneratedPdfForLead = existingUserProposals.some(
      (p) => p.lead_id === rawLead.id && p.output_type === 'PDF Proposal'
    );
    const shouldChargeQuota =
      !isUnlimited && mode === 'PDF Proposal' && !alreadyGeneratedPdfForLead;

    if (shouldChargeQuota && effectiveRemaining <= 0) {
      res.status(403).json({
        error: 'Monthly AI Proposal PDF quota reached. Upgrade to Agency ($197/mo BYOK) for unlimited white-label proposals.',
      });
      return;
    }

    // Optional server-side Agency BYOK key lookup (never exposed to browser)
    const agencyByokKey =
      auth.user.tier === 'Agency' ? await getUserByokKeyServerOnly(auth.user.id) : null;

    // 4. Generate via Gemini and persist FIRST; deduct quota only after both succeed.
    //    Optional Bid Vault injection is explicit (user toggle) and never bypasses the
    //    visibility/quota guards above.
    const vault = auth.user.bid_vault;
    const content = await generateDualModeProposal(
      rawLead,
      auth.user,
      mode,
      agencyByokKey,
      auth.user.feature_bid_vault !== false && vault?.auto_populate_proposals ? vault : null
    );

    const saved = await createProposal({
      user_id: auth.user.id,
      lead_id: rawLead.id,
      lead_title: rawLead.title,
      lead_company: rawLead.company,
      lead_source_type: rawLead.source_type,
      output_type: mode,
      idempotency_key: rawIdempotencyKey || undefined,
      content,
    });

    await incrementLeadPitchCount(rawLead.id);

    if (scopedIdempotencyKey) {
      completedProposalRequests.set(scopedIdempotencyKey, {
        proposalId: saved.id,
        createdAt: Date.now(),
      });
    }

    let remaining = effectiveRemaining;
    if (shouldChargeQuota) {
      const freshBilling = await getBillingUserState(auth.user.id);
      const freshUsed = freshBilling?.tier === 'Solo' ? freshBilling.solo_pdf_used_month || 0 : 0;
      remaining = Math.max(0, effectiveRemaining - 1);
      await updateUser(auth.user.id, {
        proposals_remaining: remaining,
        solo_pdf_used_month:
          freshBilling?.tier === 'Solo' ? freshUsed + 1 : freshBilling?.solo_pdf_used_month,
        quota_period_ym:
          freshBilling?.tier === 'Solo' ? currentQuotaPeriod : freshBilling?.quota_period_ym,
      });
    }

    res.status(201).json({
      proposal: saved,
      proposals_remaining: remaining,
      quota_charged: shouldChargeQuota,
    });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.patch('/api/proposals/:id', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.user) {
      res.status(401).json({ error: 'Sign in to edit this proposal.' });
      return;
    }
    const existing = await getProposalById(req.params.id);
    if (!existing || (existing.user_id !== auth.user.id && !auth.isAdmin)) {
      res.status(404).json({ error: 'Proposal not found.' });
      return;
    }
    if (!req.body?.content || typeof req.body.content !== 'object') {
      res.status(400).json({ error: 'Valid proposal content is required.' });
      return;
    }

    const updated = await updateProposalContent(existing.id, req.body.content);
    res.json({ proposal: updated });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

// ============================================================================
// AGENCY PROFILE, TARGETING, WEB PUSH & BILLING / LEAD PACKS
// ============================================================================

function parseBidVaultInput(input: unknown, fallback: BidVault): BidVault {
  const b = asRecord(input);
  const avatarCandidate =
    typeof b.avatar_webp_url === 'string' ? b.avatar_webp_url.trim() : fallback.avatar_webp_url;
  return {
    bio:
      typeof b.bio === 'string'
        ? b.bio.trim().slice(0, 2000)
        : fallback.bio,
    cover_letters: Array.isArray(b.cover_letters)
      ? b.cover_letters
          .map((s: unknown) => String(s || '').trim().slice(0, 4000))
          .filter(Boolean)
          .slice(0, 10)
      : fallback.cover_letters,
    avatar_webp_url: avatarCandidate.length <= 400000 ? avatarCandidate : fallback.avatar_webp_url,
    certificates: Array.isArray(b.certificates)
      ? b.certificates
          .map((s: unknown) => String(s || '').trim().slice(0, 500))
          .filter(Boolean)
          .slice(0, 20)
      : fallback.certificates,
    auto_populate_proposals:
      typeof b.auto_populate_proposals === 'boolean'
        ? b.auto_populate_proposals
        : fallback.auto_populate_proposals,
  };
}

app.patch('/api/profile', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.user) {
      res.status(401).json({ error: 'Sign in to update your agency profile.' });
      return;
    }

    const b = req.body || {};
    const agencyLogoUrl =
      typeof b.agency_logo_url === 'string' ? b.agency_logo_url.trim() : auth.user.agency_logo_url;

    if (agencyLogoUrl && !isSafeLogoUrl(agencyLogoUrl)) {
      res.status(400).json({
        error: 'Logo must be a valid https:// URL or an optimized WebP/PNG/JPEG upload.',
      });
      return;
    }

    const services: string[] = Array.isArray(b.services)
      ? Array.from(
          new Set<string>(
            b.services
              .map((s: unknown) => String(s || '').trim().slice(0, 48))
              .filter(Boolean)
          )
        ).slice(0, 12)
      : auth.user.services;

    const minBudget =
      typeof b.min_budget === 'number' && Number.isFinite(b.min_budget) && b.min_budget >= 0
        ? Math.round(b.min_budget)
        : auth.user.min_budget;

    if (b.bid_vault !== undefined && auth.user.feature_bid_vault === false) {
      res.status(403).json({ error: 'Bid Vault is disabled for this account.' });
      return;
    }

    const bidVault = parseBidVaultInput(b.bid_vault, auth.user.bid_vault || emptyBidVault());
    if (bidVault.avatar_webp_url && !isSafeBidVaultAvatarUrl(bidVault.avatar_webp_url)) {
      res.status(400).json({
        error: 'Avatar must be a compressed WebP data URL or a valid https:// URL.',
      });
      return;
    }

    const updated = await updateUser(auth.user.id, {
      name: typeof b.name === 'string' ? b.name.trim().slice(0, 120) : auth.user.name,
      agency_name:
        typeof b.agency_name === 'string' ? b.agency_name.trim().slice(0, 140) : auth.user.agency_name,
      agency_logo_url: agencyLogoUrl,
      services,
      target_niches:
        typeof b.target_niches === 'string'
          ? b.target_niches.trim().slice(0, 600)
          : auth.user.target_niches,
      target_locations:
        typeof b.target_locations === 'string'
          ? b.target_locations.trim().slice(0, 400)
          : auth.user.target_locations,
      min_budget: minBudget,
      portfolio_summary:
        typeof b.portfolio_summary === 'string'
          ? b.portfolio_summary.trim().slice(0, 2000)
          : auth.user.portfolio_summary,
      push_enabled:
        typeof b.push_enabled === 'boolean' ? b.push_enabled : auth.user.push_enabled,
      bid_vault: bidVault,
    });

    res.json({ user: updated ? { ...updated, is_admin: auth.isAdmin } : null });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

// ---------- Saved Vault (cap-driven pruning, paginated + searchable) ----------

app.get('/api/saved-leads', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.user) {
      res.status(401).json({ error: 'Sign in to view your Saved Vault.' });
      return;
    }
    const page = parsePositiveInt(req.query.page, 1, 1, 100000);
    const limit = parsePositiveInt(req.query.limit, 20, 1, 100);
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const rawSaved = q
      ? await listAllSavedLeadsForUser(auth.user.id)
      : (await listSavedLeadsForUser(auth.user.id, { page, limit })).items;
    const leadMap = q
      ? new Map((await getAllLeadsRaw()).map((lead) => [lead.id, lead]))
      : await getLeadsByIdsRaw(rawSaved.map((item) => item.lead_id));
    const hydrated: Array<Record<string, unknown>> = [];
    for (const item of rawSaved) {
      const raw = leadMap.get(item.lead_id);
      if (!raw) continue;
      const view = sanitizeLeadForViewer(raw, { user: auth.user, isAdmin: auth.isAdmin });
      if (!view) continue;
      hydrated.push({ ...item, lead: view });
    }

    const filtered = q
      ? hydrated.filter((entry) => {
          const lead = entry.lead as Record<string, unknown> | undefined;
          if (!lead) return false;
          return [lead.title, lead.company, lead.location, lead.ai_analysis]
            .map((v) => String(v || '').toLowerCase())
            .some((v) => v.includes(q));
        })
      : hydrated;
    const start = (page - 1) * limit;
    const items = q ? filtered.slice(start, start + limit) : filtered;
    const total = q ? filtered.length : await countSavedLeadsForUser(auth.user.id);

    res.json({
      items,
      total,
      count: await countSavedLeadsForUser(auth.user.id),
      limit,
      page,
      saved_leads_limit: auth.user.saved_leads_limit || savedLeadsLimitForTier(auth.user.tier),
    });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/saved-leads', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.user) {
      res.status(401).json({ error: 'Sign in to save RFPs/leads to your vault.' });
      return;
    }
    const leadId = typeof req.body?.lead_id === 'string' ? req.body.lead_id.trim() : '';
    if (!leadId) {
      res.status(400).json({ error: 'lead_id is required.' });
      return;
    }
    const raw = await getLeadByIdRaw(leadId);
    if (!raw) {
      res.status(404).json({ error: 'That RFP/lead no longer exists.' });
      return;
    }
    if (!sanitizeLeadForViewer(raw, { user: auth.user, isAdmin: auth.isAdmin })) {
      res.status(403).json({ error: 'This lead is not available to your account.' });
      return;
    }

    const existing = await getSavedLeadByUserAndLead(auth.user.id, leadId);
    if (existing) {
      res.status(200).json({
        saved: false,
        duplicate: true,
        item: existing,
        count: await countSavedLeadsForUser(auth.user.id),
        limit: auth.user.saved_leads_limit || savedLeadsLimitForTier(auth.user.tier),
      });
      return;
    }

    const cap = auth.user.saved_leads_limit || savedLeadsLimitForTier(auth.user.tier);
    const item = await createSavedLead(
      auth.user.id,
      leadId,
      raw.dedupe_hash || raw.fingerprint || computeLeadFingerprint(raw),
      cap
    );
    res.status(201).json({
      saved: true,
      item,
      count: await countSavedLeadsForUser(auth.user.id),
      limit: cap,
    });
  } catch (err) {
    if (err instanceof SavedLeadCapError) {
      res.status(409).json({
        error: err.message,
        code: 'SAVED_LEADS_CAP_REACHED',
        count: err.count,
        limit: err.limit,
      });
      return;
    }
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.delete('/api/saved-leads/:id', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.user) {
      res.status(401).json({ error: 'Sign in to manage your Saved Vault.' });
      return;
    }
    const removed = await deleteSavedLead(req.params.id, auth.user.id);
    if (!removed) {
      res.status(404).json({ error: 'Saved item not found.' });
      return;
    }
    res.json({ ok: true, count: await countSavedLeadsForUser(auth.user.id) });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

// ---------- Optional Bid Vault purge (clears only optional fields) ----------

async function handleBidVaultPurge(req: ApiRequest, res: ApiResponse) {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.user) {
      res.status(401).json({ error: 'Sign in to clear your Bid Vault.' });
      return;
    }
    const updated = await updateUser(auth.user.id, { bid_vault: emptyBidVault() });
    res.json({
      ok: true,
      user: updated ? { ...updated, is_admin: auth.isAdmin } : null,
    });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
}

app.delete('/api/vault/purge', handleBidVaultPurge);
app.post('/api/bid-vault/purge', handleBidVaultPurge);

app.get('/api/push/vapid-public-key', (_req, res) => {
  res.json({
    publicKey: process.env.VAPID_PUBLIC_KEY?.trim() || null,
  });
});

app.post('/api/push/subscribe', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.user) {
      res.status(401).json({ error: 'Sign in to enable daily PWA push alerts.' });
      return;
    }
    const subscription = req.body?.subscription ?? null;
    const enabled = req.body?.enabled !== false;
    const subJson = subscription ? JSON.stringify(subscription).slice(0, 4000) : '';

    const updated = await updateUser(auth.user.id, {
      push_enabled: enabled,
      push_subscription_json: enabled ? subJson : '',
    });

    res.json({
      ok: true,
      user: updated ? { ...updated, is_admin: auth.isAdmin } : null,
    });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/billing/checkout', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.user) {
      res.status(401).json({ error: 'Sign in first to change your subscription plan.' });
      return;
    }
    const targetTier: UserTier =
      req.body?.tier === 'Agency' ? 'Agency' : req.body?.tier === 'Solo' ? 'Solo' : 'Free';

    const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
    const priceId =
      targetTier === 'Agency'
        ? process.env.STRIPE_PRICE_AGENCY_ID?.trim()
        : targetTier === 'Solo'
          ? process.env.STRIPE_PRICE_SOLO_ID?.trim()
          : '';

    if (stripeKey && priceId && targetTier !== 'Free') {
      const appUrl = (process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host')}`).replace(
        /\/$/,
        ''
      );
      const params = new URLSearchParams({
        mode: 'subscription',
        'line_items[0][price]': priceId,
        'line_items[0][quantity]': '1',
        customer_email: auth.user.email,
        'metadata[user_id]': auth.user.id,
        'metadata[target_tier]': targetTier,
        'subscription_data[metadata][user_id]': auth.user.id,
        'subscription_data[metadata][target_tier]': targetTier,
        success_url: `${appUrl}/daily-hub?upgraded=${targetTier.toLowerCase()}`,
        cancel_url: `${appUrl}/profile`,
      });

      const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      });
      if (!stripeRes.ok) {
        const errText = await stripeRes.text().catch(() => '');
        res.status(502).json({ error: `Stripe checkout error: ${errText.slice(0, 180)}` });
        return;
      }
      const session = (await stripeRes.json()) as { url?: string };
      res.json({ checkoutUrl: session.url });
      return;
    }

    const proposalsRemaining = targetTier === 'Agency' ? 999 : targetTier === 'Solo' ? 20 : 1;
    const { yearMonth } = getNewYorkDateParts();
    const updated = await updateUser(auth.user.id, {
      tier: targetTier,
      plan_tier: targetTier === 'Solo' || targetTier === 'Agency' ? targetTier : '',
      proposals_remaining: proposalsRemaining,
      solo_pdf_used_month: targetTier === 'Solo' ? 0 : undefined,
      quota_period_ym: targetTier === 'Solo' ? yearMonth : undefined,
      saved_leads_limit: billingSavedLeadsLimit(
        targetTier,
        auth.user.saved_leads_limit,
        auth.user.saved_leads_limit_override
      ),
    });
    res.json({
      user: updated ? { ...updated, is_admin: auth.isAdmin } : null,
      previewMode: true,
    });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

/**
 * One-tap $300 / 10 Qualified Leads Pack ($30/lead over 30 days, 60-day make-good policy)
 */
app.post('/api/billing/lead-pack', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.user) {
      res.status(401).json({ error: 'Sign in first to purchase a 10-lead pack.' });
      return;
    }

    const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
    const packPriceId = process.env.STRIPE_PRICE_LEAD_PACK_ID?.trim();

    if (stripeKey && packPriceId) {
      const appUrl = (process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host')}`).replace(
        /\/$/,
        ''
      );
      const params = new URLSearchParams({
        mode: 'payment',
        'line_items[0][price]': packPriceId,
        'line_items[0][quantity]': '1',
        customer_email: auth.user.email,
        'metadata[user_id]': auth.user.id,
        'metadata[pack_type]': '10_qualified_leads_300',
        success_url: `${appUrl}/daily-hub?pack_purchased=1`,
        cancel_url: `${appUrl}/daily-hub`,
      });

      const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      });
      if (!stripeRes.ok) {
        const errText = await stripeRes.text().catch(() => '');
        res.status(502).json({ error: `Stripe checkout error: ${errText.slice(0, 180)}` });
        return;
      }
      const session = (await stripeRes.json()) as { url?: string };
      res.json({ checkoutUrl: session.url });
      return;
    }

    // Preview mode fallback when Stripe is not yet configured: grant +10 targeted lead credits & unlock Solo access
    const nextTier: UserTier = auth.user.tier === 'Free' ? 'Solo' : auth.user.tier;
    const { yearMonth } = getNewYorkDateParts();
    const updated = await updateUser(auth.user.id, {
      lead_pack_credits: (auth.user.lead_pack_credits || 0) + 10,
      lead_pack_lots_purchased: (auth.user.lead_pack_lots_purchased || 0) + 1,
      tier: nextTier,
      plan_tier: nextTier === 'Solo' || nextTier === 'Agency' ? nextTier : '',
      proposals_remaining:
        auth.user.tier === 'Free'
          ? Math.max(20, auth.user.proposals_remaining)
          : auth.user.proposals_remaining,
      solo_pdf_used_month: auth.user.tier === 'Free' ? 0 : undefined,
      quota_period_ym: auth.user.tier === 'Free' ? yearMonth : undefined,
      saved_leads_limit: billingSavedLeadsLimit(
        nextTier,
        auth.user.saved_leads_limit,
        auth.user.saved_leads_limit_override
      ),
    });

    res.json({
      ok: true,
      creditsAdded: 10,
      user: updated ? { ...updated, is_admin: auth.isAdmin } : null,
      previewMode: true,
    });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

/** Self-service Stripe Customer Portal link for the authenticated account only. */
app.post('/api/billing/portal', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.user) {
      res.status(401).json({ error: 'Sign in to manage billing.' });
      return;
    }
    const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
    const customerId = auth.user.stripe_customer_id?.trim();
    if (!stripeKey || !customerId) {
      res.status(400).json({
        error: 'No Stripe customer is linked to this account yet. Checkout first to enable the billing portal.',
      });
      return;
    }
    const appUrl = (process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host')}`).replace(
      /\/$/,
      ''
    );
    const params = new URLSearchParams({
      customer: customerId,
      return_url: `${appUrl}/profile`,
    });
    const stripeRes = await fetch('https://api.stripe.com/v1/billing_portal/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    if (!stripeRes.ok) {
      const text = await stripeRes.text().catch(() => '');
      res.status(502).json({ error: `Stripe portal error: ${text.slice(0, 180)}` });
      return;
    }
    const session = (await stripeRes.json()) as { url?: string };
    res.json({ portalUrl: session.url || null });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

// ============================================================================
// SUPERADMIN (verified session + SUPERADMIN_EMAILS allowlist only)
// ============================================================================

async function requireSuperAdmin(req: ApiRequest): Promise<
  | { ok: true; email: string }
  | { ok: false; status: 401 | 403; message: string }
> {
  const auth = await resolveAuthContext(req);
  if (!auth.user || !auth.session) {
    return { ok: false, status: 401, message: 'Sign in with a SuperAdmin account.' };
  }
  if (!isSuperAdminUser(auth.user)) {
    return { ok: false, status: 403, message: 'SuperAdmin access required.' };
  }
  return { ok: true, email: auth.user.email };
}

app.get('/api/superadmin/accounts', async (req, res) => {
  try {
    const gate = await requireSuperAdmin(req);
    if (!gate.ok) {
      res.status(gate.status).json({ error: gate.message });
      return;
    }
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    const page = parsePositiveInt(req.query.page, 1, 1, 100000);
    const limit = parsePositiveInt(req.query.limit, 25, 1, 100);
    const result = await listAccountsForSuperAdmin({ q, page, limit });
    res.json(result);
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.get('/api/superadmin/accounts/:id', async (req, res) => {
  try {
    const gate = await requireSuperAdmin(req);
    if (!gate.ok) {
      res.status(gate.status).json({ error: gate.message });
      return;
    }
    const account = await getAccountDetailForSuperAdmin(req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json({ account });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.patch('/api/superadmin/accounts/:id', async (req, res) => {
  try {
    const gate = await requireSuperAdmin(req);
    if (!gate.ok) {
      res.status(gate.status).json({ error: gate.message });
      return;
    }
    const b = req.body || {};
    const patch: SuperAdminAccountPatch = {};

    if (b.saved_leads_limit !== undefined) {
      const value = Number(b.saved_leads_limit);
      if (!Number.isInteger(value) || value < 1 || value > 1_000_000) {
        res.status(400).json({ error: 'saved_leads_limit must be an integer between 1 and 1,000,000.' });
        return;
      }
      patch.saved_leads_limit = value;
    }
    if (b.saved_leads_limit_override !== undefined) {
      if (typeof b.saved_leads_limit_override !== 'boolean') {
        res.status(400).json({ error: 'saved_leads_limit_override must be a boolean.' });
        return;
      }
      patch.saved_leads_limit_override = b.saved_leads_limit_override;
    }
    for (const key of ['feature_bid_vault', 'feature_pdf_exports', 'feature_outreach_scripts'] as const) {
      if (b[key] !== undefined) {
        if (typeof b[key] !== 'boolean') {
          res.status(400).json({ error: `${key} must be a boolean.` });
          return;
        }
        patch[key] = b[key];
      }
    }
    if (b.lead_pack_credits_delta !== undefined) {
      const delta = Number(b.lead_pack_credits_delta);
      if (!Number.isInteger(delta) || delta < -10000 || delta > 10000) {
        res.status(400).json({ error: 'lead_pack_credits_delta must be an integer between -10000 and 10000.' });
        return;
      }
      patch.lead_pack_credits_delta = delta;
    }
    if (b.pricing_notes_override !== undefined) {
      if (typeof b.pricing_notes_override !== 'string') {
        res.status(400).json({ error: 'pricing_notes_override must be a string.' });
        return;
      }
      patch.pricing_notes_override = b.pricing_notes_override.slice(0, 1000);
    }
    if (Object.keys(patch).length === 0) {
      res.status(400).json({ error: 'No valid changes supplied.' });
      return;
    }

    const account = await updateAccountForSuperAdmin(req.params.id, patch, gate.email);
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json({ account });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

// ============================================================================
// INGESTION WEBHOOK (DEDUPED + DRAFT-FIRST) & 06:00 America/New_York CRON ROUTES
// ============================================================================

app.post('/api/ingest', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    const hasCronSecret = verifyCronSecret(req);
    if (!hasCronSecret && !auth.isAdmin) {
      res.status(401).json({ error: 'Unauthorized. Provide a valid CRON_SECRET or Admin session.' });
      return;
    }

    const rawText = typeof req.body?.raw_text === 'string' ? req.body.raw_text.trim() : '';
    const sourceUrl = typeof req.body?.source_url === 'string' ? req.body.source_url.trim() : '';
    const sourceType: SourceType = ALL_SOURCE_TYPES.includes(req.body?.source_type)
      ? req.body.source_type
      : 'Formal RFP';

    if (rawText.length < 20) {
      res.status(400).json({ error: 'raw_text must be at least 20 characters.' });
      return;
    }
    if (sourceUrl && !isSafeHttpUrl(sourceUrl)) {
      res.status(400).json({ error: 'source_url must use http:// or https://.' });
      return;
    }

    const analysis = await analyzeRawLead(rawText, sourceUrl, sourceType);

    if (analysis.opportunity_score < 65) {
      res.json({
        saved: false,
        reason: `Opportunity score ${analysis.opportunity_score} is below the 65-point ingestion threshold.`,
        analysis,
      });
      return;
    }

    const fingerprint = computeLeadFingerprint({
      source_url: sourceUrl,
      title: analysis.title,
      company: analysis.company,
      location: analysis.location,
    });

    // dedupe_hash is the normalized identity key; fingerprint remains for backwards
    // compatibility with previously ingested rows.
    const dedupeHash = fingerprint;
    const duplicate =
      (await findLeadByFingerprint(fingerprint)) || (await findLeadByDedupeHash(dedupeHash));
    if (duplicate) {
      res.status(200).json({
        saved: false,
        duplicate: true,
        existing_lead_id: duplicate.id,
        reason: 'Lead already ingested (matched dedupe_hash / normalized fingerprint).',
      });
      return;
    }

    const saved = await createLead({
      ...analysis,
      source_type: sourceType,
      source_url: sourceUrl,
      raw_text: rawText,
      // Always save ingested leads as Draft & internal_only: false for Admin review
      status: 'Draft',
      is_free_sample: false,
      internal_only: false,
      fingerprint,
      dedupe_hash: dedupeHash,
    });

    res.status(201).json({
      saved: true,
      status: 'Draft',
      requires_admin_review: true,
      lead: saved,
    });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

async function runDailyReportDigest(): Promise<{
  report: Awaited<ReturnType<typeof createDailyReport>>;
  emailed: boolean;
  duplicates_suppressed: number;
}> {
  const allLeads = await getAllLeadsRaw();
  // dedupe_hash is the canonical identity key; legacy rows fall back to fingerprint.
  // Count each opportunity once so duplicate ingest rows cannot inflate the digest.
  const seenHashes = new Set<string>();
  let duplicatesSuppressed = 0;
  const dedupedLeads = allLeads.filter((l) => {
    const key = l.dedupe_hash || l.fingerprint || computeLeadFingerprint(l);
    if (seenHashes.has(key)) {
      duplicatesSuppressed += 1;
      return false;
    }
    seenHashes.add(key);
    return true;
  });
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const recent = dedupedLeads.filter((l) => new Date(l.created_at).getTime() >= cutoff);
  const qualifying = recent
    .filter((l) => l.opportunity_score >= 65)
    .sort((a, b) => b.opportunity_score - a.opportunity_score);
  const draftsPending = qualifying.filter((l) => l.status === 'Draft').length;

  const { dateString: reportDate } = getNewYorkDateParts();
  const lines = [
    `### Morning Lead Digest â€” ${reportDate} (06:00 America/New_York)`,
    '',
    `- **Total Ingested (Last 24h):** ${recent.length}`,
    `- **High-Score Leads (â‰¥ 65):** ${qualifying.length}`,
    `- **Drafts Awaiting Admin Review:** ${draftsPending}`,
    `- **Duplicate Rows Suppressed (dedupe_hash):** ${duplicatesSuppressed}`,
    '',
    qualifying.length > 0
      ? '**Top Qualified Opportunities:**'
      : '_No leads scored â‰¥ 65 in the past 24 hours._',
    ...qualifying.slice(0, 10).map(
      (l, i) =>
        `${i + 1}. **${l.opportunity_score}/100 [${l.status}${l.internal_only ? ' Â· Internal Only' : ''}]** â€” ${l.title} (${l.company}, ${l.location}, ${l.budget_range})`
    ),
  ];

  const summaryMarkdown = lines.join('\n');
  let emailed = false;

  const resendKey = process.env.RESEND_API_KEY?.trim();
  const adminEmail = process.env.ADMIN_EMAIL?.trim();
  if (resendKey && adminEmail) {
    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'SignalDesk Digest <digest@resend.dev>',
        to: [adminEmail],
        subject: `SignalDesk Daily Lead Report (${reportDate} Â· 06:00 America/New_York): ${qualifying.length} High-Score Leads`,
        text: summaryMarkdown,
      }),
    });
    emailed = emailRes.ok;
  }

  const report = await createDailyReport({
    report_date: reportDate,
    total_leads_found: recent.length,
    high_score_count: qualifying.length,
    summary_markdown: summaryMarkdown,
    emailed_to: emailed ? adminEmail : undefined,
  });

  return { report, emailed, duplicates_suppressed: duplicatesSuppressed };
}

app.get('/api/cron/daily-report', async (req, res) => {
  try {
    const hasCronSecret = verifyCronSecret(req);
    if (!hasCronSecret) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    const result = await runDailyReportDigest();
    res.json(result);
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.get('/api/cron/daily-push', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    const hasCronSecret = verifyCronSecret(req);
    if (!hasCronSecret && !auth.isAdmin) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    const subscribers = await listPushSubscribedUsers();
    const publishedLeads = (await getAllLeadsRaw()).filter(
      (l) => l.status === 'Published' && !l.internal_only && l.opportunity_score >= 65
    );
    const digest = await runDailyReportDigest();

    res.json({
      ok: true,
      schedule: '06:00 America/New_York',
      subscribers_notified: subscribers.length,
      published_high_score_leads: publishedLeads.length,
      deep_link: '/daily-hub',
      report: digest.report,
    });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.get('/api/admin/reports', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.isAdmin) {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }
    const reports = await listDailyReports();
    res.json({ reports });
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/admin/reports/generate', async (req, res) => {
  try {
    const auth = await resolveAuthContext(req);
    if (!auth.isAdmin) {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }
    const result = await runDailyReportDigest();
    res.status(201).json(result);
  } catch (err) {
    const { status, message } = getErrorStatusAndMessage(err);
    res.status(status).json({ error: message });
  }
});

// ============================================================================

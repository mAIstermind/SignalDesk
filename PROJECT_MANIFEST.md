# PROJECT MANIFEST — SignalDesk Global Lead & AI Proposal PWA

## Product Summary
An installable Progressive Web App (PWA) B2B lead intelligence marketplace and AI outreach/proposal engine supporting ANY global niche and location (e.g., yoga in Playa del Carmen, bathroom fitting in Edinburgh, copywriter in France, furniture repair in Bali, plus SEO, AEO/GEO, Web Design, AI Receptionists, and Lead Booking Chatbots).

## Core User Tiers & Add-Ons
1. **Free ($0):** Account + preference onboarding, full view of 1 published non-internal sample lead (`is_free_sample = true`), server-redacted preview feed, and interactive ROI calculator.
2. **Solo ($79/mo):** Full global/niche marketplace access, live Match Score, unlimited copy-paste Outreach Scripts & Email Pitches (never consume PDF quota), pipeline stage tracker, up to 20 idempotently counted AI Proposal PDFs/month (scripts and emails never consume PDF allowance), and a 200-item Saved Vault cap; dedicated 10-lead packs ($300) are sold separately.
3. **Agency ($197/mo — BYOK):** Unlimited AI Proposal PDFs (powered by agency's own server-stored Gemini key when configured), white-label PDF branding (WebP logo + agency name), saved agency portfolio/case studies, priority access to published leads, and a 20,000-item Saved Vault cap. Both tiers use cap-driven pruning (delete older saved RFPs/leads) instead of an expiry sweeper.
4. **$30/Lead Pack ($300 for 10 Qualified Leads over 30 Days):** One-click "Buy Next Lot of Leads" inside the PWA for targeted niche/location packs—backed by a 60-day make-good window (or pro-rated credit/refund) and explicit conversion disclaimer.
5. **Admin (Internal, passcode-only):** Private `/admin` console to quick-add leads, review/publish `Draft` leads, flag dream leads as `internal_only = true`, and review Daily Lead Reports. No expiry sweeping or auto-archiving exists.
6. **SuperAdmin (platform owner, session + `SUPERADMIN_EMAILS` allowlist):** Separate `/superadmin` dashboard for account search, per-user `saved_leads_limit` overrides that survive Stripe webhooks, feature flags (Bid Vault, PDF exports, outreach scripts), audited lead-pack credit adjustments, and internal pricing notes. No cross-user controls exist in the subscriber view.

## Teable Tables
- `Leads`: `title`, `company`, `location`, `source_type`, `source_url`, `budget_range`, `deadline`, `difficulty`, `niche_tags`, `requirements_json`, `gap_signals_json`, `raw_text`, `opportunity_score`, `ai_analysis`, `status`, `is_free_sample`, `internal_only`, `assigned_buyer_email`, `assigned_user_id`, `pack_delivered_at`, `fingerprint`, `dedupe_hash`, `pitch_count`.
- `Users`: `email`, `name`, `agency_name`, `agency_logo_url`, `services`, `target_niches`, `target_locations`, `min_budget`, `portfolio_summary`, `tier`, `plan_tier`, `proposals_remaining`, `solo_pdf_used_month`, `quota_period_ym`, `byok_gemini_key` (server-side only), `push_subscription_json`, `push_enabled`, `lead_pack_credits`, `lead_pack_lots_purchased`, `saved_leads_count`, `saved_leads_limit`, `saved_leads_limit_override`, `feature_bid_vault`, `feature_pdf_exports`, `feature_outreach_scripts`, `bio_optional`, `cover_letter_templates_json`, `profile_image_webp_url`, `certificates_json`, `bid_vault_json` (compat shadow), `pricing_notes_override` (server-only internal notes, not a Stripe price change), `admin_audit_json` (server-only audit log), `last_quota_reset_event` (server-only webhook idempotency log), `stripe_customer_id`.
- `Saved_Leads` (Teable table `tblG5WieMby0mL2AGX7` via `TEABLE_TABLE_SAVED_LEADS_ID`; local JSON store fallback): `user_id`, `lead_id`, `dedupe_hash`, `stage`, `saved_at`, plus untouched Teable-side `expires_at` / `is_archived` fields that are not used by app automation.
- `Proposals`: `user_id`, `lead_id`, `output_type` (`PDF Proposal` | `Outreach Script` | `Email Pitch`), `content_json`, `idempotency_key`.
- `Daily_Reports`: `report_date`, `total_leads_found`, `high_score_count`, `summary_markdown`.

## Core Routes
- `/` — GSAP-animated sales intro, interactive ROI calculator, Free Sample CTA, and server-redacted live feed preview.
- `/daily-hub` — Mobile-first PWA Daily Match & Outreach Hub: edit target niches/locations/budget, toggle daily push alerts, buy next $300 / 10-lead lot, and edit/copy Email Pitches & scripts.
- `/leads` — Filterable global marketplace with Personalized Match Score, pitch count, and pipeline stage tracker.
- `/leads/[id]` — Full transparent lead brief + Gap Signals + AI Opportunity Analysis + 3 deliverable modes (`PDF Proposal`, `Email Pitch`, `Outreach Script`).
- `/proposals/[id]` — Editable section-by-section workspace (`PDF Proposal` with `@media print` & Markdown copy, `Email Pitch`, or `Outreach Script`).
- `/profile` — Settings tabs: Agency Profile (WebP logo, targeting, BYOK status, plans, lead packs), optional Bid Vault (bio, reusable cover letters, WebP avatar, non-sensitive certificates, opt-in proposal auto-population, confirmed purge), and Saved Vault (live count/cap meter, search + pagination, one-click Remove).
- `/api/saved-leads` — Server-side cap enforcement (409 when full), paginated/searchable list, and per-item delete with immediate recount.
- `/api/vault/purge` — Clears only optional vault fields; preserves tier, billing, and quota. Legacy `POST /api/bid-vault/purge` remains as a compatibility alias.
- `/api/stripe/webhook` — Raw-body signature-verified tier sync, idempotent monthly Solo quota reset, and `saved_leads_limit` enforcement. Preserves `saved_leads_limit` when `saved_leads_limit_override` is true.
- `/api/billing/portal` — Session-scoped Stripe Customer Portal link for the signed-in account.
- `/api/superadmin/accounts` — Session + `SUPERADMIN_EMAILS` gated account search/detail/override writes with audit log; non-allowlisted sessions get 403 and anonymous requests get 401.
- `/admin` — Passcode-protected Quick-Add form, Draft review queue, `internal_only` toggle, and Daily Report viewer.
- `/superadmin` — Separate platform-owner dashboard (cap overrides, feature flags, credit adjustments, internal pricing notes).
- `/manual`, `/privacy`, `/terms` — User Manual, Privacy Policy, and Terms of Service.

## Deployment (GitHub -> Vercel, serverless native)
- Repository: `https://github.com/mAIstermind/SignalDesk.git` (deploy owner: `maistermind@gmail.com`).
- Vercel framework preset: **Vite**. Build command `npm run build`, output directory `dist`, configured in `vercel.json`.
- `api/[...path].ts` is a catch-all Vercel Function. It passes every `/api/*` request to the Express-compatible router in `server/http.ts`; **no Express daemon, Railway service, or `httpServer.listen(3000)` is required in production**.
- `server.ts` exports the router only; `scripts/dev-server.ts` (Vite + local API proxy) and `scripts/local-server.ts` are local-only helpers.
- Stripe webhook stays raw-body verified at `/api/stripe/webhook` (300s signature tolerance, event-id deduplication) for `checkout.session.completed`, `invoice.payment_succeeded`, `customer.subscription.deleted`, including the $300 / 10-lead pack branch.
- Teable is **required** in production (`TEABLE_*` variables). The local JSON fallback exists only for local development because Vercel's filesystem is read-only/ephemeral.
- Cron: `GET /api/cron/daily-report` and `GET /api/cron/daily-push` remain `CRON_SECRET`-verified and run at 06:00 America/New_York via Vercel Cron or an external scheduler.
- Full exact environment-variable list: `.env.example` and `COMMANDS.md`. Post-deploy checklist: `docs/POST_SETUP_CHECKS.md`.

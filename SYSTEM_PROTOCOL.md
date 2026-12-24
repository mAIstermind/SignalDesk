# SYSTEM PROTOCOL — STRICT WORKSPACE & STACK RULES

## 1. Security & Filesystem Boundaries
- **Scope:** Strictly restricted to the active project root directory.
- **Prohibited:** Do NOT access, read, or write to `C:\` or any folder/file outside the active project directory.
- **Browser Automation:** Do NOT launch or control an automated browser inside Antigravity.

## 2. Approved Tech Stack (DO NOT DEVIATE)
- **Framework:** Next.js (App Router) / TypeScript + Tailwind CSS (Installable Mobile-first PWA). Active runtime: Vite PWA + Vercel Functions (`api/[...path].ts`) with an Express-compatible router (`server/http.ts`); no always-on Express daemon and no `listen(3000)` in production. Local dev uses `scripts/dev-server.ts`.
- **Database Backend:** Teable (REST API via server-side environment variables, with local JSON store fallback when unconfigured).
- **AI Engine:** Google Gemini API (`@google/genai` SDK) — Structured JSON Outputs via server-side routes, with optional server-side Agency BYOK (`byok_gemini_key` stored strictly on the server, never returned to client responses).
- **IDE & Version Control:** Antigravity IDE + GitHub.
- **Hosting & Serverless:** Vercel (API Routes + Vercel Cron) / Cloud Run.
- **Authentication:** Passwordless OTP / Magic Links via Resend (no WhatsApp Business API).
- **Payments:** Stripe Checkout & Customer Portal (Subscriptions + $300 / 10-lead pack top-ups).
- **Notifications:** Web Push API via PWA Service Worker (strictly user-initiated opt-in; Zero-Trust Hardware rules — never prompt for camera, microphone, geolocation, or notifications on page mount).
- **Forbidden Tools:** Do NOT suggest, import, or configure Replit, VS Code extensions, Firebase, or Supabase unless explicitly instructed.

## 3. Coding Conventions
- Never expose `TEABLE_API_TOKEN`, `GEMINI_API_KEY`, `byok_gemini_key`, `RESEND_API_KEY`, `VAPID_PRIVATE_KEY`, or `STRIPE_SECRET_KEY` to client components.
- All Gemini API calls must run inside server-side API routes (`/api/*`) using strict JSON schemas and stateless `store: false`.
- Always implement graceful fallbacks for missing RFP fields (e.g., `"Budget not stated"`, `"Deadline flexible"`).
- Optimize any user-uploaded agency logos for white-label PDFs to WebP before storing/rendering.
- PDF Export must use native CSS `@media print` styling on `/proposals/[id]` to avoid heavy headless browser dependencies.

## 4. Database Visibility, Proposal Access, Deduplication & Ingestion Guardrails
- **Server-Side Redaction Only:** Strip `company`, `source_url`, `raw_text`, `requirements`, `gap_signals`, and any identifying company/URL mentions on the server before sending locked leads to the browser.
- **Strict Public & Subscriber Filtering:** Public and subscriber routes MUST return only records where `status === 'Published'` AND `internal_only === false`—even if an internal or draft lead is accidentally flagged `is_free_sample === true`.
- **Proposal Access & Idempotent Quota:** Verify lead visibility before generating and verify user ownership before opening or editing any saved proposal. For Solo ($79/mo), count each unique successful `(user_id, lead_id)` PDF Proposal once (with `idempotency_key` deduplication) so retries never double-charge quota. Outreach Scripts and Email Pitches NEVER consume PDF quota.
- **Draft-First Ingestion, Deduplication & Digest Schedule:** Webhook-ingested leads (`/api/ingest`) are deduplicated via `dedupe_hash` (normalized fingerprint key), saved with `status: 'Draft'` and `internal_only: false` when scoring `>= 65`, and require Admin review before publishing live. Daily digest and push cron run on **06:00 America/New_York** with `CRON_SECRET` verification. No expiry sweeper runs on ingest or cron; stale-item cleanup is cap-driven by user deletion.
- **Saved Vault Hard Caps & Pruning:** Enforce `saved_leads_count < saved_leads_limit` server-side on save (Free 1, Solo 200, Agency 20,000); return 409 with a delete prompt when full. Per-item delete recounts immediately. No background expiry/archive sweeper for saved items.
- **Optional Bid Vault:** Store only non-sensitive bio, reusable cover letters, compressed WebP avatar URL, and certificates. Purge clears only these optional fields; billing, tier, and quota counters remain untouched. Auto-population of PDF proposals/SOW drafts is strictly opt-in and never bypasses lead visibility or Solo quota checks.
- **Stripe Webhook:** `checkout.session.completed`, `invoice.payment_succeeded`, and `customer.subscription.deleted` sync tier, reset Solo's monthly 20-PDF quota once per event id, and keep `saved_leads_limit` aligned with the active tier **unless `saved_leads_limit_override` is true**. Signature verification uses the raw request body before the JSON parser.
- **Two-Tier Admin Boundary:** `/admin` is passcode-only lead moderation. `/superadmin` and `/api/superadmin/*` require a verified session whose email is in `SUPERADMIN_EMAILS`; subscribers and passcode-only admins receive 403 (anonymous 401). Subscriber views are strictly account-scoped and never show cap/pricing overrides. Internal `pricing_notes_override` are notes only — never a live Stripe price change. Lead-pack credit adjustments append to `admin_audit_json`.

# Changed-file inventory (implementer claim — not proof)

The target folder is not a git work tree (`git rev-parse` failed), so no `git diff` is available.
Reviewers: inventory the repository directly with grep/read; treat this list as a starting hypothesis.

## Source changed / added
- `src/lib/types.ts` — `SAVED_LEADS_LIMITS`, `savedLeadsLimitForTier()`, `Lead.dedupe_hash`, `BidVault`, `emptyBidVault()`, `SavedLead`, `UserProfile.saved_leads_count` / `saved_leads_limit` / `bid_vault`.
- `server/teable.ts` — `LocalDatabase.savedLeads`, `TeableConfig.savedLeadsTableId`, vault/count/limit mapping, `dedupe_hash` mapping, user PATCH fields, `SavedLeadCapError`, `listSavedLeadsForUser`, `countSavedLeadsForUser`, `getSavedLeadByUserAndLead`, `createSavedLead`, `deleteSavedLead`, `findUserByStripeCustomerId`, `getBillingUserState`, `findLeadByDedupeHash`, server-only `last_quota_reset_event`.
- `server.ts` — raw-body `/api/stripe/webhook` + HMAC verification + 3 event handlers; checkout metadata; `parseBidVaultInput`; profile `bid_vault` validation; `/api/saved-leads` GET/POST/DELETE; `/api/bid-vault/purge`; proposal route vault toggle; ingest dedupe; digest dedupe.
- `server/gemini.ts` — `generateDualModeProposal(..., bidVault?)` and optional `bid_vault` generation payload.
- `src/lib/api.ts` — `BidVault`/`SavedLead` imports; `updateProfile({bid_vault})`; `SavedLeadsResponse`, `fetchSavedLeads`, `saveLead`, `removeSavedLead`, `purgeBidVault`.
- `src/lib/image.ts` (new) — `optimizeImageToWebp()`.
- `src/components/VaultPanels.tsx` (new) — `BidVaultPanel`, `SavedVaultPanel`.
- `src/pages/ProfilePage.tsx` — Settings tabs, panel rendering; local WebP helper removed in favour of `src/lib/image.ts`.
- `src/pages/LeadDetailPage.tsx` — "Save to Vault" action using `saveLead()`.

## Docs / config changed
- `SYSTEM_PROTOCOL.md`, `PROJECT_MANIFEST.md`, `COMMANDS.md`, `.env.example` — new caps, vault rules, webhook, `dedupe_hash`, `TEABLE_TABLE_SAVED_LEADS_ID`, routes.
- `.verification/ledger.md`, `.verification/changed-files.md` — verification artifacts.

## Verification evidence already gathered by implementer
- `npm run lint` exit 0 (after final digest dedupe edit).
- `npm run build` exit 0 before digest dedupe edit (warnings only).
- Production-mode HTTP: `/api/health` 200; unauth `/api/saved-leads` 401; bad-signature webhook 400 with and without `STRIPE_WEBHOOK_SECRET`.

## Fix-loop changes (after reviewer 02/04 REJECT)
- `server/teable.ts` — Teable snake_case Bid Vault fields, `plan_tier` / `solo_pdf_used_month` / `quota_period_ym`, paginated `listTeableRecords`/`listAllTeableRecords`, all-row lead reads, direct lead-by-id hydration, `listAllSavedLeadsForUser`, search before pagination, direct ownership check on delete, removed `sweepExpiredLeads`.
- `server.ts` — America/New_York date/period helper, finite int clamp, Stripe event-id log + 300s tolerance, per-event idempotency for all 3 webhook branches, Solo monthly quota rollover, strict WebP/HTTPS avatar validation, saved-lead search hydration, duplicate-save 200, `DELETE /api/vault/purge` with legacy alias, removed admin sweep route, health requires both Stripe secrets, `CRON_SECRET` only on cron routes.
- `server/gemini.ts` — system instruction now uses `user.bid_vault`.
- `src/lib/api.ts` — purge uses DELETE `/api/vault/purge`; removed `sweepExpiredLeadsNow`.
- `src/pages/ProfilePage.tsx` — form init only on `user.id` change (prevents unsaved-edit loss).
- `src/components/VaultPanels.tsx` — "SOW sections" copy and over-cap banner.
- UI copy + docs — `06:00 America/New_York` everywhere; manifest documents new Teable fields/table id and no sweepers.

## Known decisions
- No expiry archiving/sweepers anywhere (conflict C1) — pre-existing admin sweeper removed.
- `06:00 America/New_York` implemented per the 2026-12-19 production request (C2); governance docs updated.
- "SOW draft" expressed via existing PDF Proposal sections; no new output type (C3).

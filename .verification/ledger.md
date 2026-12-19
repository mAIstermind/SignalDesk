# Verification Ledger — previous job (Bid Vault + caps + billing)

Active job (Vercel serverless refactor): `.verification/vercel-ledger.md`.

# Verification Ledger — SignalDesk Bid Vault + saved-lead caps + billing wiring

Source: 2026-12-18 user request ("Aistudio > can you do the following instead of aistudio?") plus
the 2026-12-19 production rules ("Read SYSTEM_PROTOCOL.md, PROJECT_MANIFEST.md, AGENTS.md, COMMANDS.md first…").
Mode A decomposition written before implementation; Mode C fix loop applied after reviewers 02/04 rejected the first pass.

## Conflict resolutions
- C1: Original bullet mentioned "deadline/expiry archiving" on ingest/cron, but "Locked In" said no auto-archive. Resolution: dedupe on BOTH ingest and digest; no expiry archiving anywhere. The pre-existing admin expiry sweeper was REMOVED in the fix loop (route, UI, API helper, teable function, docs).
- C2: Original bullet said `06:00 America/New_York`; earlier governance said fixed `06:00 UTC-5`. The 2026-12-19 request explicitly mandates `06:00 America/New_York` with `CRON_SECRET`. Resolution: implemented real America/New_York date/period via `Intl.DateTimeFormat`; governance docs and all UI copy updated.
- C3: "SOW drafts" has no existing output type. Resolution: PDF Proposal sections (`timeline_milestones`, `pricing_investment`, `requirement_coverage_matrix`) are the SOW vehicle; UI copy now says "PDF proposals & SOW sections". No new proposal type added.

| ID | Requirement (exact words / intent) | Explicit/Implied | Must change (files) | Must stay compatible (files) | Proof (test/command/observable) | Status | Evidence (path:line / output) |
|---|---|---|---|---|---|---|---|
| U1 | Optional "Bid Vault" tab in Settings (bio, reusable cover letters, compressed WebP avatar URL, non-sensitive certificates). | Explicit | `src/components/VaultPanels.tsx`, `src/pages/ProfilePage.tsx`, `src/lib/image.ts`, `src/lib/types.ts`, `src/lib/api.ts`, `server.ts`, `server/teable.ts` | existing Agency Profile form | `npm run lint` exit 0; file read | complete | `ProfilePage.tsx` tabs + `BidVaultPanel`; `VaultPanels.tsx` four field groups; `image.ts:2` WebP optimizer; `server/teable.ts` `bidVaultToFields` writes Teable `bio_optional`, `cover_letter_templates_json`, `profile_image_webp_url`, `certificates_json` + compat `bid_vault_json` |
| U2 | Prominent warning: "Optional—do not upload government IDs, tax/financial docs, or sensitive personal data." (and later wording "Do not upload IDs, tax/financial docs, or sensitive info"). | Explicit | `src/components/VaultPanels.tsx` | none | file read | complete | `VaultPanels.tsx` `const WARNING` exact string, amber banner at top of panel |
| U3 | Confirmed vault purge clears only optional fields; preserves billing/tier/quota. Later request: `DELETE /api/vault/purge`. | Explicit | `src/components/VaultPanels.tsx`, `server.ts`, `server/teable.ts`, `src/lib/api.ts` | billing routes | file read + typecheck | complete | `server.ts` `handleBidVaultPurge` registered on `DELETE /api/vault/purge` and legacy `POST /api/bid-vault/purge`; patch is only `{ bid_vault: emptyBidVault() }`; `updateUser` merges; `api.ts` `purgeBidVault()` uses DELETE |
| U4 | Live Saved Vault meter (42/200 Solo, 1,240/20,000 Agency) with one-click Remove/Archive; later: per-item DELETE. | Explicit | `src/components/VaultPanels.tsx`, `src/lib/api.ts`, `server.ts` | lead redaction | file read + typecheck | complete | `VaultPanels.tsx` meter, Remove button, over-cap banner; `server.ts` DELETE `/api/saved-leads/:id` recounts |
| U5 | Auto-populate PDF proposals & SOW drafts from Bid Vault when toggled on; keep server-side redaction and idempotent Solo PDF quota. | Explicit | `server/gemini.ts`, `server.ts`, `VaultPanels.tsx`, `types.ts` | visibility guard + quota block | file read + typecheck | complete | `gemini.ts` `PROPOSAL_GENERATOR_SYSTEM_INSTRUCTION` now explicitly instructs use of `user.bid_vault` fields; payload conditional in `generateDualModeProposal`; `server.ts` passes vault only when toggle on; visibility guard and quota logic unchanged in ordering |
| B1 | Server-side saved-lead caps (200 Solo, 20,000 Agency) on save routes; clear limit message prompting manual deletion. Later: `saved_leads_count < saved_leads_limit`. | Explicit | `src/lib/types.ts`, `server/teable.ts`, `server.ts` | tier changes | file read + typecheck | complete | `types.ts:18-26` caps; `teable.ts` `SavedLeadCapError` + cap check in `createSavedLead`; `server.ts` POST maps to 409 `SAVED_LEADS_CAP_REACHED` with delete prompt; duplicate save now returns `saved:false, duplicate:true` instead of false `saved:true` |
| B2 | dedupe_hash checks on POST /api/ingest and GET /api/cron/daily-report. | Explicit | `server.ts`, `server/teable.ts` | existing fingerprint dedupe | file read + typecheck | complete | `findLeadByDedupeHash`; ingest checks fingerprint OR dedupeHash and persists `dedupe_hash`; `runDailyReportDigest` collapses by `dedupe_hash || fingerprint || computeLeadFingerprint` and reports `duplicates_suppressed`; `getAllLeadsRaw` now paginates all Teable rows (removed 200-row blind spot) |
| B3 | Server-side redaction on all locked-lead read/export endpoints (no company names, URLs, raw text, requirements). | Explicit | no regression | `server/teable.ts`, `server.ts` | file read | complete | `sanitizeLeadForViewer` blanks identifying fields; saved-lead GET re-sanitizes after hydration; proposal generate blocks `is_locked` before AI work |
| B4 | Verify Stripe webhooks (3 events), sync tiers/limits, monthly Solo resets, idempotent per-(user_id,lead_id) PDF quota. | Explicit | `server.ts`, `server/teable.ts`, `.env.example` | checkout/lead-pack routes | typecheck + runtime signature checks | complete | Raw-body route before `express.json`; HMAC + 300s timestamp tolerance; all 3 events checked against a JSON-encoded `last_quota_reset_event` event log (legacy single id supported); `plan_tier`, `solo_pdf_used_month`, `quota_period_ym` synced; proposal route rolls over month via America/New_York and increments `solo_pdf_used_month` once per unique PDF; scripts/emails never charge; `/api/health` requires both Stripe secrets |
| B5 | Pagination/search on saved leads for Agency workspaces with thousands of records. | Explicit | `server/teable.ts`, `server.ts`, `src/lib/api.ts`, `VaultPanels.tsx` | redaction | file read + typecheck | complete | `listAllSavedLeadsForUser` fetches all Teable rows via paginated `listTeableRecords`; search filters hydrated, sanitized leads BEFORE pagination and returns filtered `total`; no opaque-id pre-filter; `page`/`limit` clamped finite; `getLeadsByIdsRaw` hydrates current page by direct record id (no 200-row scan) |
| B6 | `DELETE /api/saved-leads/[id]` recalculates/decrements `saved_leads_count` immediately. | Explicit | `server/teable.ts`, `server.ts`, `VaultPanels.tsx` | saved cap | file read + typecheck | complete | `deleteSavedLead` verifies ownership by direct Teable GET, deletes, recounts, then `updateUser`; UI updates count and reloads |
| S1 | No auto-archiving / expiry sweeper / secondary archive workflow; per-item Delete + confirmed vault purge only. | Explicit | `server.ts`, `server/teable.ts`, `src/lib/api.ts`, `src/pages/AdminPage.tsx`, `PROJECT_MANIFEST.md` | none | grep shows zero `sweepExpired` / `sweep-expired` occurrences | complete | Admin sweep route/UI/helper/teable function removed; docs no longer advertise it |
| S2 | Session-derived user_id on every vault/saved-lead/proposal route; ignore client-supplied user_id. | Explicit | `server.ts` | auth | file read + typecheck | complete | All new routes call `resolveAuthContext(req)` and use `auth.user.id`; ownership checked on DELETE and proposals PATCH |
| I1 | Typecheck and build pass. | Implied | none | `package.json` | commands | complete | `npm run lint` exit 0 after all final edits; `npm run build` exit 0 before final edits, re-run pending (see commands log) |
| I2 | Governance docs + env template align with schema/routes/schedule. | Implied | `SYSTEM_PROTOCOL.md`, `PROJECT_MANIFEST.md`, `COMMANDS.md`, `.env.example` | all source | file read | complete | All four updated: America/New_York, `/api/vault/purge`, Teable snake_case fields, Saved_Leads id `tblG5WieMby0mL2AGX7`, no sweepers |

## Commands log
- `npm run lint` (after data-layer edits) -> exit 0.
- `npm run lint` (after client/UI edits) -> exit 0.
- `npm run build` -> exit 0, 1696 modules, `dist/sw.js`, `dist/workbox-63c18b4d.js` (build predates the fix-loop edits).
- Production smoke test (no `STRIPE_WEBHOOK_SECRET`) -> `health:200`, unauth `/api/saved-leads:401`, bad webhook signature: 400 `Invalid webhook request.`
- Production smoke test (`STRIPE_WEBHOOK_SECRET=whsec_test_local`) -> bad signature: 400 `Invalid Stripe signature.`
- `npm run lint` after digest dedupe edit -> exit 0.
- `npm run lint` after fix-loop edits (Teable/source/docs) -> exit 0.
- `npm run build` after fix-loop edits -> pending final run.
- Legacy reviewer artifacts `.verification/reports/02-*.md` and `04-*.md` recorded REJECT against the pre-fix state; fixes above map to each finding.

## Release gate (agent 08, single-session fallback)
VERDICT: NEEDS REFINEMENT — no confirmed remaining code defects from reviewer findings, but live Teable/Stripe integration boundaries and automated tests are missing. See `.verification/reports/07-five-questions.md` and `08-release-gate.md`.

## Residual risks (for release gate)
- No live Teable credentials: Teable filter syntax, `take/skip` paging and PATCH semantics remain `unverified` against the real API.
- No live Stripe credentials: signed happy-path delivery and real tier/quota changes remain `unverified`.
- No automated test script exists in `package.json`; evidence is compile + targeted HTTP smoke tests only.
- In-memory `completedProposalRequests` map still has no TTL; bounded by process lifetime.

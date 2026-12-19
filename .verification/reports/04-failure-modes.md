# Agent 04 — Technical Failure-Mode Review (reviewer 04)

Posture: completion claim treated as a hypothesis. No git work tree exists (`git rev-parse --is-inside-work-tree` -> exit 1, "fatal: not a git repository"), so every statement below comes from directly opening current files this session or running read-only commands. No source, config, doc, test, or `commands.log` file was modified.

Severity key: `confirmed` = observed in code/runtime this session; `plausible` = depends on an external contract I could not exercise; `unverified` = explicitly not proven.

## Verified positives (not "looks fine" — exact locations)

- Raw-body webhook ordering is correct: `app.post('/api/stripe/webhook', express.raw(...))` at `server.ts:73-97` precedes `app.use(express.json(...))` at `server.ts:99`. No global JSON parser shadows it.
- Signature HMAC is computed over `${timestamp}.${raw}` with a timing-safe compare (`server.ts:155-166`); the length guard is in `server/auth.ts:108-113`. Missing secret/signature/body returns 400 (`server.ts:78-87`).
- All new routes gate on `resolveAuthContext`: GET/POST/DELETE `/api/saved-leads` (`server.ts:969-975`, `1014-1020`, `1064-1070`) and POST `/api/bid-vault/purge` (`server.ts:1085-1091`). No unauthenticated bypass found on those routes.
- `last_quota_reset_event` is stripped from client responses by `toClientUser` (`server/teable.ts:115-129`); it is exposed only through the server-only `getBillingUserState` (`server/teable.ts:865-890`).
- Purge preserves billing: `updateUser` merges `{...existing, ...patch}` (`server/teable.ts:1051-1099`) and the purge patch contains only `bid_vault` (`server.ts:1092`).
- Opt-in gating is real: vault is passed only when `auto_populate_proposals` is true (`server.ts:789-796`) and the payload is conditional in `server/gemini.ts:328-339`; visibility guard still runs first (`server.ts:697-716`).
- Warning string is exact at `src/components/VaultPanels.tsx:24-25` and rendered at `:96-105`. Caps are Free 1 / Solo 200 / Agency 20,000 at `src/lib/types.ts:18-26`.
- Cap error shape is explicit: HTTP 409 with `code: 'SAVED_LEADS_CAP_REACHED'`, `count`, `limit`, and a delete prompt (`server.ts:1050-1057`; message at `server/teable.ts:1105-1117`). No 422 is issued anywhere; 409 alone satisfies "409/422".
- `npm run lint` (`tsc --noEmit`) exit 0. This proves compilation only, not integration.

## Confirmed / material findings

### F1 — HIGH, confirmed: Stripe webhook is not idempotent for the main tier-sync path
`server.ts:208-268`. `invoice.payment_succeeded` checks `user.last_quota_reset_event === event.id` (`:225`) and the lead-pack branch of `checkout.session.completed` does the same (`:241`), but the ordinary `checkout.session.completed` branch (`:256-267`) has **no event-id check at all**, and `customer.subscription.deleted` has none (`:214-221`).
- Reproduction: deliver the same signed `checkout.session.completed` twice (Stripe retries are normal). First delivery sets Solo/Agency tier and quota; second resets `proposals_remaining` back to 20/999, undoing PDFs generated in between. A stale duplicate after `customer.subscription.deleted` can re-upgrade a cancelled user.
- Shared-marker race: the *single* `last_quota_reset_event` field is reused by both invoice resets (`:230`) and lead-pack credits (`:251`). Deliver lead-pack event A, then monthly invoice event B (marker becomes B), then redeliver A: `:241` sees B ≠ A and grants +10 credits and +1 lot again. Concurrent duplicate deliveries both read the old marker before either write (`server/teable.ts:1059-1090` is read-modify-write), so both can apply.
- Also `verifyStripeSignature` (`server.ts:155-166`) validates the `t=` format but **never checks timestamp age**, so a captured signed body is replayable indefinitely.
- Expected: each event id applied at most once, with a durable per-event marker/set. Actual: quota/tier/credits can be reapplied.

### F2 — HIGH, confirmed: search is applied after pagination, so it cannot find most records
`server/teable.ts:1156-1195`: rows are sliced by `skip/skip+limit` (`:1163`, `:1176`, `:1183`) and only then filtered by `q` against `lead_id`/`dedupe_hash` (`:1186-1192`). `server.ts:982-998` then filters the *already-paged* hydrated rows by title/company/location/ai_analysis. `src/components/VaultPanels.tsx:402-416` advertises "Search saved RFPs/leads" and uses `res.total` for page count (`:323`, `:331`).
- Reproduction: 100 saved leads, match at position 25, page 1/limit 20. Teable-side pre-filter sees no `lead_id`/hash match; server-side title filter sees only the first 20; UI reports 0 results and still shows 5 pages because `total` is unfiltered.
- Expected: search across the workspace with a matching total. Actual: search only works inside the current 20-row window. This directly defeats B5 for "thousands of records".

### F3 — HIGH, plausible/unverified external contract: Teable saved-lead queries use guessed filter keys and an unproven `total` field
`server/teable.ts:1169-1178`, `:1198-1208`, `:1214-1232`, `:1288-1305`. Filters are built as `{"field":"user_id","operator":"is","value":...}` (no `and` wrapper in the count/list cases) and `deleteSavedLead` filters on `{"field":"id", ...}` even though `id` is the record id, not a field. The code itself concedes the unsupported filter at `:1299-1304`.
- `getTeableConfig` (`server/teable.ts:47-64`) and `isTeableConnected` (`:67-69`) ignore the saved-leads table; `savedLeadsTeableConfig` (`:1119-1122`) returns null when it is absent. Docs claim local fallback (`.env.example:15-16`, `COMMANDS.md:18-19`), but there is no fail-fast: health still reports `storage: 'teable'` (`server.ts:274-281`) while saved rows go to `.signaldesk-data.json` (`server/teable.ts:35`, `:1180-1184`, `:1274-1278`) and `saved_leads_count/limit` are written to Teable (`:1280-1283`). Split-brain state after any partial env config.
- `countSavedLeadsForUser` calls `take=1` and trusts `res.total` (`:1204-1208`); no other code in the repo uses `res.total`. If Teable omits `total`, the fallback is 1 -> every user hits the cap after one save. If the filter key is ignored, the count is global -> every user hits the cap. `getSavedLeadByUserAndLead` (`:1214-1237`) returning an arbitrary first row would make `createSavedLead` (`:1246-1247`) hand user A a row owned by user B, leaking `user_id`/`lead_id` in the 201 response (`server.ts:1043-1048`).
- Status: **unverified** against a live Teable instance; documentation fetches failed (`webfetch` 404 / transport error, see Commands). The internal inconsistency at `:1299` and the unproven `total` dependency are enough to block PASS.

### F4 — MEDIUM, confirmed: cap check is TOCTOU and local writes are non-atomic
`server/teable.ts:1246-1283`: `getSavedLeadByUserAndLead` -> `countSavedLeadsForUser` -> insert -> `updateUser({saved_leads_count: count + 1})`; no transaction or conditional write. `readLocalDb`/`writeLocalDb` (`server/teable.ts:414-449`) are full-file read/write with no locking. Two concurrent POSTs at count 199 both pass `:1250` and both insert (201 rows under a 200 cap); concurrent writes can also lose a row entirely. `POST /api/saved-leads` additionally returns HTTP 201 with `saved: true` even when `createSavedLead` short-circuits on an existing duplicate (`server/teable.ts:1247`, `server.ts:1043-1048`).

### F5 — MEDIUM, confirmed: missing Stripe webhook secret is a silent tax-state failure
`server.ts:78-84` returns 400 for every webhook when `STRIPE_WEBHOOK_SECRET` is unset, but `/api/health` reports `stripeConfigured` from `STRIPE_SECRET_KEY` only (`server.ts:274-281`), and checkout still goes live (`:1153-1186`). Result: users can pay while tier/quota/`saved_leads_limit` never sync. `.env.example:22-27` lists both secrets without warning that one alone is incoherent.

### F6 — MEDIUM, confirmed: avatar validation does not enforce "compressed WebP" or https
`server.ts:864-892` truncates `avatar_webp_url` with `.slice(0, 400000)` instead of rejecting oversize input, then `server.ts:928-934` validates via `isSafeLogoUrl`. `server/auth.ts:270-286` accepts `http:` (through `isSafeHttpUrl` at `:274`) and accepts `data:image/png`/`jpeg`, not just WebP. Probe output: `{"http":true,"dataPng":true,"dataWebpJunk":true,"js":false}` — arbitrary base64 with a WebP MIME prefix is accepted; bytes are never decoded or magic-checked. `src/lib/image.ts:23` uses `canvas.toDataURL('image/webp')`, which browsers may silently fall back to PNG, and the UI field is `type="url"` with a `https://` placeholder (`src/components/VaultPanels.tsx:208-214`), contradicting the server contract.
- Expected: reject non-WebP data URLs, non-https URLs, and oversize payloads. Actual: silent truncation + permissive MIME/http acceptance.

### F7 — MEDIUM, confirmed: pagination bounds only clamp `limit`, not `page`
`server.ts:976-977` clamps `limit` to 1..100 but `page` is `Math.max(1, Math.floor(Number(req.query.page) || 1))`; `server/teable.ts:1160-1163` computes `skip = (page-1)*limit`. Probe with `page=1e400` produced `page=Infinity`, `skip=Infinity` (JSON printed `null`), yielding `?skip=Infinity` to Teable and a 500 carrying raw upstream text via `getErrorStatusAndMessage` (`server.ts:112-136`, `server/teable.ts:464-467`). UI hardcodes `limit: 20` and `pages = ceil(total/20)` (`src/components/VaultPanels.tsx:322-323`, `:329`), so any other `limit` desynchronises the UI.

### F8 — MEDIUM, confirmed: digest/ingest dedupe has a 200-row blind spot and counts duplicates outside the window
`server/teable.ts:656-662` fetches `take=200` with no sort. `server.ts:1369-1382` dedupes that truncated set *before* applying the 24-hour cutoff (`:1383-1384`), so with >200 leads (or arbitrary Teable order) a newly ingested duplicate can mask a current lead or be masked by an old one. `duplicates_suppressed` counts all history, not the 24h window, while the report line (`server.ts:1397`) does not say so. Ingest dedupe relies on the same 200-row lookups (`server.ts:1327-1328` -> `server/teable.ts:683-693`), and its check-then-create is itself racy (`:1327` vs `:1339`). The hash used is just the fingerprint (`server.ts:1326`), so this is "dedupe_hash checks" in name more than a new identity model.

### F9 — MEDIUM, confirmed: Solo PDF quota idempotency has a concurrent TOCTOU
`server.ts:735-822`: quota availability is read from `auth.user.proposals_remaining` (session snapshot) and only decremented with another read-modify-write (`server/teable.ts:1051-1099`) after AI generation. Two concurrent requests with 1 remaining both pass `:775` and both charge; `incrementLeadPitchCount`/`createProposal` happen before the decrement (`:798-821`), so a crash leaves a generated proposal with no charge. `completedProposalRequests` (`server.ts:638`, `:811-816`) is an unbounded in-memory Map with no TTL/eviction (memory growth). This is adjacent to, not a fix for, B4/B5's "idempotent Solo PDF quota".

### F10 — LOW/MEDIUM, plausible: locked-lead redaction is heuristic and may leave company fragments
`server/teable.ts:579-600` replaces the exact company string and, only when there are ≥2 "core words" after filtering legal suffixes, the first two words. Example: company `Acme Corp` yields one core word (`corp` filtered), so only the exact phrase `Acme Corp` is removed; bare `Acme` in `title`/`ai_analysis` survives via `:637`, `:646`. Saved-lead hydration does call `sanitizeLeadForViewer` (`server.ts:982-988`) before returning, so there is no confirmed raw-field leak (`company`, `source_url`, `raw_text`, `requirements`, `gap_signals` are cleared at `server/teable.ts:638-642`), but the "strictly server-side redaction" claim relies on a regex that can be incomplete. `requirements_count` is intentionally a number only (`:647`).

### F11 — LOW, context: an expiry archive sweeper still exists
`POST /api/admin/leads/sweep-expired` (`server.ts:600-613`) calls `sweepExpiredLeads` (`server/teable.ts:776-793`) and is wired to an Admin button (`src/pages/AdminPage.tsx:243-247`, `src/lib/api.ts:152-159`). It is admin-triggered, not on ingest/cron, and is documented as pre-existing (`PROJECT_MANIFEST.md:11,30`; `SYSTEM_PROTOCOL.md:30` says "No expiry sweeper runs on ingest or cron"). Given "NO expiry archiving/sweepers", flag this as a scope ambiguity for the release gate, not a proven new regression. Without git history, whether it was touched cannot be established (`git rev-parse` exit 1).

## Ripple / omission check

- Opened this session: `server.ts`, `server/teable.ts`, `server/auth.ts`, `server/gemini.ts`, `src/lib/types.ts`, `src/lib/api.ts`, `src/lib/image.ts`, `src/components/VaultPanels.tsx`, `src/pages/LeadDetailPage.tsx` (save handler), `src/pages/ProfilePage.tsx` (tabs/panels), `package.json`, `.env.example`, `SYSTEM_PROTOCOL.md`, `COMMANDS.md`, `PROJECT_MANIFEST.md` (via grep), `.verification/ledger.md`, `.verification/changed-files.md`.
- Not verified: any live Teable response shape (`total`, filter syntax, PATCH semantics), any live Stripe webhook delivery, `npm run build` (not run to avoid writing `dist/`), and runtime HTTP behaviour (no server started). These are `unverified`, not "passing".
- Ledger claim vs code: B1/B3/B4/B5/U1-U5 have corresponding code, but B4 ("idempotent") and B5 ("thousands of records stay fast") are contradicted by F1 and F2/F3 respectively; B2 dedupe is implemented but bounded by F8.

## Five blind-spot questions

1. What happens when `TEABLE_API_TOKEN` plus four table IDs are set but `TEABLE_TABLE_SAVED_LEADS_ID` is blank? (F3: silent split-brain; health lies.)
2. Does Teable actually return `total` for `?take=1&filter=...`, and does it accept `field` instead of `fieldName`? (F3: if not, global cap or global count.)
3. Can Stripe redeliver an older event id after a newer one has advanced `last_quota_reset_event`? (F1: yes by design of retries; credits/quota get reapplied.)
4. Does anyone search beyond page 1, or save two leads concurrently at 199/200? (F2/F4: both fail.)
5. What renders an avatar saved as `http://...` or a 399,999-char "WebP" base64 blob? (F6: server accepts it; client preview may be broken or oversized.)

## Smallest targeted corrections/tests needed (no rewrite)

1. Add a durable `processed_stripe_events` marker (or per-user set) checked+written atomically for **all three** event types; enforce a 5-minute `t=` tolerance; add two replay tests and one out-of-order test for lead-pack + invoice.
2. Move search into the data layer (Teable filter or server-side hydrated query) *before* slicing; return a filtered `total`; test a match at row 25 of 100.
3. Verify Teable filter syntax/`total` against the real API; if unverifiable, fail fast when saved-leads table is missing instead of falling back to local JSON; add a cross-user delete/save test.
4. Wrap cap check + insert in a conditional/locked write; reject on duplicate with 200/409 rather than reporting `saved: true`; add a two-concurrent-POST test at cap-1.
5. Restrict avatar to `https:` or validated WebP bytes with a hard size reject; clamp `page` to a finite max; add unit probes for those two inputs.

VERDICT: REJECT

Top 3 gaps:
1. F1 — Stripe webhook replay/non-idempotency on `checkout.session.completed` and the shared `last_quota_reset_event` marker (`server.ts:224-267`, `server/teable.ts:1084`).
2. F3 — Teable saved-lead filter/`total` contract unverified with global-count/split-brain failure modes (`server/teable.ts:1119-1122`, `:1169-1208`, `:1288-1305`).
3. F2 — search applied after pagination, so "paginated/searchable saved leads" fails for any match outside page 1 (`server/teable.ts:1186-1192`, `server.ts:990-998`).

Commands run (all from project root `F:\Mike d drive\Mike Webs\mAIstermind.com\projects\signaldesk 17dec26\signaldesk-pwa`):
1. `git rev-parse --is-inside-work-tree` -> exit 1 (`fatal: not a git repository (or any of the parent directories): .git`).
2. `Get-ChildItem -Path 'F:\Mike d drive\Mike Webs\mAIstermind.com\projects\signaldesk 17dec26\signaldesk-pwa' -File -Recurse -Include *.ts,*.tsx,*.md,*.json,*.example | Where-Object { $_.FullName -notmatch 'node_modules|dist' } | ForEach-Object { [PSCustomObject]@{ Lines = (Get-Content $_.FullName | Measure-Object -Line).Lines; Path = $_.FullName.Replace('F:\Mike d drive\Mike Webs\mAIstermind.com\projects\signaldesk 17dec26\signaldesk-pwa\','') } } | Sort-Object Path | Format-Table -AutoSize` -> exit 0 (inventory; `server.ts` 1495 counted lines, `server/teable.ts` 1455, `src/components/VaultPanels.tsx` 454).
3. `npm run lint` -> exit 0 (no diagnostics). Repeated as `npm run lint; Write-Output "EXIT=$LASTEXITCODE"` -> `EXIT=0`.
4. `npx tsx -e "import { isSafeLogoUrl } from './server/auth'; console.log(JSON.stringify({http:isSafeLogoUrl('http://evil.example/a.png'), dataPng:isSafeLogoUrl('data:image/png;base64,AAAA'), dataWebpJunk:isSafeLogoUrl('data:image/webp;base64,'+'A'.repeat(100)), js:isSafeLogoUrl('javascript:alert(1)')}))"` -> exit 0, output `{"http":true,"dataPng":true,"dataWebpJunk":true,"js":false}`.
5. `node -e "const p=Math.max(1,Math.floor(Number('1e400')||1)); console.log(JSON.stringify({page:p,skip:(p-1)*20}))"` -> exit 0, output `{"page":null,"skip":null}` (`Infinity` serialised as `null`).
6. `webfetch GET https://help.teable.io/api/record/query-records` -> 404 at `https://help.teable.ai/...`; `webfetch GET https://developer.teable.ai/api/record/query-records` -> transport error; `webfetch GET https://help.teable.ai/api/table/record/query-records` -> 404. External Teable contract therefore `unverified`.
7. Read/grep tool calls (no shell exit status): `read` on the files listed in "Ripple / omission check"; `grep` patterns `app\.(get|post|put|patch|delete|use)\(|express\.(json|raw|urlencoded)|verifyStripeSignature|handleStripeWebhookEvent|last_quota_reset_event|STRIPE_WEBHOOK_SECRET` in `server.ts`; `SavedLeadCapError|createSavedLead|countSavedLeadsForUser|listSavedLeadsForUser|deleteSavedLead|findLeadByDedupeHash|getBillingUserState|findUserByStripeCustomerId|redactIdentifyingDetails|sanitizeLeadForViewer|last_quota_reset_event|dedupe_hash|saved_leads_limit|bid_vault` in `server/teable.ts`; `sweepExpiredLeads|sweep-expired|expired` across project (excluding `node_modules` for findings); `res\.total|\.total\b` in `server/teable.ts` (only 2 hits, both new saved-lead code).

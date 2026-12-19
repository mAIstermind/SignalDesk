# Agent 05 — Test & Verification Audit

Scope: independent re-run of claimed checks against the current project tree at
`F:\Mike d drive\Mike Webs\mAIstermind.com\projects\signaldesk 17dec26\signaldesk-pwa`.
No git work tree exists (`.verification/changed-files.md` confirms `git rev-parse` failed), so there is no diff to inspect. I did not read any other reviewer report. I did not modify source, config, docs, or tests; this file is the only repository write.

## Executive finding

The implementer's two headline commands reproduce: `npm run lint` and `npm run build` both exit 0 on the current tree, including the final digest-dedupe state. The HTTP smoke claims also reproduce: `/api/health` 200, unauthenticated `/api/saved-leads` 401, and bad webhook signature 400 both with and without `STRIPE_WEBHOOK_SECRET`.

Those checks are compile/boot/guard checks, not behavioral verification. There is no test script (`package.json:6-13`), no source test files, no fixtures, no mocks, and no assertions covering any ledger requirement U1-U5 or B1-B6. `npm test` exits 1 with `Missing script: "test"`. I additionally verified a *valid HMAC no-op event* returns 200, but that only proves signature parsing/verification, not tier sync, quota reset, `saved_leads_limit` sync, or lead-pack idempotency.

Verdict basis: no confirmed functional defect, but material integration boundaries remain untested. Per the change-verification rules, a passing build cannot be converted into proof of behavior.

## Observed vs inferred

- **Observed (ran this session):** lint, build, `npm test` failure, production-mode server boot twice, health, four unauthenticated route guards, webhook bad-signature paths (2 variants), webhook valid-signature no-op path, process cleanup, port-free check.
- **Observed (read this session):** route/code locations cited below; absence of source tests; package scripts.
- **Inferred only:** what the untested code would do at runtime. No authenticated request, Teable write, Gemini call, Stripe tier event, cap breach, redaction scenario, purge scenario, dedupe scenario, pagination/search scenario, or UI interaction was exercised.

## Requirement / risk verification matrix

| Ledger ID / risk | Test or check run | What it proves | Result | Remaining gap |
|---|---|---|---|---|
| I1 — typecheck/build | `npm run lint`; `npm run build` on current tree | TypeScript compiles; Vite+PWA bundle emits `dist/sw.js` and `dist/workbox-63c18b4d.js` | **verified** (exit 0 / exit 0) | Compile success only. Would still pass if caps, dedupe, redaction, webhook handlers, or UI behavior were wrong. |
| Test-suite availability | `npm test`; glob for `*.{test,spec}.*` and `__tests__` under project | Confirms no runnable unit/integration suite in source; glob hits were only under `node_modules` | **failed / unavailable** (`npm test` exit 1, `Missing script: "test"`) | Zero regression assertions exist for any requirement. |
| Health + boot | `curl /api/health` (no secret and with secret) | Server starts in production mode and route is registered | **verified** (200 both runs) | Does not prove storage/Tier/Stripe/Gemini wiring. I set no `TEABLE_*`, `STRIPE_SECRET_KEY`, `GEMINI_API_KEY`, or `RESEND_API_KEY` for these runs. |
| Auth guards on new/changed routes | Unauth `GET /api/saved-leads`, `POST /api/bid-vault/purge`, `GET /api/cron/daily-report`, `POST /api/ingest` | Anonymous callers are rejected before reaching business logic | **verified** (401 for all four) | Only negative-unauth path. Authenticated behavior, role scoping, and data effects untested. |
| B4 — webhook signature guard | Bad signature without secret; bad signature with secret; valid HMAC no-op event (`type: noop.event`) | Raw-body route ordering (`server.ts:73-99`), `verifyStripeSignature` (`server.ts:155-166`), 400/200 response paths | **verified** for guard only (400, 400, 200) | `handleStripeWebhookEvent` (`server.ts:208-267`) not exercised for any real event. `checkout.session.completed`, `invoice.payment_succeeded`, `customer.subscription.deleted`, Solo quota idempotency (`last_quota_reset_event`), `saved_leads_limit`, and lead-pack credit paths are **unverified**. |
| U1 — Optional Bid Vault tab/fields/WebP | Read `src/components/VaultPanels.tsx:27-309`, `src/lib/image.ts`, `src/pages/ProfilePage.tsx`; typecheck/build | Static implementation exists and compiles | **unverified** by test | No render/interaction test; no WebP upload/compression assertion; no persistence assertion for `bid_vault`. |
| U2 — exact warning string | Read `src/components/VaultPanels.tsx:24-25,96-104` | Warning constant and amber banner exist in source | **unverified** by test | No DOM assertion that the exact string renders in the Settings tab. |
| U3 — confirmed purge preserving billing/tier/quota | Read `src/components/VaultPanels.tsx:64-78,271-307`, `server.ts:1085-1101` | Source shows confirm UI and a purge that PATCHes only `bid_vault: emptyBidVault()` | **unverified** by test | No test proves tier/quota/`saved_leads_count`/billing fields are unchanged after purge, nor that cancel path avoids the call. |
| U4 / B5 / B6 — live meter, Remove, pagination/search, slot recount | Read `src/components/VaultPanels.tsx:312-484`, `src/lib/api.ts:217-257`, `server.ts:969-1081`, `server/teable.ts:1156-1320`; typecheck/build | Source wiring exists and compiles; `SavedLeadCapError` message at `server/teable.ts:1105-1117`; caps at `src/lib/types.ts:18-26` | **unverified** by test | No authenticated GET/POST/DELETE test. 200/20,000 meter values, search semantics, page/skip behavior, 409 prompt, and immediate recount are untested. |
| U5 — opt-in vault auto-population + redaction/quota guards | Read `src/components/VaultPanels.tsx:116-129`, `server.ts:674-833`, `server/gemini.ts:299-337`; typecheck/build | Source shows toggle and conditional vault pass at `server.ts:789-796`; guard/quota code at `server.ts:697-780` | **unverified** by test | No proposal-generation test. No proof that toggle-off omits vault, toggle-on injects it, locked leads stay blocked, or duplicate PDF quota remains idempotent. |
| B1 — server-side caps with 409/422 prompt | Read `server.ts:1036-1062`, `server/teable.ts:1240-1285`; no runtime cap test | 409 mapping code exists | **unverified** by test | Solo 200th/201st and Agency 20,000th/20,001st boundaries never executed; no 409 payload assertion (`code: SAVED_LEADS_CAP_REACHED`, `count`, `limit`). |
| B2 — `dedupe_hash` on ingest and digest | Read `server.ts:1282-1362` and `server.ts:1364-1439`; typecheck/build | Static dedupe logic compiles. No expiry sweep observed in source | **unverified** by test | No second-ingest duplicate response, no `duplicates_suppressed` assertion, no proof legacy `fingerprint` fallback works, no proof no expiry archiving occurs. |
| B3 — locked-lead redaction | Read `server/teable.ts:579-650`; saved-leads GET re-sanitizes at `server.ts:985` | Static server-side redaction path exists | **unverified** by test | No contract test asserting unauthorized clients never receive company names, URLs, raw text, or requirements. |
| I2 — governance docs | Not re-audited by this agent | Out of scope for test audit | **unverified** by this agent | Another reviewer owns docs; I make no claim. |

## Falsification reasoning

1. **Lint/build would not catch requirement regressions.** If `SAVED_LEADS_LIMITS.Solo` were changed from 200 to 2, if the digest `seenHashes` dedupe were removed, or if the purge PATCH included a billing field, TypeScript and Vite would still exit 0. Therefore the green checks do not falsify the implementation claim.
2. **Webhook smoke checks would not catch handler regressions.** Both bad-signature variants and the valid `noop.event` request pass even if `handleStripeWebhookEvent` were a no-op for all three required event types. They prove only the signature gate (`server.ts:73-97,155-166`), not tier/quota/limit sync (`server.ts:208-267`).
3. **No test exists to revert against.** Because no source test files or test script exist, the agent-05 "revert the fix and see the test fail" check cannot be performed; that absence is itself the primary finding.

## Smallest missing regression tests proposed

These are the minimum I would add before any behavior claim can be trusted. Each should run against the local-store fallback first, then be replayed against Teable when credentials exist.

1. **Saved-lead cap + delete boundary (B1/B6).** Unit/integration test around `createSavedLead` (`server/teable.ts:1240-1285`) and `deleteSavedLead` (`server/teable.ts:1287-1320`): seed 199/200 Solo rows, assert 200th save succeeds, 201st throws `SavedLeadCapError(200,200)`; repeat with 19,999/20,000 Agency; delete one and assert re-save succeeds and `saved_leads_count` decrements.
2. **HTTP producer/consumer contract (B1/B3/B5/B6 — required downstream-break test).** With an authenticated request, assert `GET /api/saved-leads` returns `{items,total,count,page,limit,saved_leads_limit}` exactly as `SavedLeadsResponse` expects (`src/lib/api.ts:217-224`), that `VaultPanels.tsx:322,386` renders the returned cap rather than its `200` fallback, that a 201st Solo POST returns 409 with `code: SAVED_LEADS_CAP_REACHED`, that `?page=2&limit=20&q=...` reaches `listSavedLeadsForUser` (`server/teable.ts:1156-1196`), and that DELETE returns the fresh count. Renaming or dropping `saved_leads_limit` should fail this test; today the UI silently falls back to 200 for Agency, which would hide the 20,000 cap.
3. **Stripe happy-path + idempotency (B4).** Send correctly signed `checkout.session.completed`, `invoice.payment_succeeded` twice with the same event id, and `customer.subscription.deleted` events; assert tier, `proposals_remaining`, `saved_leads_limit`, `last_quota_reset_event`, and lead-pack credit behavior in `handleStripeWebhookEvent` (`server.ts:208-267`).
4. **Ingest/digest dedupe (B2).** POST the same normalized lead twice to `/api/ingest` (`server.ts:1282-1362`): first 201 with `dedupe_hash`, second 200 `duplicate: true`. Then call the digest path (`server.ts:1364-1439`) and assert `duplicates_suppressed >= 1`, the digest line contains the count, and no expiry/archive mutation occurs.
5. **Redaction + proposal auto-populate guard (B3/U5).** Contract test that `sanitizeLeadForViewer` (`server/teable.ts:609-650`) output is what reaches the browser for a locked lead, that `/api/proposals/generate` rejects locked leads before Gemini (`server.ts:697-716`), and that `generateDualModeProposal` receives a non-null `bidVault` only when `auto_populate_proposals` is true (`server.ts:789-796`, `server/gemini.ts:328-337`). Include a duplicate-PDF idempotent retry asserting `quota_charged: false`.
6. **Bid Vault purge preservation (U2/U3).** Seed user with tier `Solo`, `proposals_remaining: 7`, `saved_leads_count: 3`, `saved_leads_limit: 200`, non-empty `bid_vault`; POST `/api/bid-vault/purge` (`server.ts:1085-1101`) and assert only `bid_vault` is emptied. Pair with a DOM assertion for the exact warning at `src/components/VaultPanels.tsx:24-25`.

## Webhook signature test note

My first valid-signature attempt returned 400 because PowerShell/native `curl.exe` quote handling changed the JSON body after I signed it. I did not treat that as a product failure. The corrected test wrote the exact body bytes to a temp file and signed those bytes; it returned `{"received":true}` with status 200. Both commands and outputs are listed below.

## Process cleanup

- Started PID 7552 (no-secret server) and PID 15532 (secret server), both via `node --import tsx server.ts`.
- Killed both with `taskkill /PID ... /F`; both taskkill commands exited 0.
- Final `Get-CimInstance ... -like '*server.ts*'` returned no rows.
- Final port check returned `PORT_3000_FREE=True`.
- Temporary stdout/stderr logs under `%TEMP%` were empty except the single startup line; no server error output was observed.

VERDICT: NEEDS REFINEMENT

Top 3 gaps:
1. No test script, no source tests, and no assertions for U1-U5 or B1-B6; lint/build and narrow curls cannot prove behavior.
2. Stripe happy path, Solo quota-reset idempotency, tier sync, lead-pack credits, and `saved_leads_limit` updates are entirely unexercised; the valid-signature test used a `noop.event` only.
3. Core saved-vault behavior (200/20,000 cap 409 prompt, redaction, pagination/search, purge preservation, dedupe, and auto-populate) has zero runtime/HTTP coverage; especially the producer/consumer contract for `saved_leads_limit` between `server.ts:1006` and `VaultPanels.tsx:322,386`.

Commands run:
```powershell
# Orientation / no native exit code emitted (PowerShell cmdlets)
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Select-Object ProcessId,CommandLine
# Output: 4 node.exe processes for opencode-config/teable-mcp only.

Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | ForEach-Object { "PID=$($_.ProcessId) CMD=$($_.CommandLine)" }
# Output: PIDs 9200/11440/11468/2740, all opencode-config/teable-mcp; no target server/build process.
```

```powershell
npm run lint; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# EXIT_CODE=0
```

```powershell
npm test; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# npm error Missing script: "test"
# EXIT_CODE=1
```

```powershell
npm run build; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# Ran in background shell sh_28adc9d00001RO7lPkgmWZ4Ka8.
# ✓ 1696 modules transformed; ✓ built in 2.82s; dist/sw.js and dist/workbox-63c18b4d.js generated.
# Warnings: vite.config.ts:111 __dirname unsupported by configLoader 'native'; chunk >500 kB.
# EXIT_CODE=0
```

```powershell
node --import tsx -e "console.log('tsx-import-ok')"; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# tsx-import-ok
# EXIT_CODE=0
```

```powershell
Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue | Select-Object LocalAddress,LocalPort,State,OwningProcess
# No output; shell exit status 1 (no connection found).
```

```powershell
$env:NODE_ENV='production'; $env:STRIPE_WEBHOOK_SECRET=''; $p = Start-Process -FilePath 'node' -ArgumentList @('--import','tsx','server.ts') -PassThru -RedirectStandardOutput "$env:TEMP\signaldesk-05-no-secret.out" -RedirectStandardError "$env:TEMP\signaldesk-05-no-secret.err"; Write-Output ("SERVER_PID=" + $p.Id)
# SERVER_PID=7552; PowerShell cmdlet, no native exit code emitted.
```

```powershell
curl.exe -sS --retry 25 --retry-delay 1 --retry-connrefused -o NUL -w "health_status=%{http_code}`n" http://127.0.0.1:3000/api/health; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# health_status=200; EXIT_CODE=0
```

```powershell
curl.exe -sS -w "`nstatus=%{http_code}`n" http://127.0.0.1:3000/api/saved-leads; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# {"error":"Sign in to view your Saved Vault."}
# status=401; EXIT_CODE=0
```

```powershell
curl.exe -sS -X POST -H "Content-Type: application/json" -H "Stripe-Signature: t=1,v1=deadbeef" --data "{}" -w "`nstatus=%{http_code}`n" http://127.0.0.1:3000/api/stripe/webhook; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# {"error":"Invalid webhook request."}
# status=400; EXIT_CODE=0
```

```powershell
curl.exe -sS -X POST -w "`nstatus=%{http_code}`n" http://127.0.0.1:3000/api/bid-vault/purge; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# {"error":"Sign in to clear your Bid Vault."}
# status=401; EXIT_CODE=0
```

```powershell
curl.exe -sS -w "`nstatus=%{http_code}`n" http://127.0.0.1:3000/api/cron/daily-report; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# {"error":"Unauthorized."}
# status=401; EXIT_CODE=0
```

```powershell
curl.exe -sS -X POST -H "Content-Type: application/json" --data "{}" -w "`nstatus=%{http_code}`n" http://127.0.0.1:3000/api/ingest; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# {"error":"Unauthorized. Provide a valid CRON_SECRET or Admin session."}
# status=401; EXIT_CODE=0
```

```powershell
taskkill /PID 7552 /F; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# SUCCESS: The process with PID 7552 has been terminated.
# EXIT_CODE=0
```

```powershell
$env:NODE_ENV='production'; $env:STRIPE_WEBHOOK_SECRET='whsec_test_local'; $p = Start-Process -FilePath 'node' -ArgumentList @('--import','tsx','server.ts') -PassThru -RedirectStandardOutput "$env:TEMP\signaldesk-05-secret.out" -RedirectStandardError "$env:TEMP\signaldesk-05-secret.err"; Write-Output ("SERVER_PID=" + $p.Id)
# SERVER_PID=15532; PowerShell cmdlet, no native exit code emitted.
```

```powershell
curl.exe -sS --retry 25 --retry-delay 1 --retry-connrefused -o NUL -w "health_status=%{http_code}`n" http://127.0.0.1:3000/api/health; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# health_status=200; EXIT_CODE=0
```

```powershell
curl.exe -sS -X POST -H "Content-Type: application/json" -H "Stripe-Signature: t=1,v1=deadbeef" --data "{}" -w "`nstatus=%{http_code}`n" http://127.0.0.1:3000/api/stripe/webhook; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# {"error":"Invalid Stripe signature."}
# status=400; EXIT_CODE=0
```

```powershell
$ts = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds(); $body = '{"id":"evt_noop_05","type":"noop.event","data":{"object":{}}}'; $h = [System.Security.Cryptography.HMACSHA256]::new([Text.Encoding]::UTF8.GetBytes('whsec_test_local')); $sig = ([BitConverter]::ToString($h.ComputeHash([Text.Encoding]::UTF8.GetBytes("$ts" + "." + $body)))).Replace('-','').ToLowerInvariant(); curl.exe -sS -X POST -H "Content-Type: application/json" -H "Stripe-Signature: t=$ts,v1=$sig" --data $body -w "`nstatus=%{http_code}`n" http://127.0.0.1:3000/api/stripe/webhook; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# {"error":"Invalid Stripe signature."}
# status=400; EXIT_CODE=0
# Harness artifact: native curl.exe/PowerShell quote handling changed the body after signing. Superseded by the next command.
```

```powershell
$body = '{"id":"evt_noop_05","type":"noop.event","data":{"object":{}}}'; $path = Join-Path $env:TEMP 'signaldesk-05-webhook.json'; [IO.File]::WriteAllText($path, $body, [Text.UTF8Encoding]::new($false)); $ts = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds(); $h = [System.Security.Cryptography.HMACSHA256]::new([Text.Encoding]::UTF8.GetBytes('whsec_test_local')); $sig = ([BitConverter]::ToString($h.ComputeHash([Text.Encoding]::UTF8.GetBytes("$ts" + "." + $body)))).Replace('-','').ToLowerInvariant(); curl.exe -sS -X POST -H "Content-Type: application/json" -H "Stripe-Signature: t=$ts,v1=$sig" --data-binary "@$path" -w "`nstatus=%{http_code}`n" http://127.0.0.1:3000/api/stripe/webhook; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# {"received":true}
# status=200; EXIT_CODE=0
```

```powershell
taskkill /PID 15532 /F; Write-Output ("EXIT_CODE=" + $LASTEXITCODE)
# SUCCESS: The process with PID 15532 has been terminated.
# EXIT_CODE=0
```

```powershell
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.CommandLine -like '*server.ts*' } | ForEach-Object { "PID=$($_.ProcessId) CMD=$($_.CommandLine)" }
# No output; no target server process remains (PowerShell cmdlet, no native exit code emitted).
```

```powershell
if (Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue) { Write-Output "PORT_3000_BUSY=True" } else { Write-Output "PORT_3000_FREE=True" }
# PORT_3000_FREE=True
```

# Reviewer 06 — Product Pragmatist / Regression

Role: independent adversarial review of the implementation claim. I did **not** read any other reviewer report, and did not modify source/config/docs/tests. The implementation report and `changed-files.md` were treated as claims only; every finding below comes from files I opened or commands I ran this session.

No git work tree exists (`git rev-parse --is-inside-work-tree` -> exit 128), so no diff was available. I inspected the repository directly.

Status vocabulary: `verified` = opened file / ran command this session; `failed` = deterministic behaviour contradiction observed in code; `unverified` = no live credential or runtime exercise available.

---

## 1. Positive observations (observed, this session)

| Ledger ID | Observation | Evidence |
|---|---|---|
| U2 | Warning string is byte-for-byte the requested wording, including the em dash, and is rendered in an amber banner at the top of the Bid Vault panel. | `src/components/VaultPanels.tsx:24-25` (`const WARNING`), rendered at `:99` |
| U3 | Purge is two-step (button -> inline confirm -> action) and the server patch touches only `bid_vault`. Teable `updateUser` merges existing record before writing, so tier/quota/customer fields are preserved; local fallback merges likewise. | `VaultPanels.tsx:276-305`, `server.ts:1085-1101`, `server/teable.ts:1057-1090`, `:1093-1098` |
| U4 | Live meter uses server-provided `count`/`limit` with `toLocaleString()`; one-click `Remove` present; delete recounts immediately. | `VaultPanels.tsx:322,351-364,385-399,445-453`; `server.ts:1000-1007,1064-1076`; `server/teable.ts:1317-1319` |
| B1 | Cap is enforced server-side with 409 + `SAVED_LEADS_CAP_REACHED`, and the error text explicitly says to delete older saved RFPs/leads. | `server/teable.ts:1105-1116,1249-1252`; `server.ts:1036-1057` |
| B5 (partial) | Pagination is implemented with `take/skip` (Teable) and slice (local), clamped to 1..100; Prev/Next UI present. | `server/teable.ts:1156-1184`; `server.ts:976-980`; `VaultPanels.tsx:323,459-481` |
| B3 | Saved-leads GET re-sanitizes each hydrated lead via `sanitizeLeadForViewer`; locked-lead generation guard still precedes all AI work. Redaction helpers unchanged. | `server.ts:982-987`, `:697-716`; `server/teable.ts:579-649` |
| U5 | Vault is passed to Gemini only when `auto_populate_proposals` is true; raw lead is used only after the visibility guard; idempotency/quota block untouched. | `server.ts:789-796`, `:718-780`; `server/gemini.ts:328-339` |
| B4 | Raw-body webhook registered before `express.json`; HMAC-SHA256 over `timestamp.raw`; three event types update tier/limit/quota; `last_quota_reset_event` stripped from client response. | `server.ts:73-99,155-166,208-267`; `server/teable.ts:115-116` |
| I1 | `npm run lint` exit 0; `npm run build` exit 0 (1696 modules, `dist/sw.js` generated). Warnings only (`__dirname`, >500 kB chunk). | Command output below |
| Warning/purge wording | Purge confirm text explicitly states billing/tier/quota preserved, matching the server behaviour. | `VaultPanels.tsx:72,272-274,288` |

---

## 2. Findings (product / regression)

### F1 — Saved-lead search is effectively non-functional in both storage modes — `failed`

- **Who:** any Free/Solo/Agency user with saved leads who uses the new search box.
- **How hit:** type a title/company string (e.g. `yoga`, `acme`) and press Search.
- **What happens:** `listSavedLeadsForUser()` applies a pre-filter on **opaque** `lead_id` / `dedupe_hash` before hydration:
  `rows = rows.filter(r => r.lead_id.toLowerCase().includes(q) || r.dedupe_hash.toLowerCase().includes(q))`.
  The route's title/company/location filter only runs on rows that survive that pre-filter. Opaque ids/hashes never contain the user's search words, so `rows` becomes empty and the UI shows "No saved items found." even when a matching saved lead exists.
- Also: in Teable mode the pre-filter is applied **after** `take/skip`, and `total` remains the unfiltered user count, so the UI shows e.g. "Page 1 of 62" with zero matches.
- **Impact:** high — this is one half of requested requirement B5 ("pagination/search for thousands of saved leads"). Pagination works; search does not. With a 20,000-item Agency vault, manual page-by-page scanning is the only fallback.
- **Likelihood:** certain (deterministic code path; no live credential needed to see it).
- **Evidence:** `server/teable.ts:1186-1193` (pre-filter), `server.ts:978-998` (hydration + second filter), `VaultPanels.tsx:366-370,402-416,421-428`.
- **Status:** `failed` (code path observed; runtime not exercised because no Teable credentials — behaviour inferred with certainty from the deterministic filter).
- **Recommendation:** **revise** — remove the opaque-id/hash pre-filter; apply full-text matching to hydrated leads and paginate *after* filtering (or push the filter into Teable with a joined title field), returning a filtered `total`.

### F2 — Unsaved Agency Profile edits are silently discarded when entering the Saved Vault tab — `failed`

- **Who:** existing users editing the long Agency Profile form (name, services, niches, budget, portfolio) who click "Saved Vault" before pressing Save.
- **How hit:** make unsaved edits on the Agency Profile tab -> click `Saved Vault` tab.
- **What happens:** `SavedVaultPanel` mounts and its effect calls `load(1,'')`, which calls `onUserUpdated({...user, saved_leads_count, saved_leads_limit})`. `App` replaces `user` with that new object. `ProfilePage`'s `useEffect(..., [user])` then re-initialises all nine profile fields from the server object, overwriting the in-progress edits. Returning to the Agency Profile tab shows the old values.
- The same reset fires on every `handleRemove` (which calls `load` again) and on `BidVaultPanel.handleSave`.
- **Impact:** medium/high silent data loss of user input; this is a regression to the pre-existing Agency Profile workflow introduced by the new child component's `onUserUpdated` call.
- **Likelihood:** high — the tab is adjacent to the form and the auto-load happens on every mount.
- **Evidence:** `src/components/VaultPanels.tsx:325-349` (`load` -> `onUserUpdated` at `:334-338`) -> `src/App.tsx:208` (`setUser`) -> `src/pages/ProfilePage.tsx:40-50` (reset effect) and `:214-240` (tabs).
- **Status:** `failed` (call chain observed across three files).
- **Recommendation:** **revise** — have Saved Vault refresh count/limit via a dedicated callback (or only update on explicit user action) and make `ProfilePage` reset its fields only on `user.id` change / successful save, not on every object identity change.

### F3 — Downgrade to Free leaves an over-cap Saved Vault with no bulk delete — `failed` (UX/tier behaviour)

- **Who:** Solo (up to 200) or Agency (up to 20,000) subscribers whose subscription is cancelled or downgraded.
- **How hit:** `customer.subscription.deleted` sets `saved_leads_limit` to 1 but never prunes `saved_leads_count` or saved rows.
- **What happens:** meter renders `200 / 1` or `1,240 / 1` (bar clamped to 100%, red), message "Vault nearly full — remove stale items", and every further save is blocked. The only recovery is one click per item (`Remove`); there is no bulk clear for saved leads.
- **Impact:** medium — effectively locks the downgraded user out of saving anything until they perform hundreds/thousands of manual clicks, with no explanation that a downgrade caused it.
- **Likelihood:** medium (every cancellation/downgrade).
- **Evidence:** `server.ts:214-220`; `src/lib/types.ts:18-22` (Free 1); `src/components/VaultPanels.tsx:372,385-400,445-453`; `server/teable.ts:1249-1252`.
- **Status:** `failed` for the UX claim; `unverified` for a live Stripe cancellation (no credentials).
- **Recommendation:** **revise** — keep over-cap reads but show an explicit "plan changed — N items over your new limit" message and add a confirmed bulk-remove for saved leads (this is deletion, not the forbidden archive workflow), or grandfather the count until the user triages.

### F4 — Requested `America/New_York` delivered as fixed `UTC-5` — `failed` vs request, `verified` as documented deferral

- **Who:** all users receiving the daily digest/push and admins reading the report.
- **How hit:** daily 06:00 schedule. During EDT (roughly March–November), fixed UTC-5 dispatch/date labelling is one hour later than `06:00 America/New_York`, and the report date can be labelled against a different local day near midnight.
- **Evidence:** `server.ts:139-143` (`getFixedUtcMinus5DateString`), `:1392`, `:1423`, `:1473`; `SYSTEM_PROTOCOL.md:30`; `COMMANDS.md:24`; `.env.example:18`; user-facing copy already standardised on `06:00 UTC-5` in `src/pages/LandingPage.tsx:64,395`, `src/pages/DailyHubPage.tsx:171,181,213-214,321`, `src/pages/AdminPage.tsx:924-927`. Deferral recorded in `.verification/ledger.md:8` and `.verification/changed-files.md:28`.
- **Impact:** low/medium — consistent with the rest of the product and with governance files, so keeping it is defensible, but the user's explicit wording was not delivered.
- **Likelihood:** certain during DST; zero during EST.
- **Status:** `verified` (both the delivered behaviour and the documented conflict).
- **Recommendation:** **keep** the fixed UTC-5 implementation (matches existing product copy and governance), but obtain explicit user sign-off before release; do not silently present it as `America/New_York`.

### F5 — "SOW drafts" is a label only; no SOW deliverable exists — `failed` as literal wording, `verified` as scope decision

- **Who:** users who enable the toggle expecting a distinct SOW draft.
- **How hit:** Settings > Bid Vault (Optional) -> "Auto-populate PDF proposals & SOW drafts".
- **What happens:** the only output types are `PDF Proposal | Outreach Script | Email Pitch` (`src/lib/types.ts:15`). "SOW" appears nowhere else in `src/` except the two label strings. The PDF proposal's `timeline_milestones` / `pricing_investment` / `requirement_coverage_matrix` sections are used as the SOW vehicle per conflict C3 (`.verification/ledger.md:9`).
- **Impact:** low — expectation mismatch, not a functional break; scope lock forbids a new proposal type.
- **Evidence:** `src/components/VaultPanels.tsx:101-102,126`; `src/lib/types.ts:15,172-183`; `src/lib/types.ts:197-202`; `.verification/ledger.md:9`.
- **Status:** `verified`.
- **Recommendation:** **revise** the copy to "PDF proposals (including SOW sections)" unless the user confirms a real SOW output type is wanted after scope unlock.

### F6 — "Archive" vs "Remove" — `verified` as user-facing match; internal doc drift only

- The original request's user-facing verb is "one-click **Remove**"; the button says `Remove` (`VaultPanels.tsx:452`) and the cap error says "Delete older saved RFPs/leads" (`server/teable.ts:1110-1111`). No new archive workflow was added to Saved Vault — the pre-existing admin expired-lead sweeper remains untouched (`src/pages/AdminPage.tsx:243-246`, `server.ts:600`, `src/lib/api.ts:152-159`).
- `SYSTEM_PROTOCOL.md:31` still says "return 409 with a delete/**archive** prompt", which implies an archive action that does not exist.
- **Recommendation:** **revise** the governance sentence to "delete prompt" so maintainers do not look for an archive path that was explicitly out of scope. No user-facing change needed.

### F7 — `updateUser` writes every user field on each patch (new webhook concurrency cost) — `verified` code, risk `unverified`

- The new Stripe webhook calls `updateUser` on checkout/invoice/cancel while `BidVaultPanel` and `SavedVaultPanel` also call it. In Teable mode `updateUser` reads the whole record and PATCHes all user fields, so two concurrent writers can clobber each other's `proposals_remaining`, `tier`, or `lead_pack_credits` (last write wins).
- **Evidence:** `server/teable.ts:1057-1090`; callers `server.ts:208-267`, `server.ts:894-965`, `server.ts:1085-1096`, `server/teable.ts:1280-1283,1317-1318`.
- **Impact:** medium operational risk after a billing event; duplicate/replayed `checkout.session.completed` also re-resets the plan quota (`server.ts:235-266` has no event-id guard, unlike `:225` and `:241`).
- **Status:** `verified` for the write pattern; `unverified` for an actual production collision.
- **Recommendation:** **revise** — patch only changed fields (or use a server-side atomic increment / event-id guard for checkout completion) before enabling live Stripe.

### F8 — Hydration of thousands of leads is bounded by `take=200` — `verified` code, impact `unverified`

- `getLeadByIdRaw()` -> `getAllLeadsRaw()` fetches only the first 200 Teable lead records (`server/teable.ts:656-662,678-681`). Saved Vault hydrates each item through this route (`server.ts:983`). A user whose matching lead is beyond the first 200 records sees "Saved opportunity / Company withheld". The same 200-row ceiling limits the new ingest dedupe lookups (`findLeadByFingerprint` / `findLeadByDedupeHash`, `server/teable.ts:683-694`).
- **Evidence:** as above.
- **Recommendation:** **revise** when the 20,000-item promise is taken literally — fetch saved leads by `lead_id` filter instead of scanning all leads, and paginate dedupe lookups. Not a new defect from this change, but it caps the "thousands of saved leads" claim.

---

## 3. Requirement map for this reviewer's remit

| ID | Status from my inspection | Evidence |
|---|---|---|
| U1 | `complete` (profile form fields unchanged; new tab renders panel) | `ProfilePage.tsx:242-476,619-626`; `VaultPanels.tsx:107-269` |
| U2 | `complete` | `VaultPanels.tsx:24-25,96-105` |
| U3 | `complete` | `VaultPanels.tsx:64-78,271-307`; `server.ts:1085-1101`; `teable.ts:1057-1090` |
| U4 | `complete` for meter + Remove; see F3 for downgrade UX | `VaultPanels.tsx:322,385-400,445-453` |
| U5 | `complete` with copy caveat F5 | `server.ts:697-796`; `gemini.ts:328-339`; `VaultPanels.tsx:116-129` |
| B1 | `complete` | `teable.ts:1105-1116,1249-1252`; `server.ts:1050-1057` |
| B2 | `complete` (dedupe on ingest + digest; no expiry sweeper added) | `server.ts:1317-1350,1364-1388`; `server.ts:600` is the pre-existing admin sweeper |
| B3 | `complete` | `server.ts:703-716,982-987`; `teable.ts:579-649` |
| B4 | `complete` with concurrency caveat F7 | `server.ts:73-99,155-166,208-267` |
| B5 | **partial / failed** — pagination works, search broken (F1) | `teable.ts:1186-1193`; `server.ts:990-998` |
| B6 | `complete` | `teable.ts:1287-1319`; `server.ts:1076` |
| I1 | `complete` | lint/build output below |
| I2 | `complete` but F6 wording drift remains | `SYSTEM_PROTOCOL.md:31`; `PROJECT_MANIFEST.md:8-9,26,30` |

---

## 4. Commands run

All commands executed from `F:\Mike d drive\Mike Webs\mAIstermind.com\projects\signaldesk 17dec26\signaldesk-pwa` in PowerShell.

1. `cd "F:\Mike d drive\Mike Webs\mAIstermind.com\projects\signaldesk 17dec26\signaldesk-pwa"; npm run lint; Write-Output "EXIT_CODE=$LASTEXITCODE"`
   - exit 0. Output: `> tsc --noEmit`, `EXIT_CODE=0` (no diagnostics).
2. `cd "F:\Mike d drive\Mike Webs\mAIstermind.com\projects\signaldesk 17dec26\signaldesk-pwa"; npm run build; Write-Output "EXIT_CODE=$LASTEXITCODE"`
   - exit 0. Output: `vite v8.4.4 building client environment for production...`, `✓ 1696 modules transformed.`, `✓ built in 3.10s`, `dist/sw.js`, `dist/workbox-63c18b4d.js`, `EXIT_CODE=0`. Warnings: unsupported `__dirname` in `vite.config.ts:111:40`; chunk `index-Wmutq-Jk.js` 1,126.21 kB > 500 kB.
3. `cd "F:\Mike d drive\Mike Webs\mAIstermind.com\projects\signaldesk 17dec26\signaldesk-pwa"; git rev-parse --is-inside-work-tree 2>&1; Write-Output "GIT_EXIT=$LASTEXITCODE"`
   - git command exit 128 (`fatal: not a git repository`) — confirms no diff-based verification was possible; `Get-ChildItem .verification -Recurse -File` listed only `changed-files.md` and `ledger.md` before this report.

Additional read/grep operations (dedicated tools, no shell exit codes): full reads of `src/lib/types.ts`, `src/lib/image.ts`, `src/lib/api.ts`, `src/components/VaultPanels.tsx`, `src/pages/ProfilePage.tsx`, `src/App.tsx`, `COMMANDS.md`, `.verification/ledger.md`, `.verification/changed-files.md`, `SYSTEM_PROTOCOL.md`; targeted reads of `server.ts:1-280`, `:660-1119`, `:1135-1279`, `:1279-1578`, `server/teable.ts:1-140`, `:570-699`, `:1050-1329`, `server/gemini.ts:285-354`, `server/auth.ts:278-286`, `src/pages/LeadDetailPage.tsx:70-104`; greps for `SOW`, `Archive`, `saved_leads_count`, `America/New_York|UTC-5`, and the saved-lead/Stripe symbols named above.

Not run (and therefore `unverified`): live Stripe event delivery, live Teable API calls, Resend dispatch, browser interaction with the built PWA. These were outside this reviewer's remit and lacked credentials.

---

VERDICT: REJECT

Top 3 gaps:
1. **F1 — Saved-lead search is broken** (`server/teable.ts:1186-1193` filters `rows` by opaque `lead_id`/`dedupe_hash` before hydration; `server.ts:990-998` then filters by title/company). Requested B5 explicitly includes search; users see "No saved items found" for valid title/company queries in both Teable and local modes.
2. **F2 — Unsaved Agency Profile edits are wiped** when the Saved Vault tab auto-loads and calls `onUserUpdated` (`VaultPanels.tsx:334-338` -> `App.tsx:208` -> `ProfilePage.tsx:40-50`). Silent regression to an existing workflow.
3. **F3 — Downgrade leaves an over-cap vault** (`server.ts:214-220` sets limit 1 without pruning; only per-item Remove exists, `VaultPanels.tsx:445-453`), and **F4 — `America/New_York` was delivered as fixed `UTC-5`** (`server.ts:139-143,1392,1423,1473`), a documented but unconfirmed deviation from the requested wording.

Commands run: `npm run lint` (exit 0), `npm run build` (exit 0, warnings only), `git rev-parse --is-inside-work-tree` (exit 128, no repo), plus the file reads and greps listed in section 4.

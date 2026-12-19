# Mode A Ledger — Vercel serverless native runtime (2026-12-19)

Source: user request "Refactor SignalDesk so it runs natively as a Vercel serverless app…" (3 numbered groups).
No git repository exists in this folder; evidence is direct file reads/commands in `.verification/commands.log`.

| ID | Requirement (exact words / intent) | Explicit/Implied | Must change (files) | Must stay compatible (files) | Proof | Status | Evidence (path:line / output) |
|---|---|---|---|---|---|---|---|
| E1 | Remove persistent Express `listen(3000)` requirement on Vercel; export serverless route handlers/rewrites for GitHub -> Vercel. | Explicit | `server/http.ts`, `server.ts`, `api/[...path].ts`, `vercel.json`, `package.json`, `scripts/dev-server.ts`, `scripts/local-server.ts` | `src/lib/api.ts` callers | `npm run lint`, `npm run build`, `npm run smoke` | complete | `server.ts` exports `app = new ApiRouter()` with no `listen`; `api/[...path].ts` default `fetch(request)`; `vercel.json` framework `vite` + SPA rewrite; `package.json` dev/start point to scripts; offline smoke 6/6 PASS |
| E2 | Preserve session-derived `user_id` auth, locked-lead redaction, Saved_Leads `tblG5WieMby0mL2AGX7` 200/20,000 caps + delete recount, Bid Vault fields + purge, snake_case Teable writes. | Explicit | `server/http.ts`, `server.ts`, `server/auth.ts` type only | `server/teable.ts`, `src/lib/types.ts`, UI | file reads + smoke auth guards | complete | `server/auth.ts:78-105` uses `ApiRequest` headers; all routes still call `resolveAuthContext`; `server/teable.ts` unchanged caps/`sanitizeLeadForViewer`/snake_case field mapping; smoke unauth 401/401 |
| E3 | Preserve raw-body Stripe verification (300s tolerance, event-id dedupe) for 3 events with $300 lead-pack priority. | Explicit | `server/http.ts` `postRaw`, `server.ts`, `api/[...path].ts` | `server/teable.ts` billing fields | `npm run smoke` valid/invalid HMAC | complete | `server.ts:65-88` HMAC + 300s tolerance; `handleStripeWebhookEvent` event log + lead-pack branch (`server.ts:257-325`); smoke invalid 400, valid 200 |
| D1 | `.env.example` reflects Vercel serverless + exact env vars. | Explicit | `.env.example` | `COMMANDS.md` | file read | complete | Full list incl. `SESSION_SECRET`, `STRIPE_WEBHOOK_SECRET`, all 6 `TEABLE_*` ids; Vercel notes |
| D2 | `PROJECT_MANIFEST.md` reflects GitHub -> Vercel, no daemon. | Explicit | `PROJECT_MANIFEST.md` | `SYSTEM_PROTOCOL.md` | file read | complete | Deployment section with repo URL, Vercel owner email, `api/[...path].ts`, no Express/Railway daemon |
| D3 | `COMMANDS.md` updated for Vercel deploy + exact env var list. | Explicit | `COMMANDS.md` | `.env.example` | file read | complete | `git clone`, `vercel login/link/env pull/--prod`, local scripts, env table, cron UTC caveat |
| R1 | Beginner-friendly `docs/POST_SETUP_CHECKS.md` after GitHub/Vercel/Teable/Stripe. | Explicit | `docs/POST_SETUP_CHECKS.md` | docs set | file read | complete | Sections 0-7 with plain-language steps + failure table |
| R2 | Exact commands for health 200, unauth saved-leads/purge 401, bad signature 400. | Explicit | `docs/POST_SETUP_CHECKS.md` | route paths | runbook + smoke | complete | Section 2 copy-paste PowerShell curl block with expected statuses; smoke reproduces same statuses |
| R3 | Stripe CLI replay for $300 lead-pack event + Teable state check. | Explicit | `docs/POST_SETUP_CHECKS.md` | webhook handler, Teable ids | runbook review | complete | Section 6 `stripe trigger checkout.session.completed --add checkout_session:metadata[pack_type]=10_qualified_leads_300`, `stripe events resend`, Teable `Users` curl |
| R4 | One Bid Vault save → purge and one lead save → delete recount check. | Explicit | `docs/POST_SETUP_CHECKS.md` | routes | runbook review | complete | Sections 4-5 with PATCH/DELETE and POST/DELETE curls + Teable recount checks |
| I1 | Typecheck and build pass. | Implied | `package.json` | `tsconfig.json`, `vite.config.ts` | commands | complete | `npm run lint` exit 0; `npm run build` exit 0 (1696 modules, `dist/sw.js`) |
| I2 | No stale Express daemon/Railway/hardcoded listen in deployment docs. | Implied | docs, `package.json` | all source | cross-file grep | complete | grep found old strings only in historical `.verification/reports/*` and explanatory "no daemon" statements; source has no `listen(3000)`/`express.*` |

## Release gate
VERDICT: NEEDS REFINEMENT — no confirmed code defect; live Vercel/Teable/Stripe integration unverified without credentials. See `.verification/reports/09-vercel-review.md`.

## Commands log
- `npm run lint` -> exit 0 (after all code edits).
- `npm run smoke` -> 6/6 PASS (health 200; unauth 401/401; cron 401; bad webhook 400; valid HMAC 200).
- `npm run build` -> exit 0, 1696 modules, `dist/sw.js`, `dist/workbox-63c18b4d.js` (warnings only).
- Cross-file grep (`listen(3000)|httpServer.listen|express.(raw|json|static)|from 'express'|tsx server.ts|node server.ts|Railway|bid-vault/purge`) -> no stale source/docs instructions; only historical reviewer reports and legacy alias mention.

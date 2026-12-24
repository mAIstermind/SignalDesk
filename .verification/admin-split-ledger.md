# Mode A Ledger — User/Agency Admin vs SuperAdmin split (2026-12-24)

Source: user prompt "Add a two-tier admin split to SignalDesk while keeping the Vercel serverless adapter, snake_case Teable writes, and server-side ownership/redaction intact" with 3 numbered groups.
Baseline: commit `2ea4494` (pushed to `https://github.com/mAIstermind/SignalDesk.git`).

| ID | Requirement | Explicit/Implied | Must change (files) | Must stay compatible (files) | Proof | Status | Evidence |
|---|---|---|---|---|---|---|---|
| U1 | User/Agency Admin View account-scoped: Saved_Leads `tblG5WieMby0mL2AGX7` meter, delete/purge, Bid Vault + warning, proposals/credits status, Stripe billing/portal link. | Explicit | `src/pages/ProfilePage.tsx`, `src/components/VaultPanels.tsx`, `src/lib/api.ts`, `server.ts` | client callers, ownership guards | lint/build/smoke | complete | `ProfilePage.tsx` portal button -> `/api/billing/portal` (`server.ts:1429`); existing tabs/meter/warning intact; smoke unauth portal 401 |
| U2 | No cross-user controls or cap/pricing overrides in subscriber view. | Explicit | `src/pages/ProfilePage.tsx`, `src/components/VaultPanels.tsx`, `src/pages/SuperAdminPage.tsx` | existing routes | file read + smoke | complete | Cap/flag/note controls only in `SuperAdminPage.tsx` and `/api/superadmin/*`; subscriber 403 on SuperAdmin GET/PATCH in smoke |
| S1 | SuperAdmin dashboard separated from passcode-only lead moderation. | Explicit | `src/pages/SuperAdminPage.tsx`, `src/App.tsx`, `src/components/Navbar.tsx`, `server.ts` | `src/pages/AdminPage.tsx` | file read + build | complete | `/superadmin` route distinct from `/admin`; Navbar shows Admin only when `isAdmin`, SuperAdmin only when `isSuperAdmin`; `/api/superadmin/*` distinct from `/api/admin/*` |
| S2 | Verified session + SuperAdmin role on every read/write. | Explicit | `server/roles.ts`, `server/auth.ts`, `server.ts` | `resolveAuthContext`, `api/[...path].ts` | smoke 401/403 | complete | `server/roles.ts:5-18` allowlist from `SUPERADMIN_EMAILS`; `requireSuperAdmin` (`server.ts:1479`) on GET/PATCH; smoke 401 unauth, 403 subscriber |
| S3 | Search/filter accounts. | Explicit | `server/teable.ts`, `server.ts`, `SuperAdminPage.tsx` | Teable snake_case | smoke | complete | `listAccountsForSuperAdmin` filters email/name/agency/tier; `GET /api/superadmin/accounts?q=...` 200 in smoke |
| S4 | Edit per-user `saved_leads_limit` overrides (lower agency cap). | Explicit | `src/lib/types.ts`, `server/teable.ts`, `server.ts`, `SuperAdminPage.tsx` | cap checks | smoke | complete | `PATCH /api/superadmin/accounts/:id` validates 1..1,000,000; `saved_leads_limit_override` flag; smoke sets 50 + override true |
| S5 | Toggle feature flags (Bid Vault, PDF exports, outreach scripts), enforced server-side. | Explicit | `src/lib/types.ts`, `server/teable.ts`, `server.ts`, UI | proposal/profile routes | smoke | complete | `server.ts:757,761,894,1034`, `VaultPanels.tsx:32`, `LeadDetailPage.tsx:377,401`; smoke PDF blocked 403 |
| S6 | Adjust lead-pack credits with an audit log. | Explicit | `server/teable.ts`, `server.ts`, `SuperAdminPage.tsx` | lead-pack webhook | smoke JSON assertion | complete | `lead_pack_credits_delta` -> `lead_pack_credit_adjust` entry in `admin_audit_json`; smoke asserts audit_log >=1 and credits >=10 |
| S7 | Webhook-safe pricing notes labeled notes/overrides, never claiming live Stripe price change. | Explicit | `server/teable.ts`, `server.ts`, `SuperAdminPage.tsx`, docs | Stripe semantics | file read | complete | `pricing_notes_override` stripped by `toClientUser`; returned only in SuperAdmin detail; UI warning "Notes / overrides only… never changes a live Stripe price" |
| W1 | Explicit override flag so all 3 webhooks preserve custom `saved_leads_limit`. | Explicit | `src/lib/types.ts`, `server/teable.ts`, `server.ts` | webhook idempotency | file read | complete | `billingSavedLeadsLimit()` used in `customer.subscription.deleted`, `invoice.payment_succeeded`, both `checkout.session.completed` branches, and preview billing routes |
| I1 | Preserve Vercel adapter, snake_case Teable writes, ownership/redaction. | Implied | no regression | `api/[...path].ts`, `server/http.ts`, `server/teable.ts` | build/smoke | complete | `api/[...path].ts` unchanged; new Teable fields snake_case; smoke 13/13 PASS |
| I2 | Non-admin/subscriber requests get 401/403 on SuperAdmin routes. | Explicit | `scripts/smoke-serverless.ts`, runbook | auth guard | `npm run smoke` | complete | 401 unauth; 403 subscriber GET and PATCH |
| I3 | `npm run lint` and `npm run build` pass. | Implied | none | package.json | commands | complete | lint exit 0; build exit 0 (1697 modules) |
| I4 | Governance/env docs updated for `SUPERADMIN_EMAILS` + fields/routes. | Implied | `.env.example`, `COMMANDS.md`, `PROJECT_MANIFEST.md`, `SYSTEM_PROTOCOL.md`, `docs/POST_SETUP_CHECKS.md` | source | file read | complete | All updated incl. runbook section 8 |

## Release gate
VERDICT: NEEDS REFINEMENT — no confirmed code defect; live Vercel/Teable/Stripe integration (including `SUPERADMIN_EMAILS` in production and webhook cap preservation against real events) remains unverified. See `.verification/reports/10-admin-split-review.md`.

## Commands
- `npm run lint` -> exit 0.
- `npm run build` -> exit 0 (1697 modules, `dist/sw.js`).
- `npm run smoke` -> 13/13 PASS (isolated `.signaldesk-smoke-data.json`, removed after run).
- Cross-file grep of new symbols -> all producer/consumer hits opened; no stale defaults.

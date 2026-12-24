# Reviewer 10 — Red-team / release view for two-tier admin split

No source modified. Evidence from files opened and commands run this session.

## Verdict
NEEDS REFINEMENT — no confirmed code defect, but live Teable/Vercel/Stripe integration is unverified.

## Technical critique (path:line)
- `server/roles.ts:5-18` derives SuperAdmin strictly from `SUPERADMIN_EMAILS`; `resolveAuthContext` (`server/auth.ts:104`) verifies HMAC session first. Passcode-only admin cannot inherit SuperAdmin unless their email is also allowlisted.
- `server.ts:1479-1588` `requireSuperAdmin` is called on every `/api/superadmin/*` read and write; 401 anonymous, 403 non-allowlisted.
- `server.ts:265-345` `billingSavedLeadsLimit()` is applied to all three webhook event types and both checkout branches; custom caps survive renewals/cancellation only when `saved_leads_limit_override` is true.
- `server.ts:757,761,894,1034` enforce feature flags server-side; UI mirrors at `LeadDetailPage.tsx:377,401` and `VaultPanels.tsx:32`.
- `server/teable.ts:1395-1447` writes `admin_audit_json` and `pricing_notes_override` as snake_case fields; `toClientUser` (`server/teable.ts:260-281`) strips both from ordinary user responses.
- `src/pages/ProfilePage.tsx` adds only account-scoped Stripe portal access; no cap/pricing override controls exist in subscriber UI.

## Ripple & omission check
Opened: `types.ts`, `api.ts`, `App.tsx`, `Navbar.tsx`, `ProfilePage.tsx`, `VaultPanels.tsx`, `LeadDetailPage.tsx`, `SuperAdminPage.tsx`, `server/auth.ts`, `server/roles.ts`, `server/teable.ts`, `server.ts`, `.env.example`, `COMMANDS.md`, `PROJECT_MANIFEST.md`, `SYSTEM_PROTOCOL.md`, `docs/POST_SETUP_CHECKS.md`.
Cross-file grep of all new symbols found no stale consumers.
Omission check: account search, cap overrides, feature flags, audited credit adjustments, pricing notes, webhook flag, role gate, and docs all evidenced.

## Commands run
- `npm run lint` -> exit 0.
- `npm run build` -> exit 0 (1697 modules, `dist/sw.js`).
- `npm run smoke` -> 13/13 PASS (401 unauth, 403 subscriber, 200 owner, audit/override assertions, PDF flag 403).
- `git status --short` -> 18 modified + 3 new files; no local JSON data files tracked.

## Risks / unknowns
1. Live Teable `Users` table may not yet have the six new snake_case columns; Teable PATCH behavior with unknown fields is unverified. Runbook section 8 lists the required columns.
2. `SUPERADMIN_EMAILS` not set in Vercel yet -> `/superadmin` shows access denied and `/api/superadmin/*` returns 403 for everyone.
3. No live Stripe event was delivered to confirm `saved_leads_limit` preservation with `saved_leads_limit_override: true`; code path verified locally only.
4. `updateAccountForSuperAdmin` and webhook both perform read-modify-write (`server/teable.ts:1395`, `server.ts:262`); concurrent writes remain a known non-atomic risk.
5. `npm run smoke` seeds two users only when `TEABLE_API_TOKEN` is unset; role-gating against live Teable is not exercised by smoke.

## Five blind-spot questions
1. Are all six new `Users` columns present in the live Teable base? If not, SuperAdmin writes fail or silently drop settings.
2. Is `SUPERADMIN_EMAILS` set with the exact verified login email? If not, even the owner gets 403.
3. Does a real Stripe `invoice.payment_succeeded` event keep a lowered cap when the override flag is true? If not, manual caps drift on renewal.
4. Can a passcode-only admin reach `/api/superadmin/*` with an OTP session? No — allowlist check is email-based (`server/roles.ts:11-18`), verified by smoke subscriber 403.
5. Does the Subscriber view leak `pricing_notes_override` or `admin_audit_json`? No — both stripped in `toClientUser` (`server/teable.ts:260-265`).

## Smallest action list to PASS
1. S2/I2 — set `SUPERADMIN_EMAILS` in Vercel and confirm owner 200 / subscriber 403 against deployed URL.
2. S4/S6/W1 — add the six Teable `Users` columns, apply a locked cap + credit delta, replay a $300 Stripe pack event, and assert cap stays fixed and audit log has one entry.
3. S5 — disable each feature flag for a test account and confirm 403 on the corresponding API route.

## Live PASS checklist (complete these, then change the verdict line above to `PASS`)
Use **test-mode** Stripe keys, a test-mode webhook endpoint pointing at `https://YOUR-PROJECT.vercel.app/api/stripe/webhook`, and its matching `STRIPE_WEBHOOK_SECRET` in Vercel. CLI events are test-mode only; never point `stripe trigger` at a live-mode endpoint.

Fill in one line per check (status + observed evidence):
1. [ ] `/api/health` -> `200` on deployed Vercel URL (`$APP`): `________________________`
2. [ ] `/api/superadmin/accounts` -> `401` unauth, `403` subscriber, `200` SuperAdmin: `________________________`
3. [ ] Teable Users PATCH readback (`saved_leads_limit: 50`, `saved_leads_limit_override: true`, `lead_pack_credits` delta, `admin_audit_json` entry) + `/api/auth/me` hides `pricing_notes_override` & `admin_audit_json`: `________________________`
4. [ ] Stripe `checkout.session.completed` (`10_qualified_leads_300`) + resend idempotency (+10 once, cap 50): `________________________`
5. [ ] Stripe `invoice.payment_succeeded` + `customer.subscription.deleted` + resend idempotency (cap 50 preserved): `________________________`
6. [ ] Live `403` checks on `feature_bid_vault`, `feature_pdf_exports`, `feature_outreach_scripts`: `________________________`

After all boxes are checked with observed evidence, edit the `## Verdict` line at the top of this report to `PASS` and record the date + deployed URL.

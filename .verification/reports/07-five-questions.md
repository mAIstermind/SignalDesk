# Agent 07 — Five Sharp Questions (single-session fallback)

Inputs: original request (ledger), fix-loop ledger, reports 02/04/05/06. No source modified.

1. **Does Teable actually accept `filter: {field,operator,value}` and `take/skip` on `Saved_Leads`, and does the `Users` PATCH accept `plan_tier`, `solo_pdf_used_month`, `quota_period_ym` and the four snake_case vault fields?** If not, saved-lead lists/count and all billing/vault writes fail in production. Live API unverified (no credentials); `server/teable.ts:54-82` now centralises the query construction.
2. **When a Stripe event is redelivered after a newer event has advanced the shared `last_quota_reset_event` log, is the 25-id cap enough?** If more than 25 distinct events arrive before an old replay, that old id can be applied twice. Bounded risk: `server.ts:264-266` checks the JSON log, `encodeProcessedStripeEventIds` keeps last 25.
3. **Does `getLeadsByIdsRaw` work for every lead id in a 20,000-row Agency vault?** It issues one Teable GET per saved lead on the current page; if Teable rate-limits, the Saved Vault page fails. Only limited by `limit<=100` (`server.ts:1050-1059`).
4. **Does the production Express server ever run behind Vercel serverless where long-lived `completedProposalRequests` memory and `httpServer.listen` are invalid?** If deployed as Vercel functions without the Express runtime, the whole app fails to boot; `server.ts` still calls `startServer()` with `listen(3000)`.
5. **Was any requested item dropped in the fix loop?** Locked scope required no expiry sweepers; the pre-existing admin sweeper was removed (`server.ts`, `server/teable.ts`, `src/lib/api.ts`, `AdminPage.tsx`, manifest). "Archive" remains intentionally dropped (only Delete), per locked scope; "SOW draft" remains PDF sections (C3). These are documented in the ledger.

VERDICT: NEEDS REFINEMENT — questions 1, 3 and 4 are material integration unknowns that cannot be answered from this repository.

Top 3 gaps: live Teable contract, live Stripe happy path/replay, deployment-target mismatch (Vercel serverless vs Express listen).

Commands run: repository reads only; no shell commands with exit status in this agent segment.

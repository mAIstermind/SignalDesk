# Reviewer 09 — Red-team / release view for Vercel serverless refactor

No source modified. Verdict below is based on files opened and commands run this session.

## Acceptance checklist (from `.verification/vercel-ledger.md`)
E1 serverless entry/rewrites; E2 preserved auth/redaction/caps/vault/Teable; E3 Stripe raw body + 3 events + lead pack; D1–D3 docs/env; R1–R4 runbook checks; I1 lint/build; I2 no stale runtime docs.

## Observed evidence
- `server.ts:60-88`: `export const app = new ApiRouter()` and `app.postRaw('/api/stripe/webhook', ...)`. No `express`, `http.createServer`, `listen`, or Vite static middleware remains (grep confirmed).
- `server/http.ts:1-...`: Web `Request` -> Express-compatible `ApiRequest`/`ApiResponse`; routes registered via `get/post/postRaw/patch/delete`; JSON body parsed centrally with 2 MB cap; raw Buffer preserved only for `postRaw`.
- `api/[...path].ts`: default `fetch(request: Request)` calls `app.handle(request)` for `/api/*` only; `config.runtime = 'nodejs'`, `maxDuration = 60`.
- `vercel.json`: framework `vite`, build `npm run build`, output `dist`, SPA rewrite excluding `/api/`.
- `package.json`: `dev` -> `scripts/dev-server.ts` (Vite :3000 proxy -> API :3001), `start` -> `scripts/local-server.ts`, `smoke` offline router test.
- `server/auth.ts:78-105`: auth reads `ApiRequest.headers.authorization`; auth logic unchanged.
- `server.ts:257-325`: all three Stripe events guarded by the JSON event-id log; $300 lead-pack branch precedes the subscription-tier branch; 300s timestamp tolerance at `verifyStripeSignature`.
- Docs: `.env.example`, `PROJECT_MANIFEST.md`, `COMMANDS.md`, `SYSTEM_PROTOCOL.md`, `docs/POST_SETUP_CHECKS.md` updated with the supplied GitHub repo, Vercel owner email, exact env vars, and runbook sections 0-7.

## Commands run
- `npm run lint` -> exit 0.
- `npm run build` -> exit 0 (`1696 modules`, `dist/sw.js`, warnings only).
- `npm run smoke` -> 6/6 PASS (health 200, unauth 401/401, cron 401, bad webhook 400, valid HMAC 200).
- Cross-file grep for legacy runtime strings -> no stale source/docs instructions.

## Confirmed defects
None found in the code paths inspected.

## Risks / unknowns
1. **Vercel catch-all URL shape** (`api/[...path].ts`): I did not deploy, so whether `request.url` is the original `/api/health` path inside the function is `unverified`. If Vercel passes a rewritten path, `ApiRouter.handle` would 404. The runbook health check catches this immediately.
2. **Vercel bundling of files outside `api/`**: `server.ts` imports `server/*` and `src/lib/*`; Vercel's Node build must bundle them. Not exercised locally.
3. **Live Teable/Stripe state**: no credentials; the $300 replay idempotency and `saved_leads_count` recount are only code-verified, not runtime-verified.
4. **`SESSION_SECRET`**: newly added to env docs; existing deployments that omit it will sign sessions with an ephemeral key. Documented as required.
5. **Cron schedule**: Vercel Cron is UTC; 06:00 America/New_York shifts with DST. Documented; exact local schedule needs an external scheduler if required.

## Five blind-spot questions
1. Does Vercel deliver the original `/api/*` path to the catch-all function? If not, every route 404s.
2. Does `SESSION_SECRET` exist in the Vercel project? If not, OTP sessions break across function instances.
3. Are all six `TEABLE_*` ids set in Production and Preview? If not, reads fall back to ephemeral local JSON or fail.
4. Is `STRIPE_WEBHOOK_SECRET` the signing secret for the endpoint that points at the Vercel URL? If not, webhooks 400 forever.
5. Did the GitHub branch actually connect to Vercel? If not, `git push` won't deploy despite correct code.

## Pragmatic assessment
The refactor keeps one shared router for Vercel and local preview; it avoids duplicating 42 route handlers. The custom Web Request adapter is small and testable (`npm run smoke`). The main maintenance cost is that the router re-implements a narrow slice of Express (params/query/json/raw/static-free), which is appropriate because the app needs only that slice.

VERDICT: NEEDS REFINEMENT

Top 3 gaps: (1) live Vercel deploy/catch-all verification, (2) live Stripe $300 replay + Teable state check, (3) live Teable save/delete recount with a real user session.

Smallest action list to PASS:
1. E1 — deploy to Vercel and run runbook section 2 (`health:200` proves catch-all routing).
2. E3/R3 — run runbook section 6 with Stripe CLI and confirm lead-pack credits increase once.
3. E2/R4 — run runbook sections 4-5 with real Teable and confirm vault purge preservation + saved-lead recount.

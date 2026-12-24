# COMMANDS & ENVIRONMENT VARIABLES

## Deploy: GitHub -> Vercel (no server daemon)
Repository: `https://github.com/mAIstermind/SignalDesk.git`
Vercel account/owner email: `maistermind@gmail.com`

First deploy (one time):
```bash
git clone https://github.com/mAIstermind/SignalDesk.git
cd SignalDesk
npm install
npm run lint
npm run build
npm i -g vercel
vercel login                 # sign in as maistermind@gmail.com
vercel link                  # link this folder to the Vercel project
vercel env pull .env.local    # pull the variables listed below
vercel --prod
```
After that, every push to the connected GitHub branch triggers a Vercel build/deploy automatically.
`vercel.json` sets framework `vite`, build command `npm run build`, output `dist`, and an SPA rewrite.
`api/[...path].ts` handles all `/api/*` routes as a Vercel Function. Do **not** start a Node/Express server on Vercel.

Vercel Cron (optional, 06:00 America/New_York): Vercel Cron schedules are UTC. Use `0 10 * * *` for 06:00 EDT or `0 11 * * *` for 06:00 EST; to keep 06:00 local year-round, call the `CRON_SECRET`-protected routes from an external scheduler set to `America/New_York`. The app itself derives the report date/period from `America/New_York`.

```json
{
  "crons": [
    { "path": "/api/cron/daily-report", "schedule": "0 10 * * *" },
    { "path": "/api/cron/daily-push", "schedule": "0 10 * * *" }
  ]
}
```

## Local development
- Install deps: `npm install`
- Dev (Vite :3000 + API proxy :3001): `npm run dev`
- Built local preview: `npm run build && npm start`
- Typecheck: `npm run lint` (`tsc --noEmit`)
- Offline serverless smoke test: `npm run smoke` (health/auth/webhook checks, no credentials needed)
- Post-deploy checks: `docs/POST_SETUP_CHECKS.md`

## Exact environment variables
Set all of these in Vercel Project Settings > Environment Variables (and in `.env.local` for local work).
See `.env.example` for a copy-paste template. Never commit real values.

| Variable | Purpose |
|---|---|
| `APP_URL` | Public Vercel URL used in Stripe redirect URLs |
| `SESSION_SECRET` | Signs OTP session tokens; required so sessions survive serverless restarts |
| `GEMINI_API_KEY` | Server-side Gemini API calls (Agency BYOK keys are stored per user server-side) |
| `TEABLE_BASE_URL` | Teable REST base URL, e.g. `https://app.teable.io/api` |
| `TEABLE_API_TOKEN` | Server-only Teable token |
| `TEABLE_TABLE_LEADS_ID` | Leads table id |
| `TEABLE_TABLE_USERS_ID` | Users table id |
| `TEABLE_TABLE_PROPOSALS_ID` | Proposals table id |
| `TEABLE_TABLE_REPORTS_ID` | Daily_Reports table id |
| `TEABLE_TABLE_SAVED_LEADS_ID` | Saved_Leads table id (`tblG5WieMby0mL2AGX7`) |
| `RESEND_API_KEY` | Passwordless OTP email + daily digest |
| `ADMIN_EMAIL` | Admin identity and digest recipient |
| `STRIPE_SECRET_KEY` | Checkout session creation |
| `STRIPE_WEBHOOK_SECRET` | Raw-body webhook signature verification (required; health reports both Stripe secrets) |
| `STRIPE_PRICE_SOLO_ID` | $79/mo Solo price |
| `STRIPE_PRICE_AGENCY_ID` | $197/mo Agency price |
| `STRIPE_PRICE_LEAD_PACK_ID` | $300 / 10-lead pack price |
| `VAPID_PUBLIC_KEY` | Web Push public key |
| `VAPID_PRIVATE_KEY` | Web Push private key (server-only) |
| `CRON_SECRET` | Protects `/api/cron/*` and `/api/ingest` |
| `ADMIN_PASSCODE` | Passcode-only `/admin` lead moderation |
| `SUPERADMIN_EMAILS` | Comma-separated verified emails for `/superadmin` platform-owner routes; distinct from passcode admin |
| `DISABLE_HMR` | Local dev only (set `true` to disable Vite HMR) |

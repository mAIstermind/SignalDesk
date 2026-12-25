# Post-Setup Verification Runbook (beginner friendly)

Use this **after** GitHub, Vercel, Teable, and Stripe are connected.
Nothing here needs a browser automation tool — it is all copy-paste CLI.

- GitHub repo: `https://github.com/mAIstermind/SignalDesk.git`
- Vercel owner email: `maistermind@gmail.com`
- App runtime: Vercel Functions (`api/[...path].ts`). There is **no Express/Railway server** to start.

---

## 0. One-time setup (if not done yet)

```powershell
git clone https://github.com/mAIstermind/SignalDesk.git
cd SignalDesk
npm install
npm i -g vercel
vercel login          # sign in as maistermind@gmail.com
vercel link
vercel env pull .env.local
vercel --prod
```

Set every variable listed in `.env.example` in **Vercel → Project Settings → Environment Variables**, then redeploy (`git push` or `vercel --prod`). Production requires Teable; the local JSON fallback is only for local development.

Find your deployment URL in the Vercel dashboard (for example `https://signaldesk-maistermind.vercel.app`) and put it in `$APP`:

```powershell
$APP = "https://YOUR-PROJECT.vercel.app"
```

---

## 1. Offline single command (before deploying)

This checks the serverless router without credentials:

```powershell
npm run smoke
```

Expected: 13 `PASS` lines (health 200; unauth 401/401; cron 401; billing portal unauth 401; SuperAdmin unauth 401; webhook bad signature 400 / valid HMAC 200; subscriber SuperAdmin 403/403; owner SuperAdmin 200; cap override + audit assertions 200; feature flag PDF 403).

---

## 2. Deployed checks (a) health, (b) auth guards, (c) bad webhook signature

Copy the whole block. Every line prints `name:HTTP_STATUS`.

```powershell
curl.exe -s -o NUL -w "health:%{http_code}`n" "$APP/api/health"
curl.exe -s -o NUL -w "saved-leads-unauth:%{http_code}`n" "$APP/api/saved-leads"
curl.exe -s -o NUL -w "vault-purge-unauth:%{http_code}`n" -X DELETE "$APP/api/vault/purge"
curl.exe -s -w "`nwebhook-bad-signature:%{http_code}`n" -X POST "$APP/api/stripe/webhook" -H "Content-Type: application/json" -H "Stripe-Signature: t=1,v1=deadbeef" -d '{"id":"evt_bad_sig","type":"checkout.session.completed","data":{"object":{}}}'
```

Expected: `health:200`, `saved-leads-unauth:401`, `vault-purge-unauth:401`, `webhook-bad-signature:400`.

If `health` is not 200, check the Vercel deployment logs. If both Stripe checks are 400 even with a correct signature, confirm `STRIPE_WEBHOOK_SECRET` is set.

---

## 3. Get a test session token

```powershell
curl.exe -s -X POST "$APP/api/auth/request-otp" -H "Content-Type: application/json" -d '{"email":"maistermind@gmail.com"}'
```

If Resend is not configured, the response contains `previewCode`. If Resend is configured, read the 6-digit code from the email. Then:

```powershell
curl.exe -s -X POST "$APP/api/auth/verify-otp" -H "Content-Type: application/json" -d '{"email":"maistermind@gmail.com","code":"PASTE_6_DIGIT_CODE"}'
```

Copy the `token` value from the response:

```powershell
$SESSION = "PASTE_TOKEN_HERE"
```

---

## 4. (e1) Bid Vault save → purge check

Save a harmless test vault:

```powershell
curl.exe -s -X PATCH "$APP/api/profile" -H "Content-Type: application/json" -H "Authorization: Bearer $SESSION" -d '{"bid_vault":{"bio":"Smoke test bio","cover_letters":["Smoke test cover letter"],"avatar_webp_url":"","certificates":["TEST-ONLY-CREDENTIAL"],"auto_populate_proposals":false}}'
```

Confirm the returned `user.bid_vault.bio` is `Smoke test bio`. Then purge:

```powershell
curl.exe -s -X DELETE "$APP/api/vault/purge" -H "Authorization: Bearer $SESSION"
```

Confirm the returned `user.bid_vault` is empty (`bio: ""`, `cover_letters: []`, `certificates: []`) **and** `tier`, `proposals_remaining`, `saved_leads_count`, and `saved_leads_limit` are unchanged from the save response.

---

## 5. (e2) One lead save → delete recount check

Set Teable variables for the state checks:

```powershell
$TEABLE = "https://app.teable.io/api"
$TTOKEN = "PASTE_TEABLE_API_TOKEN"
$USERS = "PASTE_TEABLE_TABLE_USERS_ID"
$SAVED = "tblG5WieMby0mL2AGX7"
$USER_ID = "PASTE_TEABLE_USERS_RECORD_ID"
```

Read `saved_leads_count` **before**:

```powershell
curl.exe -s -H "Authorization: Bearer $TTOKEN" "$TEABLE/table/$USERS/record/$USER_ID"
```

Save the published sample lead:

```powershell
curl.exe -s -X POST "$APP/api/saved-leads" -H "Content-Type: application/json" -H "Authorization: Bearer $SESSION" -d '{"lead_id":"lead_sample_northstar_rfp"}'
```

Expected: `saved:true` with a `count` one higher than before. If it says `duplicate:true`, the lead was already saved — copy `item.id` from that response and skip to the delete step.

List saved items and copy the new item id:

```powershell
curl.exe -s "$APP/api/saved-leads" -H "Authorization: Bearer $SESSION"
```

```powershell
$SAVED_ID = "PASTE_ITEMS_0_ID"
```

Delete it:

```powershell
curl.exe -s -X DELETE "$APP/api/saved-leads/$SAVED_ID" -H "Authorization: Bearer $SESSION"
```

Expected: `count` returns to the before value. Confirm Teable matches:

```powershell
curl.exe -s -H "Authorization: Bearer $TTOKEN" "$TEABLE/table/$USERS/record/$USER_ID"
curl.exe -s -H "Authorization: Bearer $TTOKEN" "$TEABLE/table/$SAVED/record?take=5"
```

---

## 6. (d) Stripe CLI: $300 / 10-lead pack event + replay

In terminal 1 (keep it running):

```powershell
stripe login
stripe listen --forward-to "$APP/api/stripe/webhook"
```

Copy the printed `whsec_...` into Vercel's `STRIPE_WEBHOOK_SECRET` if you have not done so, then redeploy.

In terminal 2, trigger the $300 lead-pack checkout with SignalDesk metadata:

```powershell
stripe trigger checkout.session.completed --add 'checkout_session:metadata[user_id]=PASTE_TEABLE_USERS_RECORD_ID' --add 'checkout_session:metadata[pack_type]=10_qualified_leads_300'
```

Expected in terminal 1: the POST returns `200 {"received":true}`.

Check Teable `Users`: `lead_pack_credits` increased by exactly 10, `lead_pack_lots_purchased` by 1, `plan_tier` = `Solo` (if it was Free), `saved_leads_limit` = 200, and `last_quota_reset_event` contains the event id.

Copy the event id shown by `stripe listen` (for example `evt_1ABC...`) and replay it:

```powershell
$EVENT_ID = "evt_PASTE_FROM_STRIPE_LISTEN"
stripe events resend $EVENT_ID
```

Expected: still `200`, but `lead_pack_credits` and `lead_pack_lots_purchased` do **not** increase again (event-id deduplication). Check again:

```powershell
curl.exe -s -H "Authorization: Bearer $TTOKEN" "$TEABLE/table/$USERS/record/$USER_ID"
```

Also confirm the two subscription events are wired (optional smoke):

```powershell
stripe trigger invoice.payment_succeeded
stripe trigger customer.subscription.deleted
```

---

## 7. What to do if a check fails

| Symptom | First thing to check |
|---|---|
| `health` 404 | `vercel.json` rewrites / `api/[...path].ts` not deployed; redeploy from GitHub |
| `health` 200 but `stripeConfigured:false` | Both `STRIPE_SECRET_KEY` **and** `STRIPE_WEBHOOK_SECRET` must be set |
| Unauth route returns 200 | Auth middleware regression — stop and report |
| Webhook 400 with valid signature | Wrong `STRIPE_WEBHOOK_SECRET`, stale timestamp (>300s), or non-raw body |
| Teable state unchanged | `TEABLE_*` vars missing/wrong, or wrong table ids; check Vercel function logs |
| Save returns 409 | Vault cap reached (200 Solo / 20,000 Agency); delete an older item first |

## 8. Two-tier admin + webhook-safe cap override

Set `SUPERADMIN_EMAILS` in Vercel (comma-separated verified owner emails), then redeploy. Passcode-only `/admin` moderation remains separate. Ensure the Teable `Users` table has these snake_case columns: `saved_leads_limit_override` (checkbox), `feature_bid_vault`, `feature_pdf_exports`, `feature_outreach_scripts` (checkboxes, default checked for existing users), `pricing_notes_override` (long text), and `admin_audit_json` (long text).

With a subscriber session (`$SESSION` from section 3), both calls must return `403`:

```powershell
curl.exe -s -o NUL -w "superadmin-list-subscriber:%{http_code}`n" "$APP/api/superadmin/accounts" -H "Authorization: Bearer $SESSION"
curl.exe -s -o NUL -w "superadmin-patch-subscriber:%{http_code}`n" -X PATCH "$APP/api/superadmin/accounts/$USER_ID" -H "Authorization: Bearer $SESSION" -H "Content-Type: application/json" -d '{"saved_leads_limit":50}'
```

Anonymous requests return `401`. Sign in with a `SUPERADMIN_EMAILS` address and copy its token into `$SUPER_TOKEN`, then list accounts and apply a locked cap override:

```powershell
curl.exe -s "$APP/api/superadmin/accounts?q=smoke" -H "Authorization: Bearer $SUPER_TOKEN"
curl.exe -s -X PATCH "$APP/api/superadmin/accounts/$USER_ID" -H "Authorization: Bearer $SUPER_TOKEN" -H "Content-Type: application/json" -d '{"saved_leads_limit":50,"saved_leads_limit_override":true,"lead_pack_credits_delta":10,"feature_pdf_exports":true}'
```

Confirm the response shows `saved_leads_limit_override: true`, `audit_log` contains `lead_pack_credit_adjust`, and `pricing_notes_override` is only an internal note (never a Stripe price change). Now replay `$300` pack event from section 6: `lead_pack_credits` increases by 10 once, and `saved_leads_limit` stays `50` through `checkout.session.completed`, `invoice.payment_succeeded`, and `customer.subscription.deleted`.

Account-scoped billing portal check (subscriber token):

```powershell
curl.exe -s -X POST "$APP/api/billing/portal" -H "Authorization: Bearer $SESSION"
```

All checks are read-only except the explicit test writes in sections 4–6 and 8, which use harmless test values.

## 9. Tester Feedback (send to maistermind@gmail.com)

Copy these 4 lines, replace the placeholders, attach screenshots if available, and email to `maistermind@gmail.com`:

1. Action & screen: `[e.g., $300 10-lead pack checkout / saved-lead cap+delete / Bid Vault purge / /superadmin]` — I tried to: `___`
2. Expected vs. actual: Expected `___`; got `___`; blocked me? `Yes / No`
3. Screenshot or error code/status: `[attached? Yes / No]` HTTP `401/403/409/400/other: ___`; message `___`
4. Account/browser context: test email `___`; browser `___`; PWA installed? `Yes / No`; time `___ UTC / ___ CST (approx.)`

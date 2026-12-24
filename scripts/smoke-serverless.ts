import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Offline smoke test for the serverless router (no Vercel/Teable/Stripe credentials needed). */
process.env.STRIPE_WEBHOOK_SECRET ||= 'whsec_smoke_test';
process.env.SUPERADMIN_EMAILS ||= 'owner@signaldesk.local';
// Isolate local JSON writes from any real local dev database.
const smokeDataFile = path.resolve(process.cwd(), '.signaldesk-smoke-data.json');
process.env.SIGNALDESK_DATA_FILE = '.signaldesk-smoke-data.json';
if (fs.existsSync(smokeDataFile)) fs.rmSync(smokeDataFile);
const { app } = await import('../server');

const base = 'https://signaldesk.local';
let failures = 0;

async function check(name: string, request: Request, expectedStatus: number): Promise<void> {
  const response = await app.handle(request);
  const body = await response.text();
  const ok = response.status === expectedStatus;
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${response.status} ${body.slice(0, 160)}`);
}

async function checkJson(
  name: string,
  request: Request,
  expectedStatus: number,
  predicate: (data: any) => boolean
): Promise<void> {
  const response = await app.handle(request);
  const data = await response.json();
  const ok = response.status === expectedStatus && predicate(data);
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${response.status} ${JSON.stringify(data).slice(0, 160)}`);
}

await check('health', new Request(`${base}/api/health`), 200);
await check('saved-leads unauth', new Request(`${base}/api/saved-leads`), 401);
await check(
  'vault purge unauth',
  new Request(`${base}/api/vault/purge`, { method: 'DELETE' }),
  401
);
await check('cron without secret', new Request(`${base}/api/cron/daily-report`), 401);
await check('billing portal unauth', new Request(`${base}/api/billing/portal`, { method: 'POST' }), 401);
await check('superadmin accounts unauth', new Request(`${base}/api/superadmin/accounts`), 401);

const payload = JSON.stringify({ id: 'evt_smoke', type: 'noop.event', data: { object: {} } });
await check(
  'webhook invalid signature',
  new Request(`${base}/api/stripe/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=deadbeef' },
    body: payload,
  }),
  400
);

const timestamp = Math.floor(Date.now() / 1000).toString();
const signature = crypto
  .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET!)
  .update(`${timestamp}.${payload}`)
  .digest('hex');
await check(
  'webhook valid signature',
  new Request(`${base}/api/stripe/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'stripe-signature': `t=${timestamp},v1=${signature}`,
    },
    body: payload,
  }),
  200
);

// Role-gating only runs against the local store to avoid writing to a live Teable base.
if (!process.env.TEABLE_API_TOKEN?.trim()) {
  const { signSessionToken } = await import('../server/auth');
  const { upsertUserByEmail } = await import('../server/teable');

  const subscriber = await upsertUserByEmail('smoke-subscriber@signaldesk.local');
  const owner = await upsertUserByEmail('owner@signaldesk.local');
  const subscriberToken = signSessionToken({
    userId: subscriber.id,
    email: subscriber.email,
    isAdmin: false,
  });
  const ownerToken = signSessionToken({
    userId: owner.id,
    email: owner.email,
    isAdmin: false,
  });

  await check(
    'superadmin accounts subscriber 403',
    new Request(`${base}/api/superadmin/accounts`, {
      headers: { authorization: `Bearer ${subscriberToken}` },
    }),
    403
  );
  await check(
    'superadmin patch subscriber 403',
    new Request(`${base}/api/superadmin/accounts/${encodeURIComponent(subscriber.id)}`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${subscriberToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ saved_leads_limit: 500 }),
    }),
    403
  );
  await check(
    'superadmin accounts owner 200',
    new Request(`${base}/api/superadmin/accounts`, {
      headers: { authorization: `Bearer ${ownerToken}` },
    }),
    200
  );
  await checkJson(
    'superadmin override + audit 200',
    new Request(`${base}/api/superadmin/accounts/${encodeURIComponent(subscriber.id)}`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${ownerToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        saved_leads_limit: 50,
        saved_leads_limit_override: true,
        lead_pack_credits_delta: 10,
        feature_pdf_exports: false,
      }),
    }),
    200,
    (data) =>
      data?.account?.saved_leads_limit === 50 &&
      data?.account?.saved_leads_limit_override === true &&
      data?.account?.lead_pack_credits >= 10 &&
      Array.isArray(data?.account?.audit_log) &&
      data.account.audit_log.length >= 1
  );
  await check(
    'feature flag PDF blocked 403',
    new Request(`${base}/api/proposals/generate`, {
      method: 'POST',
      headers: { authorization: `Bearer ${subscriberToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ lead_id: 'lead_sample_northstar_rfp', mode: 'PDF Proposal' }),
    }),
    403
  );
  // Restore the flag so local dev stays usable.
  await app.handle(
    new Request(`${base}/api/superadmin/accounts/${encodeURIComponent(subscriber.id)}`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${ownerToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ feature_pdf_exports: true }),
    })
  );
} else {
  console.log('SKIP role-gating seeded checks (TEABLE_API_TOKEN present; live base untouched)');
}

if (fs.existsSync(smokeDataFile)) fs.rmSync(smokeDataFile);
if (failures > 0) process.exitCode = 1;

import crypto from 'node:crypto';

/** Offline smoke test for the serverless router (no Vercel/Teable/Stripe credentials needed). */
process.env.STRIPE_WEBHOOK_SECRET ||= 'whsec_smoke_test';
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

await check('health', new Request(`${base}/api/health`), 200);
await check('saved-leads unauth', new Request(`${base}/api/saved-leads`), 401);
await check(
  'vault purge unauth',
  new Request(`${base}/api/vault/purge`, { method: 'DELETE' }),
  401
);
await check('cron without secret', new Request(`${base}/api/cron/daily-report`), 401);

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

if (failures > 0) process.exitCode = 1;

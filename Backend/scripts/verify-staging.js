import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const REQUEST_TIMEOUT_MS = 10000;

function timedFetch(url, init = {}) {
  return fetch(url, {
    ...init,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

export async function runStagingChecks(targetBaseUrl) {
  const baseUrl = String(
    targetBaseUrl || process.env.STAGING_URL || process.env.APP_BASE_URL || 'http://localhost:4500'
  ).replace(/\/$/, '');

  const webhookSecret = String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  if (!webhookSecret) {
    throw new Error('RAZORPAY_WEBHOOK_SECRET must be set explicitly before running staging verification (no fallback allowed).');
  }

  console.log(`Running staging operational checks against ${baseUrl}...`);

  // 1. Health endpoint & SQLite connectivity
  const health = await timedFetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200, 'Health check failed');
  const hJson = await health.json();
  assert.equal(hJson.status, 'ok');
  assert.equal(hJson.db, 'connected', 'Health endpoint did not report connected database');

  // 2. Public & compliance pages return 200
  for (const p of ['/index.html', '/pages/privacy.html', '/pages/terms.html', '/pages/accessibility.html', '/pages/student-login.html', '/reception/login.html']) {
    const res = await timedFetch(`${baseUrl}${p}`);
    assert.equal(res.status, 200, `Page ${p} returned ${res.status}`);
  }

  // 3. Protected dashboards block unauthenticated requests (302 redirect)
  for (const dashPath of [
    '/pages/dashboard/index.html',
    '/pages/faculty-dashboard/index.html',
    '/pages/admin-dashboard/index.html',
    '/reception/index.html',
  ]) {
    const guard = await timedFetch(`${baseUrl}${dashPath}`, { redirect: 'manual' });
    assert.equal(guard.status, 302, `${dashPath} auth guard must redirect unauthenticated users`);
  }

  // 4. Direct static access to private receipts & study materials is blocked (403)
  for (const privPath of ['/uploads/receipts/check.pdf', '/uploads/study-material/check.pdf']) {
    const privRes = await timedFetch(`${baseUrl}${privPath}`);
    assert.equal(privRes.status, 403, `${privPath} must block direct unauthenticated access`);
  }

  // 5. Razorpay webhook rejects tampered signatures (failure path)
  const capturedPayload = JSON.stringify({
    event: 'payment.captured',
    payload: { payment: { entity: { id: 'pay_stg_1', order_id: 'order_stg_missing' } } },
  });
  const badWebhook = await timedFetch(`${baseUrl}/api/payments/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': 'invalid_hmac_signature' },
    body: capturedPayload,
  });
  assert.equal(badWebhook.status, 400, 'Webhook must reject invalid HMAC signatures');

  // 6. Webhook accepts valid HMAC signature for captured and failed events
  const capturedSig = crypto.createHmac('sha256', webhookSecret).update(capturedPayload).digest('hex');
  const okWebhook = await timedFetch(`${baseUrl}/api/payments/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': capturedSig },
    body: capturedPayload,
  });
  assert.equal(okWebhook.status, 200, 'Webhook failed valid captured HMAC verification');

  const failedPayload = JSON.stringify({
    event: 'payment.failed',
    payload: { payment: { entity: { id: 'pay_stg_fail_1', order_id: 'order_stg_missing', method: 'card' } } },
  });
  const failedSig = crypto.createHmac('sha256', webhookSecret).update(failedPayload).digest('hex');
  const failWebhook = await timedFetch(`${baseUrl}/api/payments/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': failedSig },
    body: failedPayload,
  });
  assert.equal(failWebhook.status, 200, 'Webhook failed valid payment.failed HMAC verification');

  // 7. Payment verification endpoint rejects invalid client signature cleanly
  const badVerify = await timedFetch(`${baseUrl}/api/payments/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      razorpay_order_id: 'order_stg_missing',
      razorpay_payment_id: 'pay_stg_fake',
      razorpay_signature: 'invalid_signature_value',
    }),
  });
  assert.ok([400, 404].includes(badVerify.status), `Unexpected status ${badVerify.status} for invalid verify payload`);

  console.log('All staging checks passed.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runStagingChecks().catch((err) => {
    console.error('Staging check failed:', err.message);
    process.exit(1);
  });
}

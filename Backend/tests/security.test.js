import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { TOTP, Secret } from 'otpauth';
import { closeDb, resetDbForTests } from '../config/db.js';
import { mfaKey, sessionMinutes } from '../config/env.js';
import { createApp } from '../server.js';
import { UserModel } from '../models/User.js';
import { signAuthToken } from '../middleware/auth.js';

process.env.NODE_ENV = 'test';
delete process.env.APP_ENV;
process.env.JWT_SECRET = randomBytes(32).toString('hex');
const master = randomBytes(32).toString('hex');
process.env.MFA_ENCRYPTION_KEY = master;
let db, server, base;
const staff = { identifier: 'ADM001', password: 'admin@2026', role: 'admin' };
const reception = { identifier: 'REC001', password: 'reception@2026', role: 'reception' };
const student = { identifier: 'SVA2026001', password: 'sva@2026', role: 'student' };

before(async () => {
  db = resetDbForTests(':memory:');
  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(() => {
  process.env.MFA_ENCRYPTION_KEY = master;
  db.exec('DELETE FROM portal_sessions; DELETE FROM login_challenges; DELETE FROM staff_mfa;');
});
after(() => {
  server.close();
  closeDb();
});

async function call(endpoint, body, cookie, method = body ? 'POST' : 'GET') {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(base + endpoint, {
    method, headers, redirect: 'manual', body: body ? JSON.stringify(body) : undefined,
  });
  const data = response.headers.get('content-type')?.includes('json') ? await response.json() : {};
  return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0], data, headers: response.headers };
}

const login = user => call('/api/auth/login', user);
const confirm = (challenge, code) => call('/api/auth/mfa', { challenge, code });
const generate = secret => new TOTP({ secret: Secret.fromBase32(secret) }).generate();
async function enroll(account = staff) {
  const { data } = await login(account);
  const signed = await confirm(data.challenge, generate(data.setupKey));
  assert.equal(signed.status, 200);
  return { ...signed, key: data.setupKey };
}

for (const account of [staff, reception, { ...staff, role: 'faculty' }, { ...staff, role: 'reception' }]) {
  test(account.identifier + ' requires MFA via ' + account.role + ' before cookie issuance', async () => {
    const response = await login(account);
    assert.equal(response.status, 202);
    assert.equal(response.cookie, undefined);
    assert.equal(response.data.user, undefined);
    assert.ok(response.data.setupKey);
    assert.match(response.headers.get('cache-control'), /no-store/);
  });
}

test('student sign-in retains the existing password flow', async () => {
  const response = await login(student);
  assert.equal(response.status, 200);
  assert.ok(response.cookie);
  assert.equal(response.data.challenge, undefined);
});

test('enrollment stores encrypted key, hashes recovery codes and opens a protected page', async () => {
  const { cookie, key, data } = await enroll(reception);
  assert.equal(data.recoveryCodes.length, 8);
  assert.equal(new Set(data.recoveryCodes).size, 8);
  const stored = db.prepare('SELECT encrypted_secret FROM staff_mfa').get();
  assert.ok(!stored.encrypted_secret.includes(key));
  const hashes = db.prepare('SELECT code_hash FROM recovery_codes').all();
  assert.equal(hashes.length, 8);
  assert.ok(hashes.every(row => row.code_hash.length === 64 && !data.recoveryCodes.includes(row.code_hash)));
  const page = await call('/reception/index.html', null, cookie);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('cache-control'), /no-store/);
});

test('second login verifies the enrolled key without revealing it again', async () => {
  const { key } = await enroll();
  db.exec('UPDATE staff_mfa SET last_counter = last_counter - 1');
  const { data } = await login(staff);
  assert.equal(data.setupKey, null);
  const next = await confirm(data.challenge, generate(key));
  assert.ok(next.cookie);
  assert.equal(next.data.recoveryCodes, undefined);
  assert.equal((await confirm(data.challenge, generate(key))).status, 401);
});

test('previously accepted counters cannot be reused', async () => {
  const { key } = await enroll();
  db.exec('UPDATE staff_mfa SET last_counter = last_counter + 2');
  const { data } = await login(staff);
  assert.equal((await confirm(data.challenge, generate(key))).status, 401);
});

test('recovery invalidates sessions and requires new pairing before access', async () => {
  const { cookie, data, key } = await enroll();
  const result = await confirm((await login(staff)).data.challenge, data.recoveryCodes[0]);
  assert.equal(result.status, 202);
  assert.equal(result.cookie, undefined);
  assert.notEqual(result.data.setupKey, key);
  assert.equal((await call('/api/auth/me', null, cookie)).status, 401);
  const next = await confirm(result.data.challenge, generate(result.data.setupKey));
  assert.ok(next.cookie);
  assert.equal((await confirm((await login(staff)).data.challenge, data.recoveryCodes[1])).status, 401);
  assert.ok(db.prepare("SELECT 1 FROM security_events WHERE event = 'mfa_recovery'").get());
});

for (const [reason, sql] of [
  ['expired', 'UPDATE login_challenges SET expires_at = 0'],
  ['exhausted', 'UPDATE login_challenges SET attempts = 5'],
  ['revoked', 'UPDATE users SET token_version = token_version + 1'],
]) {
  test(reason + ' challenge rejects verification', async () => {
    const { data } = await login(staff);
    db.exec(sql);
    assert.equal((await confirm(data.challenge, generate(data.setupKey))).status, 401);
  });
}

test('privileged mutations require recent confirmation and can be retried', async () => {
  const { cookie } = await enroll();
  db.exec('UPDATE portal_sessions SET verified_at = 0');
  const mutate = () => call('/api/admin/maintenance/prune-logs', {}, cookie);
  assert.equal((await mutate()).data.code, 'REAUTH_REQUIRED');
  assert.equal((await call('/api/auth/reauthenticate', { password: 'incorrect' }, cookie)).status, 403);
  assert.equal((await call('/api/auth/reauthenticate', { password: staff.password }, cookie)).status, 204);
  assert.equal((await mutate()).status, 200);
});

test('active sessions are scoped to their owner and can be revoked independently', async () => {
  const first = (await login(student)).cookie;
  const second = (await login(student)).cookie;
  const other = (await enroll()).cookie;
  const listing = await call('/api/auth/sessions', null, first);
  assert.equal(listing.data.sessions.length, 2);
  const id = listing.data.sessions.find(item => item.id !== listing.data.current).id;
  const route = '/api/auth/sessions/' + id;
  assert.equal((await call(route, null, other, 'DELETE')).status, 404);
  assert.equal((await call(route, null, first, 'DELETE')).status, 204);
  assert.equal((await call('/api/auth/me', null, second)).status, 401);
  assert.equal((await call('/api/auth/me', null, first)).status, 200);
  await call('/api/auth/logout', {}, first);
  assert.equal((await call('/api/auth/me', null, first)).status, 401);
});

for (const field of ['last_seen', 'expires_at']) {
  test(field + ' expiry applies to API and dashboard', async () => {
    const { cookie } = await enroll();
    db.exec('UPDATE portal_sessions SET ' + field + ' = 0');
    assert.equal((await call('/api/auth/me', null, cookie)).status, 401);
    assert.equal((await call('/pages/admin-dashboard/index.html', null, cookie)).status, 302);
  });
}
test('unverified staff session is rejected when MFA is required', async () => {
  const cookie = 'sva_token=' + signAuthToken(UserModel.findAuthByIdentifier('ADM001'));
  assert.equal((await call('/api/auth/me', null, cookie)).status, 401);
});
for (const value of ['', '123', 'f'.repeat(64), process.env.JWT_SECRET]) {
  test('deployment rejects ' + (value === process.env.JWT_SECRET ? 'shared' : 'invalid length or placeholder ' + value.length) + ' MFA key', () => {
    process.env.APP_ENV = 'staging';
    process.env.MFA_ENCRYPTION_KEY = value;
    try { assert.throws(mfaKey, /MFA_ENCRYPTION_KEY/); }
    finally { delete process.env.APP_ENV; }
  });
}
test('session timeout configuration rejects invalid values', () => {
  for (const val of ['0', 'NaN', '1.2', '999999999']) {
    process.env.STAFF_IDLE_MINUTES = val;
    assert.throws(() => sessionMinutes('STAFF_IDLE_MINUTES', 30), /STAFF_IDLE_MINUTES/);
  }
  delete process.env.STAFF_IDLE_MINUTES;
});

test('startup rejects a changed key when staff are enrolled', async () => {
  await enroll();
  process.env.MFA_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  assert.throws(() => createApp(), /original MFA_ENCRYPTION_KEY/);
});

test('a missing local key cannot silently disable existing MFA', async () => {
  await enroll();
  delete process.env.MFA_ENCRYPTION_KEY;
  assert.throws(() => createApp(), /original MFA_ENCRYPTION_KEY/);
});

test('the configured key can reopen an enrolled database', async () => {
  await enroll();
  assert.doesNotThrow(() => createApp());
});

test('invalid JSON has a safe client error, private cache policy and request reference', async () => {
  const response = await fetch(base + '/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"private":"value"',
  });
  assert.equal(response.status, 400);
  assert.match(response.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.doesNotMatch(await response.text(), /private|value/);
});

test('oversized request bodies have a dedicated 413 response', async () => {
  const result = await call('/api/auth/login', { input: 'a'.repeat(2 * 1024 * 1024) });
  assert.equal(result.status, 413);
});

const item = { productSlug: 'formula-booklet', buyerName: 'Test Buyer', buyerEmail: 'student@example.test', buyerPhone: '9000000000' };
for (const [name, changes] of [
  ['client-supplied price', { amountInr: 500 }],
  ['unavailable quantity field', { quantity: 3 }],
  ['long name', { buyerName: 'a'.repeat(121) }],
  ['long email', { buyerEmail: 'a'.repeat(256) + '@example.test' }],
  ['long product slug', { productSlug: 'a'.repeat(97) }],
]) {
  test('order validation rejects ' + name + ' before payment processing', async () => {
    const response = await call('/api/payments/product-order', { ...item, ...changes });
    assert.equal(response.status, 400);
  });
}
test('fee orders accept only the server-side installment reference', async () => {
  const { cookie } = await login(student);
  const result = await call('/api/payments/fee-order', { feeId: 1, amount: 100 }, cookie);
  assert.equal(result.status, 400);
});
test('read-only style reports and browser feature restrictions can be enabled', async () => {
  process.env.REPORT_INLINE_STYLES = 'true';
  try {
    const { headers } = await call('/api/health');
    assert.match(headers.get('content-security-policy-report-only'), /report-uri \/api\/style-report/);
    assert.match(headers.get('permissions-policy'), /camera=\(\)/);
    assert.equal((await call('/api/style-report', { arbitrary: 'ignored' })).status, 204);
  } finally { delete process.env.REPORT_INLINE_STYLES; }
});

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initSchema } from '../config/db.js';
import { backupFull, restoreFull } from '../scripts/recovery.js';
import { reconcile } from '../scripts/reconcile.js';

let root, db, file, uploads, target, bundle;
const secret = () => randomBytes(32).toString('hex');
beforeEach(() => {
  process.env.BACKUP_ENCRYPTION_KEY = secret();
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sva-ops-test-'));
  file = path.join(root, 'test.sqlite');
  bundle = path.join(root, 'bundle');
  target = path.join(root, 'target');
  uploads = path.join(root, 'uploads');
  fs.mkdirSync(path.join(uploads, 'study-material'), { recursive: true });
  fs.writeFileSync(path.join(uploads, 'study-material', 'lesson.pdf'), 'lesson-private-data');
  db = new DatabaseSync(file);
  initSchema(db);
  db.exec(`INSERT INTO users(reg_no, name, password_hash, role, reset_token_hash) VALUES ('TEST1','Student','hash','student','temporary');
    INSERT INTO portal_sessions VALUES ('device',1,1,1,1,1,5000,0,'browser');
    INSERT INTO login_challenges(token_hash,user_id,token_version,expires_at) VALUES ('pending',1,1,5000);
    INSERT INTO fees(student_id,installment_no,label,amount_inr,due_date,status) VALUES (1,1,'tuition',500,'2026-01-01','paid');
    INSERT INTO payments(user_id, fee_id, payment_type, item_name, amount_inr, razorpay_order_id, razorpay_payment_id, status)
    VALUES (1,1,'fee','tuition',500,'order_example','pay_example','paid');`);
});
afterEach(() => {
  db.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test('recovery roundtrip preserves records and uploads, revokes restored credentials only', async () => {
  assert.equal(await backupFull(bundle, file, uploads), 2);
  assert.deepEqual(fs.readdirSync(bundle).sort(), ['0.bin','1.bin','index.bin']);
  for (const part of fs.readdirSync(bundle)) {
    const bytes = fs.readFileSync(path.join(bundle, part));
    for (const text of ['lesson-private-data','lesson.pdf','SQLite format 3']) assert.equal(bytes.includes(text), false);
  }
  assert.equal(await restoreFull(bundle, target), 2);
  const restored = new DatabaseSync(path.join(target, 'sva.sqlite'));
  try {
    assert.equal(restored.prepare('SELECT amount_inr FROM payments').get().amount_inr, 500);
    assert.equal(restored.prepare('SELECT token_version FROM users').get().token_version, 2);
    assert.equal(restored.prepare('SELECT reset_token_hash FROM users').get().reset_token_hash, null);
    for (const table of ['login_challenges', 'portal_sessions']) {
      assert.equal(restored.prepare('SELECT * FROM ' + table).get(), undefined);
      assert.ok(db.prepare('SELECT * FROM ' + table).get());
    }
    assert.equal(fs.readFileSync(path.join(target, 'uploads/study-material/lesson.pdf'), 'utf8'), 'lesson-private-data');
  } finally { restored.close(); }
});
for (const part of ['index.bin','0.bin','1.bin']) {
  test('recovery rejects damaged ' + part + ' and cleans incomplete output', async () => {
    await backupFull(bundle, file, uploads);
    const name = path.join(bundle, part);
    const bytes = fs.readFileSync(name);
    bytes[bytes.length - 1] ^= 1;
    fs.writeFileSync(name, bytes);
    await assert.rejects(restoreFull(bundle, target));
    assert.equal(fs.existsSync(target), false);
    assert.ok(!fs.readdirSync(root).some(f => f.startsWith('.sva-recovery-')));
  });
}
test('wrong restore key never publishes a recovery folder', async () => {
  await backupFull(bundle, file, uploads);
  process.env.BACKUP_ENCRYPTION_KEY = secret();
  await assert.rejects(restoreFull(bundle, target));
  assert.ok(!fs.existsSync(target));
});
test('recovery rejects shared encryption keys', async () => {
  process.env.MFA_ENCRYPTION_KEY = process.env.BACKUP_ENCRYPTION_KEY;
  await assert.rejects(backupFull(bundle, file, uploads), /separate/);
});
test('recovery refuses to overwrite directories', async () => {
  await backupFull(bundle, file, uploads);
  await assert.rejects(backupFull(bundle, file, uploads), /unused/);
  await assert.rejects(restoreFull(bundle, uploads), /unused/);
});
test('no recursive exports inside source', async () => {
  await assert.rejects(backupFull(path.join(uploads, 'copy'), file, uploads), /outside/);
});
test('linked files are not followed', async () => {
  fs.symlinkSync(file, path.join(uploads,'link'));
  await assert.rejects(backupFull(bundle, file, uploads), /regular/);
  assert.ok(!fs.existsSync(bundle));
});

const capture = { order_id: 'order_example', id: 'pay_example', amount: 50000, currency: 'INR', status: 'captured' };
test('reconciliation matches INR amounts in paise without exposing payment or buyer details', () => {
  const result = reconcile(db, [{ ...capture, email: 'student@example.test' }]);
  assert.equal(result.paidInr, 500);
  assert.equal(result.provider.compared, 1);
  assert.equal(result.provider.mismatched, 0);
  assert.doesNotMatch(JSON.stringify(result), /example|Student/);
});
test('missing captured payments and refunds require staff review', () => {
  const result = reconcile(db, [{ ...capture, order_id: 'other', amount_refunded: 50 }]);
  assert.equal(result.provider.missingLocally, 1);
  assert.equal(result.provider.refundsToReview, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM payments').get().n, 1);
});
test('duplicate and mismatched captures are flagged', () => {
  const result = reconcile(db, [capture, { ...capture, amount: 42000 }]);
  assert.equal(result.provider.duplicateOrders, 1);
  assert.equal(result.provider.mismatched, 1);
});
test('invalid export shape is rejected', () => {
  assert.throws(() => reconcile(db, [{ ...capture, status: 'failed' }]));
});
test('local ledger flags double-posted fees, amounts and reused payment IDs', () => {
  db.exec(`INSERT INTO payments(user_id, fee_id, payment_type, item_name, amount_inr, razorpay_order_id, razorpay_payment_id, status)
    VALUES (1,1,'fee','tuition',250,'another','pay_example','paid');`);
  const report = reconcile(db);
  assert.equal(report.duplicatePaidFees, 1);
  assert.equal(report.duplicatePaymentIds, 1);
  assert.equal(report.feeDiscrepancies, 1);
  assert.equal(report.provider, null);
});
test('old pending orders are counted separately from paid amounts', () => {
  db.exec("UPDATE payments SET status='created', created_at=datetime('now','-2 days')");
  const report = reconcile(db);
  assert.equal(report.pendingOver24h, 1);
  assert.equal(report.paidInr, 0);
});

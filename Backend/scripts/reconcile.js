import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import 'dotenv/config';
import { getDbPath } from '../config/db.js';

const capturedRows = z.array(z.object({
  order_id: z.string().min(1).max(128),
  id: z.string().min(1).max(128),
  amount: z.number().int().positive(),
  currency: z.literal('INR'),
  status: z.literal('captured'),
  amount_refunded: z.number().int().nonnegative().default(0),
}));

// Compare aggregate state without returning identifiers, buyer details, secrets or payment links.
export function reconcile(db, captures) {
  const rows = db.prepare(`SELECT p.razorpay_order_id AS orderId, p.razorpay_payment_id AS paymentId,
    p.status, p.amount_inr AS amount, p.currency, p.fee_id AS feeId, p.payment_type AS type,
    p.created_at < datetime('now', '-24 hours') AS stale,
    f.amount_inr AS feeAmount, f.status AS feeStatus, f.student_id = p.user_id AS owned
    FROM payments p LEFT JOIN fees f ON f.id = p.fee_id`).all();
  const report = { paid: 0, paidInr: 0, pendingOver24h: 0, feeDiscrepancies: 0, duplicatePaidFees: 0,
    duplicatePaymentIds: 0, incompletePaid: 0, provider: null };
  const fees = new Set();
  const gateway = new Map();
  const ids = new Set();
  for (const row of rows) {
    const online = !row.orderId.startsWith('DESK-');
    if (online) gateway.set(row.orderId, row);
    if (row.status === 'created' && row.stale) report.pendingOver24h++;
    if (row.status !== 'paid') continue;
    report.paid++;
    report.paidInr += row.amount;
    if (row.amount <= 0 || row.currency !== 'INR' || (online && !row.paymentId)) report.incompletePaid++;
    if (online && row.paymentId) {
      if (ids.has(row.paymentId)) report.duplicatePaymentIds++;
      ids.add(row.paymentId);
    }
    if (row.type === 'fee') {
      if (!row.owned || row.feeAmount !== row.amount || row.feeStatus !== 'paid') report.feeDiscrepancies++;
      if (row.feeId && fees.has(row.feeId)) report.duplicatePaidFees++;
      fees.add(row.feeId);
    }
  }
  if (captures !== undefined) {
    const provider = { compared: 0, missingLocally: 0, mismatched: 0, refundsToReview: 0, duplicateOrders: 0 };
    const seen = new Set();
    for (const capture of capturedRows.parse(captures)) {
      const local = gateway.get(capture.order_id);
      if (seen.has(capture.order_id)) provider.duplicateOrders++;
      seen.add(capture.order_id);
      provider.compared++;
      if (capture.amount_refunded) provider.refundsToReview++;
      if (!local) provider.missingLocally++;
      else if (local.status !== 'paid' || local.paymentId !== capture.id ||
               local.amount * 100 !== capture.amount || local.currency !== capture.currency) provider.mismatched++;
    }
    report.provider = provider;
  }
  return report;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = new DatabaseSync(getDbPath(), { readOnly: true });
  try {
    const input = process.argv[2];
    const report = reconcile(db, input ? JSON.parse(fs.readFileSync(input, 'utf8')) : undefined);
    console.log(JSON.stringify(report, null, 2));
    const { paid, paidInr, provider, ...flags } = report;
    if (Object.values(flags).some(Boolean) || Object.entries(provider || {}).some(([k, v]) => k !== 'compared' && v)) {
      process.exitCode = 2;
    }
  } catch {
    console.error('Cannot reconcile. Check the database and the captured payment JSON format.');
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

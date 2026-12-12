import crypto from 'node:crypto';
import { getDb } from '../config/db.js';
import { getAcademicYear } from '../config/env.js';
import { getTodayIstDate } from '../utils/istTime.js';

export const FeeModel = {
  listForStudent(studentId) {
    return getDb()
      .prepare('SELECT * FROM fees WHERE student_id = ? ORDER BY installment_no ASC')
      .all(studentId);
  },

  findById(id) {
    return getDb().prepare('SELECT * FROM fees WHERE id = ?').get(id);
  },

  summaryForStudent(studentId) {
    const rows = this.listForStudent(studentId);
    const totalFee = rows.reduce((acc, r) => acc + Number(r.amount_inr || 0), 0);
    const paidAmount = rows
      .filter((r) => r.status === 'paid')
      .reduce((acc, r) => acc + Number(r.amount_inr || 0), 0);
    const dueAmount = Math.max(0, totalFee - paidAmount);
    const nextPending = rows.find((r) => r.status !== 'paid') || null;
    return { totalFee, paidAmount, dueAmount, nextPending, installments: rows };
  },

  createInstallment({ studentId, academicYear = getAcademicYear(), installmentNo, label, amountInr, dueDate, status = 'pending', paidAt = null, receiptNo = null }) {
    const res = getDb()
      .prepare(
        `INSERT INTO fees (student_id, academic_year, installment_no, label, amount_inr, due_date, status, paid_at, receipt_no)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(studentId, academicYear, installmentNo, label, amountInr, dueDate, status, paidAt, receiptNo);
    return this.findById(res.lastInsertRowid);
  },

  markPaid(id, receiptNo) {
    getDb()
      .prepare("UPDATE fees SET status = 'paid', paid_at = datetime('now'), receipt_no = ? WHERE id = ?")
      .run(receiptNo, id);
    return this.findById(id);
  },

  listForReception({ status, studentId, search, page = 1, limit = 50 } = {}) {
    let where = 'WHERE 1=1';
    const params = [];

    if (status && status !== 'all') {
      where += ' AND f.status = ?';
      params.push(status);
    }
    if (studentId) {
      where += ' AND f.student_id = ?';
      params.push(Number(studentId));
    }
    if (search) {
      const q = `%${String(search).trim().toLowerCase()}%`;
      where +=
        " AND (LOWER(u.name) LIKE ? OR LOWER(u.reg_no) LIKE ? OR LOWER(f.label) LIKE ? OR LOWER(COALESCE(f.receipt_no, '')) LIKE ?)";
      params.push(q, q, q, q);
    }

    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const safePage = Math.max(Number(page) || 1, 1);
    const offset = (safePage - 1) * safeLimit;

    const totalRow = getDb()
      .prepare(
        `SELECT COUNT(*) AS count
         FROM fees f
         JOIN users u ON u.id = f.student_id
         ${where}`
      )
      .get(...params);

    const rows = getDb()
      .prepare(
        `SELECT f.*,
                u.reg_no AS student_reg_no,
                u.name AS student_name,
                u.batch AS student_batch,
                u.phone AS student_phone,
                u.email AS student_email,
                (SELECT p.razorpay_order_id FROM payments p WHERE p.fee_id = f.id AND p.status = 'paid' ORDER BY p.id DESC LIMIT 1) AS order_id,
                (SELECT p.method FROM payments p WHERE p.fee_id = f.id AND p.status = 'paid' ORDER BY p.id DESC LIMIT 1) AS payment_method
         FROM fees f
         JOIN users u ON u.id = f.student_id
         ${where}
         ORDER BY CASE WHEN f.status = 'paid' THEN 1 ELSE 0 END ASC, f.due_date ASC, f.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, safeLimit, offset);

    return {
      fees: rows,
      total: Number(totalRow?.count || 0),
      page: safePage,
      limit: safeLimit,
    };
  },

  recordOfflinePayment({ feeId, method, referenceNo = '', collectedBy, notes = '' }) {
    const db = getDb();
    db.exec('BEGIN IMMEDIATE;');
    try {
      const feeRow = db
        .prepare(
          `SELECT f.*, u.id AS student_user_id, u.reg_no, u.name AS student_name, u.email AS student_email, u.phone AS student_phone
           FROM fees f
           JOIN users u ON u.id = f.student_id
           WHERE f.id = ?`
        )
        .get(feeId);

      if (!feeRow) {
        db.exec('ROLLBACK;');
        return { notFound: true };
      }

      const upd = db
        .prepare("UPDATE fees SET status = 'paid', paid_at = datetime('now') WHERE id = ? AND status != 'paid'")
        .run(feeId);

      if (upd.changes !== 1) {
        db.exec('ROLLBACK;');
        return { conflict: true, fee: this.findById(feeId) };
      }

      const orderId = `DESK-${feeId}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const payRes = db
        .prepare(
          `INSERT INTO payments (
             user_id, fee_id, payment_type, item_name, buyer_name, buyer_email, buyer_phone,
             amount_inr, razorpay_order_id, razorpay_payment_id, method, status, metadata_json, paid_at
           ) VALUES (?, ?, 'fee', ?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?, datetime('now'))`
        )
        .run(
          feeRow.student_user_id,
          feeId,
          `${feeRow.label} (${feeRow.academic_year})`,
          feeRow.student_name,
          feeRow.student_email,
          feeRow.student_phone,
          feeRow.amount_inr,
          orderId,
          referenceNo ? String(referenceNo).trim() : null,
          method,
          JSON.stringify({
            feeId,
            regNo: feeRow.reg_no,
            collectedBy,
            referenceNo: referenceNo ? String(referenceNo).trim() : '',
            notes: notes ? String(notes).trim() : '',
            channel: 'reception_desk',
          })
        );

      const paymentId = Number(payRes.lastInsertRowid);
      const receiptNo = `SVA-RCP-${String(paymentId).padStart(5, '0')}`;
      db.prepare('UPDATE fees SET receipt_no = ? WHERE id = ?').run(receiptNo, feeId);
      db.prepare("UPDATE payments SET status = 'failed' WHERE fee_id = ? AND id != ? AND status = 'created'").run(
        feeId,
        paymentId
      );

      const updatedFee = db.prepare('SELECT * FROM fees WHERE id = ?').get(feeId);
      const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);

      db.exec('COMMIT;');
      return { fee: updatedFee, payment, receiptNo };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  },

  markOverdueInstallments(todayIst = getTodayIstDate()) {
    const res = getDb()
      .prepare("UPDATE fees SET status = 'overdue' WHERE status = 'pending' AND due_date < ?")
      .run(String(todayIst));
    return Number(res.changes || 0);
  },
};

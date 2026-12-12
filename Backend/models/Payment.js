import { getDb } from '../config/db.js';

export const PaymentModel = {
  findByOrderId(orderId) {
    return getDb().prepare('SELECT * FROM payments WHERE razorpay_order_id = ?').get(orderId);
  },

  findById(id) {
    return getDb().prepare('SELECT * FROM payments WHERE id = ?').get(id);
  },

  listForUser(userId) {
    return getDb()
      .prepare('SELECT * FROM payments WHERE user_id = ? ORDER BY created_at DESC, id DESC')
      .all(userId);
  },

  create({
    userId = null,
    feeId = null,
    paymentType,
    itemName,
    buyerName,
    buyerEmail,
    buyerPhone,
    amountInr,
    razorpayOrderId,
    metadata = {},
  }) {
    const res = getDb()
      .prepare(
        `INSERT INTO payments (
           user_id, fee_id, payment_type, item_name, buyer_name, buyer_email, buyer_phone,
           amount_inr, razorpay_order_id, status, metadata_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'created', ?)`
      )
      .run(
        userId,
        feeId,
        paymentType,
        itemName,
        buyerName,
        buyerEmail,
        buyerPhone,
        amountInr,
        razorpayOrderId,
        JSON.stringify(metadata)
      );
    return this.findById(res.lastInsertRowid);
  },

  markPaid({ orderId, paymentId, signature, method, receiptPath }) {
    getDb()
      .prepare(
        `UPDATE payments
         SET razorpay_payment_id = ?, razorpay_signature = ?, method = ?, status = 'paid',
             receipt_path = ?, paid_at = datetime('now')
         WHERE razorpay_order_id = ?`
      )
      .run(paymentId, signature, method || 'razorpay', receiptPath, orderId);
    return this.findByOrderId(orderId);
  },

  markFailed({ orderId, paymentId = null, method = null }) {
    getDb()
      .prepare(
        `UPDATE payments
         SET razorpay_payment_id = COALESCE(?, razorpay_payment_id),
             method = COALESCE(?, method),
             status = 'failed'
         WHERE razorpay_order_id = ? AND status != 'paid'`
      )
      .run(paymentId, method, orderId);
    return this.findByOrderId(orderId);
  },

  updateReceiptPath(orderId, receiptPath) {
    getDb().prepare('UPDATE payments SET receipt_path = ? WHERE razorpay_order_id = ?').run(receiptPath, orderId);
    return this.findByOrderId(orderId);
  },
};

import crypto from 'node:crypto';
import fs from 'node:fs';
import Razorpay from 'razorpay';
import { z } from 'zod';
import { getDb } from '../config/db.js';
import { getPaymentSecret, getUploadsSubdir, getWebhookSecret } from '../config/env.js';
import { FeeModel } from '../models/Fee.js';
import { PaymentModel } from '../models/Payment.js';
import { getProductAvailability, listStoreProducts, PRODUCT_CATALOG } from '../utils/productCatalog.js';
import { isPathInsideDir } from '../utils/pathSafety.js';
import { streamProductFulfillmentPdf } from '../utils/productFulfillmentPdf.js';
import { generatePaymentReceiptPdf } from '../utils/receiptPdf.js';

export { PRODUCT_CATALOG };

const feeOrderSchema = z.strictObject({
  feeId: z.number().int().positive(),
});

const productOrderSchema = z.strictObject({
  productSlug: z.string().trim().min(2).max(96).regex(/^[a-z0-9-]+$/),
  buyerName: z.string().trim().min(2, 'Buyer name is required').max(120),
  buyerEmail: z.string().trim().email('Valid email is required').max(254),
  buyerPhone: z.string().trim().regex(/^[0-9]{10}$/, '10-digit mobile number required'),
});

const verifySchema = z.strictObject({
  razorpay_order_id: z.string().trim().min(3).max(128),
  razorpay_payment_id: z.string().trim().min(3).max(128),
  razorpay_signature: z.string().trim().min(10).max(128),
  method: z.string().trim().max(40).optional(),
});

function isSandboxMode() {
  const keyId = process.env.RAZORPAY_KEY_ID || '';
  return !keyId || keyId === 'rzp_test_sva_demo_key';
}

async function createGatewayOrder({ amountInr, receiptTag, notes }) {
  const amountPaise = Math.round(Number(amountInr) * 100);
  if (isSandboxMode()) {
    return {
      mode: 'sandbox',
      keyId: 'rzp_test_sva_demo_key',
      orderId: `order_sva_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      amountPaise,
      amountInr,
      currency: 'INR',
    };
  }
  const rzp = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: getPaymentSecret(),
  });
  const order = await rzp.orders.create({
    amount: amountPaise,
    currency: 'INR',
    receipt: receiptTag,
    notes,
  });
  return {
    mode: 'razorpay',
    keyId: process.env.RAZORPAY_KEY_ID,
    orderId: order.id,
    amountPaise: order.amount,
    amountInr,
    currency: order.currency,
  };
}

export function signFulfillmentToken(orderId) {
  return crypto
    .createHmac('sha256', getPaymentSecret())
    .update(`fulfill:${orderId}`)
    .digest('hex');
}

export function signReceiptToken(orderId) {
  return crypto
    .createHmac('sha256', getPaymentSecret())
    .update(`receipt:${orderId}`)
    .digest('hex');
}

function verifyToken(expected, token) {
  if (!token) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(token), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verifyFulfillmentToken(orderId, token) {
  return verifyToken(signFulfillmentToken(orderId), token);
}

function verifyReceiptToken(orderId, token) {
  return verifyToken(signReceiptToken(orderId), token);
}

export function verifyRazorpaySignature(orderId, paymentId, signature) {
  const expected = crypto
    .createHmac('sha256', getPaymentSecret())
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature || ''), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function finalizePaidOrder(paymentRecord, { paymentId, signature, method }) {
  const db = getDb();
  let lockedPayment = null;
  let alreadyPaid = false;

  db.exec('BEGIN IMMEDIATE;');
  try {
    const current = db
      .prepare('SELECT * FROM payments WHERE razorpay_order_id = ?')
      .get(paymentRecord.razorpay_order_id);
    if (!current) {
      db.exec('ROLLBACK;');
      return { notFound: true };
    }
    if (current.status === 'paid') {
      db.exec('COMMIT;');
      alreadyPaid = true;
      lockedPayment = current;
    } else {
      const receiptNo = `SVA-RCP-${String(current.id).padStart(5, '0')}`;
      if (current.fee_id) {
        const feeUpd = db
          .prepare("UPDATE fees SET status = 'paid', paid_at = datetime('now'), receipt_no = ? WHERE id = ? AND status != 'paid'")
          .run(receiptNo, current.fee_id);
        if (feeUpd.changes !== 1) {
          db.exec('ROLLBACK;');
          return { feeConflict: true };
        }
        db.prepare(
          "UPDATE payments SET status = 'failed' WHERE fee_id = ? AND razorpay_order_id != ? AND status = 'created'"
        ).run(current.fee_id, current.razorpay_order_id);
      }

      db.prepare(
        `UPDATE payments
         SET razorpay_payment_id = ?, razorpay_signature = ?, method = ?, status = 'paid', paid_at = datetime('now')
         WHERE razorpay_order_id = ? AND status != 'paid'`
      ).run(paymentId, signature, method || 'razorpay', current.razorpay_order_id);

      lockedPayment = db
        .prepare('SELECT * FROM payments WHERE razorpay_order_id = ?')
        .get(current.razorpay_order_id);
      db.exec('COMMIT;');
    }
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  if (alreadyPaid) {
    return { payment: lockedPayment };
  }

  const { filePath } = await generatePaymentReceiptPdf(lockedPayment);
  const updated = PaymentModel.updateReceiptPath(lockedPayment.razorpay_order_id, filePath);
  return { payment: updated };
}

export async function createFeeOrder(req, res) {
  const parsed = feeOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Valid fee installment ID required' });
  }
  const fee = FeeModel.findById(parsed.data.feeId);
  if (!fee || fee.student_id !== req.user.id) {
    return res.status(404).json({ error: 'Fee installment not found' });
  }
  if (fee.status === 'paid') {
    return res.status(400).json({ error: 'This fee installment is already paid' });
  }

  const order = await createGatewayOrder({
    amountInr: fee.amount_inr,
    receiptTag: `fee_${fee.id}_${Date.now()}`,
    notes: { studentId: String(req.user.id), feeId: String(fee.id) },
  });

  PaymentModel.create({
    userId: req.user.id,
    feeId: fee.id,
    paymentType: 'fee',
    itemName: `${fee.label} (${fee.academic_year})`,
    buyerName: req.user.name,
    buyerEmail: req.user.email,
    buyerPhone: req.user.phone,
    amountInr: fee.amount_inr,
    razorpayOrderId: order.orderId,
    metadata: { feeId: fee.id, regNo: req.user.reg_no },
  });

  return res.status(201).json(order);
}

export async function getStoreCatalog(_req, res) {
  return res.json({ products: await listStoreProducts() });
}

export async function createProductOrder(req, res) {
  const parsed = productOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid order details' });
  }
  const product = Object.hasOwn(PRODUCT_CATALOG, parsed.data.productSlug) ? PRODUCT_CATALOG[parsed.data.productSlug] : null;
  if (!product) {
    return res.status(404).json({ error: 'Product not found' });
  }
  const availability = await getProductAvailability(parsed.data.productSlug);
  if (!availability.available) {
    return res.status(409).json({
      error: availability.reason || 'Product is currently unavailable for purchase',
      code: 'PRODUCT_UNAVAILABLE',
      productSlug: parsed.data.productSlug,
    });
  }

  const order = await createGatewayOrder({
    amountInr: product.priceInr,
    receiptTag: `prod_${parsed.data.productSlug}_${Date.now()}`,
    notes: { productSlug: parsed.data.productSlug },
  });

  PaymentModel.create({
    userId: req.user?.id || null,
    feeId: null,
    paymentType: 'product',
    itemName: product.name,
    buyerName: parsed.data.buyerName,
    buyerEmail: parsed.data.buyerEmail,
    buyerPhone: parsed.data.buyerPhone,
    amountInr: product.priceInr,
    razorpayOrderId: order.orderId,
    metadata: { productSlug: parsed.data.productSlug },
  });

  return res.status(201).json(order);
}

export async function verifyPayment(req, res) {
  const parsed = verifySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid payment verification payload' });
  }
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, method } = parsed.data;
  const payment = PaymentModel.findByOrderId(razorpay_order_id);
  if (!payment) {
    return res.status(404).json({ error: 'Order not found' });
  }

  if (!verifyRazorpaySignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
    return res.status(400).json({ error: 'Invalid Razorpay payment signature' });
  }

  const result = await finalizePaidOrder(payment, {
    paymentId: razorpay_payment_id,
    signature: razorpay_signature,
    method,
  });
  if (result.feeConflict) {
    return res.status(409).json({ error: 'This fee installment has already been paid.' });
  }
  const finalized = result.payment;

  const receiptUrl =
    finalized.payment_type === 'product'
      ? `/api/payments/receipt/${encodeURIComponent(finalized.razorpay_order_id)}?token=${encodeURIComponent(signReceiptToken(finalized.razorpay_order_id))}`
      : `/api/payments/receipt/${encodeURIComponent(finalized.razorpay_order_id)}`;

  return res.json({
    message: 'Payment verified and recorded',
    payment: finalized,
    receiptUrl,
    fulfillmentUrl:
      finalized.payment_type === 'product'
        ? `/api/payments/fulfillment/${encodeURIComponent(finalized.razorpay_order_id)}?token=${encodeURIComponent(signFulfillmentToken(finalized.razorpay_order_id))}`
        : null,
  });
}

export async function testCompletePayment(req, res) {
  if (process.env.NODE_ENV !== 'test' || !isSandboxMode()) {
    return res.status(403).json({ error: 'Simulated payment test-complete is disabled outside automated test runs' });
  }
  const orderId = String(req.body?.razorpay_order_id || '').trim();
  const method = String(req.body?.method || 'upi').trim();
  const payment = PaymentModel.findByOrderId(orderId);
  if (!payment) {
    return res.status(404).json({ error: 'Order not found' });
  }

  const paymentId = `pay_test_${crypto.randomBytes(6).toString('hex')}`;
  const signature = crypto
    .createHmac('sha256', getPaymentSecret())
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  const result = await finalizePaidOrder(payment, { paymentId, signature, method });
  if (result.feeConflict) {
    return res.status(409).json({ error: 'This fee installment has already been paid.' });
  }
  const finalized = result.payment;
  const receiptUrl =
    finalized.payment_type === 'product'
      ? `/api/payments/receipt/${encodeURIComponent(finalized.razorpay_order_id)}?token=${encodeURIComponent(signReceiptToken(finalized.razorpay_order_id))}`
      : `/api/payments/receipt/${encodeURIComponent(finalized.razorpay_order_id)}`;

  return res.json({
    message: 'Sandbox payment verified and receipt generated',
    payment: finalized,
    receiptUrl,
    fulfillmentUrl:
      finalized.payment_type === 'product'
        ? `/api/payments/fulfillment/${encodeURIComponent(finalized.razorpay_order_id)}?token=${encodeURIComponent(signFulfillmentToken(finalized.razorpay_order_id))}`
        : null,
  });
}

export async function handleWebhook(req, res) {
  const webhookSecret = getWebhookSecret();
  const signature = req.headers['x-razorpay-signature'];
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));

  const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature || ''), 'utf8');

  if (!signature || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(400).json({ error: 'Invalid webhook signature' });
  }

  let event;
  try {
    event = Buffer.isBuffer(req.body) ? JSON.parse(rawBody.toString('utf8')) : req.body;
  } catch {
    return res.status(400).json({ error: 'Invalid webhook JSON payload' });
  }

  const webhookEventId = String(req.headers['x-razorpay-event-id'] || '').trim();
  if (webhookEventId) {
    const seen = getDb()
      .prepare('SELECT 1 FROM processed_webhooks WHERE event_id = ?')
      .get(webhookEventId);
    if (seen) {
      return res.json({ status: 'ok', duplicate: true });
    }
  }

  if (event?.event === 'payment.captured') {
    const entity = event.payload?.payment?.entity;
    const orderId = entity?.order_id;
    const paymentId = entity?.id;
    if (orderId && paymentId) {
      const payment = PaymentModel.findByOrderId(orderId);
      if (payment && payment.status !== 'paid') {
        const expectedPaise = Math.round(Number(payment.amount_inr) * 100);
        if (typeof entity.amount === 'number' && entity.amount !== expectedPaise) {
          return res.status(400).json({ error: 'Payment amount mismatch' });
        }
        await finalizePaidOrder(payment, {
          paymentId,
          signature: String(signature),
          method: entity.method || 'razorpay_webhook',
        });
      }
    }
  } else if (event?.event === 'payment.failed') {
    const entity = event.payload?.payment?.entity;
    const orderId = entity?.order_id;
    const paymentId = entity?.id || null;
    if (orderId) {
      PaymentModel.markFailed({ orderId, paymentId, method: entity?.method || null });
    }
  }

  if (webhookEventId) {
    getDb()
      .prepare('INSERT OR IGNORE INTO processed_webhooks (event_id, event_type) VALUES (?, ?)')
      .run(webhookEventId, String(event?.event || 'unknown'));
  }

  return res.json({ status: 'ok' });
}

export async function downloadReceipt(req, res) {
  const orderId = String(req.params.orderId || '').trim();
  const token = String(req.query.token || '').trim();
  const payment = PaymentModel.findByOrderId(orderId);
  if (!payment || payment.status !== 'paid') {
    return res.status(404).json({ error: 'Paid receipt not found' });
  }

  const isOwnerOrAdmin =
    req.user &&
    ((payment.user_id && req.user.id === payment.user_id) ||
      ['admin', 'reception'].includes(req.user.role));

  if (payment.payment_type === 'fee') {
    if (!isOwnerOrAdmin) {
      return res.status(403).json({ error: 'Unauthorized to download this fee receipt' });
    }
  } else if (!isOwnerOrAdmin && !verifyReceiptToken(orderId, token)) {
    return res.status(403).json({ error: 'Valid receipt token required' });
  }

  const receiptsDir = getUploadsSubdir('receipts');
  const safePath =
    payment.receipt_path &&
    isPathInsideDir(receiptsDir, payment.receipt_path) &&
    fs.existsSync(payment.receipt_path)
      ? payment.receipt_path
      : null;

  if (!safePath) {
    const generated = await generatePaymentReceiptPdf(payment);
    return res.download(generated.filePath, `SVA_Receipt_${orderId}.pdf`);
  }
  return res.download(safePath, `SVA_Receipt_${orderId}.pdf`);
}

export function downloadFulfillment(req, res) {
  const orderId = String(req.params.orderId || '').trim();
  const token = String(req.query.token || '').trim();
  const payment = PaymentModel.findByOrderId(orderId);
  if (!payment || payment.status !== 'paid' || payment.payment_type !== 'product') {
    return res.status(404).json({ error: 'Paid product order not found' });
  }
  const authorizedUser =
    req.user &&
    ((payment.user_id && req.user.id === payment.user_id) || req.user.role === 'admin');
  if (!authorizedUser && !verifyFulfillmentToken(orderId, token)) {
    return res.status(403).json({ error: 'Valid fulfillment token required' });
  }

  return streamProductFulfillmentPdf(res, payment);
}

import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { getUploadsSubdir } from '../config/env.js';
import { formatIstDateTime } from './istTime.js';

export function generatePaymentReceiptPdf(payment) {
  const receiptsDir = getUploadsSubdir('receipts');
  fs.mkdirSync(receiptsDir, { recursive: true });
  const safeOrderId = String(payment.razorpay_order_id).replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `receipt_${safeOrderId}.pdf`;
  const filePath = path.join(receiptsDir, filename);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);

    // Header
    doc
      .rect(0, 0, 595, 110)
      .fill('#0a2463');

    doc
      .fillColor('#ffffff')
      .fontSize(22)
      .font('Helvetica-Bold')
      .text('SCIENCE VISION ACADEMY', 50, 32);

    doc
      .fillColor('#ff6b35')
      .fontSize(11)
      .font('Helvetica')
      .text('Back Gate of Holy Cross College, Banaras Road, Gandhinagar, Ambikapur (C.G.)', 50, 62);

    doc
      .fillColor('#e2e8f0')
      .fontSize(10)
      .text('Phone: 9669608490 | 9399248499  •  Email: support@sciencevisionacademy.com', 50, 80);

    // Receipt Title
    doc
      .fillColor('#0a2463')
      .fontSize(18)
      .font('Helvetica-Bold')
      .text('OFFICIAL PAYMENT RECEIPT', 50, 140);

    doc
      .moveTo(50, 166)
      .lineTo(545, 166)
      .strokeColor('#ff6b35')
      .lineWidth(2)
      .stroke();

    const receiptNo = `SVA-RCP-${String(payment.id).padStart(5, '0')}`;
    const paidDate = formatIstDateTime(payment.paid_at);
    const methodRaw = String(payment.method || '').toLowerCase();
    const isOfflineCounter =
      ['cash', 'upi_desk', 'cheque'].includes(methodRaw) ||
      String(payment.razorpay_order_id || '').startsWith('DESK-');

    const methodLabels = {
      cash: 'CASH (RECEPTION COUNTER)',
      upi_desk: 'UPI (DESK QR)',
      cheque: 'CHEQUE',
    };
    const methodDisplay = methodLabels[methodRaw] || (payment.method || 'Razorpay Online').toUpperCase();

    const rows = [
      ['Receipt Number', receiptNo],
      ['Payment Date', paidDate],
      ['Student / Buyer Name', payment.buyer_name || 'Student'],
      ['Email', payment.buyer_email || '—'],
      ['Phone', payment.buyer_phone || '—'],
      ['Payment For', payment.item_name],
      ['Category', payment.payment_type === 'fee' ? 'Academy Tuition Fee' : 'Study Material / Product'],
      ['Payment Method', methodDisplay],
      [isOfflineCounter ? 'Counter Reference ID' : 'Razorpay Order ID', payment.razorpay_order_id],
      [
        isOfflineCounter ? 'Transaction / Cheque Ref' : 'Razorpay Payment ID',
        payment.razorpay_payment_id || (isOfflineCounter ? 'Counter Verified' : '—'),
      ],
      ['Status', (payment.status || 'paid').toUpperCase()],
    ];

    let y = 190;
    for (const [label, value] of rows) {
      doc
        .fillColor('#4a5568')
        .font('Helvetica-Bold')
        .fontSize(11)
        .text(label, 50, y, { width: 180 });
      doc
        .fillColor('#1a202c')
        .font('Helvetica')
        .fontSize(11)
        .text(String(value), 240, y, { width: 300 });
      y += 26;
    }

    // Amount Box
    doc
      .rect(50, y + 15, 495, 55)
      .fill('#f7f9fc');
    doc
      .fillColor('#0a2463')
      .font('Helvetica-Bold')
      .fontSize(14)
      .text('Total Amount Paid', 70, y + 34);
    doc
      .fillColor('#ff6b35')
      .font('Helvetica-Bold')
      .fontSize(18)
      .text(`INR ${Number(payment.amount_inr).toLocaleString('en-IN')}.00`, 340, y + 31, { align: 'right', width: 185 });

    // Footer
    doc
      .fillColor('#718096')
      .font('Helvetica')
      .fontSize(9)
      .text(
        isOfflineCounter
          ? 'This is an official computer-generated receipt recorded at the Science Vision Academy Reception Counter.'
          : 'This is a computer-generated receipt verified via Razorpay payment signature.',
        50,
        760,
        { align: 'center', width: 495 }
      );

    doc.end();
    stream.on('finish', () => resolve({ filename, filePath, receiptNo }));
    stream.on('error', reject);
  });
}

import nodemailer from 'nodemailer';

let cachedTransporter = null;
let cachedTransportKey = '';

function getTransporter() {
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    const key = `${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 587}:${process.env.SMTP_USER}:${process.env.SMTP_PASS}`;
    if (cachedTransporter && cachedTransportKey === key) return cachedTransporter;
    cachedTransportKey = key;
    cachedTransporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 8000,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
    return cachedTransporter;
  }
  return null;
}

let testMailObserver = null;

export function setTestMailObserver(observerFn) {
  if (process.env.NODE_ENV !== 'test') {
    testMailObserver = null;
    return;
  }
  testMailObserver = typeof observerFn === 'function' ? observerFn : null;
}

export async function sendMail({ to, subject, text, html }) {
  if (process.env.NODE_ENV === 'test' && testMailObserver) {
    testMailObserver({ to, subject, text, html });
  }
  const transporter = getTransporter();
  const from = process.env.SMTP_FROM || 'Science Vision Academy <no-reply@sciencevisionacademy.in>';
  if (!transporter) {
    if (process.env.NODE_ENV === 'development') {
      if (process.env.DEV_MAIL_LOG_BODY === 'true') {
        console.info(`[MAIL-DEV] To: ${to} | Subject: ${subject}\n${text}`);
      } else {
        console.info('[MAIL-DEV] Email not delivered because SMTP is not configured.');
      }
    } else if (process.env.NODE_ENV !== 'test') {
      console.warn('SMTP is not configured; email was not delivered.');
    }
    return {
      delivered: false,
      mode: process.env.NODE_ENV === 'development' && process.env.DEV_MAIL_LOG_BODY === 'true' ? 'dev-log' : 'suppressed',
    };
  }
  const info = await transporter.sendMail({ from, to, subject, text, html });
  return { delivered: true, messageId: info.messageId };
}

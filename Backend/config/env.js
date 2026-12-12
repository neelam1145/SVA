import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTodayIstDate } from '../utils/istTime.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..');

const INSECURE_JWT_VALUES = new Set([
  '',
  'replace-with-64-char-random-secret',
  'sva_dev_jwt_secret_change_in_production',
  'sva_dev_jwt_secret_change_in_production_2026_9f3c2a1b8d',
]);

const INSECURE_RAZORPAY_KEYS = new Set([
  '',
  'rzp_test_sva_demo_key',
  'rzp_live_xxxxxxxxxxxx',
]);

const INSECURE_RAZORPAY_SECRETS = new Set([
  '',
  'rzp_test_sva_demo_secret',
  'sva_webhook_secret_dev',
  'xxxxxxxxxxxxxxxxxxxx',
]);

export const INSECURE_DEMO_PASSWORDS = new Set([
  'sva@2026',
  'faculty@2026',
  'reception@2026',
  'admin@2026',
  'password',
  '12345678',
  'admin123',
]);

export function isStaging() {
  return (
    String(process.env.APP_ENV || '').trim().toLowerCase() === 'staging' ||
    process.env.NODE_ENV === 'staging'
  );
}

export function isProduction() {
  return (process.env.NODE_ENV === 'production' || process.env.APP_ENV?.trim().toLowerCase() === 'production') && !isStaging();
}

export function isDeployedEnv() {
  return isProduction() || isStaging();
}

export function getUploadsDir() {
  const configured = String(process.env.UPLOADS_DIR || '').trim();
  if (!configured) return path.resolve(backendRoot, 'uploads');
  return path.isAbsolute(configured) ? configured : path.resolve(backendRoot, configured);
}

export function getUploadsSubdir(folder) {
  return path.join(getUploadsDir(), folder);
}

export function getBackupDir(dbPath = '') {
  const configured = String(process.env.BACKUP_DIR || '').trim();
  if (configured) {
    return path.isAbsolute(configured) ? configured : path.resolve(backendRoot, configured);
  }
  const resolvedDb = String(dbPath || process.env.DB_PATH || '').trim();
  if (isDeployedEnv() && resolvedDb && resolvedDb !== ':memory:') {
    const absDb = path.isAbsolute(resolvedDb) ? resolvedDb : path.resolve(backendRoot, resolvedDb);
    return path.join(path.dirname(absDb), 'backups');
  }
  return path.resolve(backendRoot, 'backups');
}

export function getOffsiteBackupDir() {
  const configured = String(process.env.OFFSITE_BACKUP_DIR || '').trim();
  if (!configured) return null;
  return path.isAbsolute(configured) ? configured : path.resolve(backendRoot, configured);
}

export function getLoginAuditRetentionDays() {
  const raw = Number(process.env.LOGIN_AUDIT_RETENTION_DAYS || 90);
  return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 90;
}

export function getCampusEntryRetentionDays() {
  const raw = Number(process.env.CAMPUS_ENTRY_RETENTION_DAYS || 180);
  return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 180;
}

const localSecrets = new Map();

function fallbackSecret(name, testValue) {
  if (isDeployedEnv()) throw new Error(`FATAL: Missing or invalid ${name} in deployed environment.`);
  if (process.env.NODE_ENV === 'test') return testValue;
  if (!localSecrets.has(name)) localSecrets.set(name, randomBytes(32).toString('hex'));
  return localSecrets.get(name);
}

export function getPaymentSecret() {
  const key = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (key && !INSECURE_RAZORPAY_SECRETS.has(key)) return key;
  return fallbackSecret('RAZORPAY_KEY_SECRET', 'rzp_test_sva_demo_secret');
}

export function getWebhookSecret() {
  const key = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (key && !INSECURE_RAZORPAY_SECRETS.has(key)) return key;
  return fallbackSecret('RAZORPAY_WEBHOOK_SECRET', 'sva_webhook_secret_dev');
}

export function getJwtSecret() {
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (isDeployedEnv()) {
    if (!secret || secret.length < 32 || INSECURE_JWT_VALUES.has(secret)) {
      throw new Error('FATAL: JWT_SECRET must be a unique secret of at least 32 characters in deployed environments.');
    }
  }
  if (!INSECURE_JWT_VALUES.has(secret)) return secret;
  return fallbackSecret('JWT_SECRET', 'sva_dev_jwt_secret_change_in_production');
}

export function httpOrigin(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.host.includes('*')) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function parseAllowedOrigins() {
  const raw = process.env.CORS_ORIGIN || 'http://localhost:4500,http://127.0.0.1:4500,http://localhost:8080';
  return raw.split(',').map(httpOrigin).filter(Boolean);
}

export function getAppOrigin() {
  return httpOrigin(process.env.APP_BASE_URL) || parseAllowedOrigins()[0] || 'http://localhost:4500';
}

export function isCookieSecure() {
  if (isDeployedEnv() && process.env.COOKIE_SECURE !== 'true') {
    throw new Error('FATAL: COOKIE_SECURE must be set to "true" in deployed environments.');
  }
  return process.env.COOKIE_SECURE === 'true';
}

function isPlaceholderOrTestValue(val) {
  const s = String(val || '').trim();
  if (!s) return true;
  if (/^x{4,}$/i.test(s) || /^rzp_(live|test)_x+$/i.test(s)) return true;
  if (/(demo|placeholder|replace-with|changeme|sva_dev|webhook_secret_dev)/i.test(s)) return true;
  return false;
}

export function mfaKey() {
  const key = process.env.MFA_ENCRYPTION_KEY?.trim();
  if (!key && !isDeployedEnv()) return null;
  if (!/^[a-f0-9]{64}$/i.test(key || '') || key.toLowerCase() === getJwtSecret().toLowerCase() || /^(.)\1+$/.test(key)) {
    throw new Error('MFA_ENCRYPTION_KEY must be an independent 32-byte hex key.');
  }
  return Buffer.from(key, 'hex');
}

export function validateProductionConfig() {
  if (!isDeployedEnv()) return;
  const stagingMode = isStaging();

  getJwtSecret();
  isCookieSecure();

  const appBaseUrl = String(process.env.APP_BASE_URL || '').trim();
  if (!httpOrigin(appBaseUrl)?.startsWith('https://')) {
    throw new Error('FATAL: APP_BASE_URL must be an explicit HTTPS URL in production.');
  }

  const corsOrigin = String(process.env.CORS_ORIGIN || '').trim();
  if (!corsOrigin || corsOrigin.split(',').some((value) => !httpOrigin(value))) {
    throw new Error('FATAL: CORS_ORIGIN must list explicit trusted origin(s) in production.');
  }

  const rzpKey = String(process.env.RAZORPAY_KEY_ID || '').trim();
  const rzpSecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
  const webhookSecret = String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();

  const requiredPrefix = stagingMode ? 'rzp_test_' : 'rzp_live_';
  const disallowedPrefix = stagingMode ? /^rzp_live_/i : /^rzp_test_/i;
  if (!rzpKey || disallowedPrefix.test(rzpKey)) {
    throw new Error(
      stagingMode
        ? 'FATAL: Razorpay live keys (rzp_live_*) are not allowed in staging; configure non-placeholder rzp_test_* credentials.'
        : 'FATAL: Razorpay test keys (rzp_test_*) are not allowed in production; set a live rzp_live_* key.'
    );
  }
  if (
    !rzpKey.startsWith(requiredPrefix) ||
    rzpKey.length < 16 ||
    isPlaceholderOrTestValue(rzpKey) ||
    rzpSecret.length < 12 ||
    isPlaceholderOrTestValue(rzpSecret) ||
    webhookSecret.length < 12 ||
    isPlaceholderOrTestValue(webhookSecret) ||
    INSECURE_RAZORPAY_KEYS.has(rzpKey) ||
    INSECURE_RAZORPAY_SECRETS.has(rzpSecret) ||
    INSECURE_RAZORPAY_SECRETS.has(webhookSecret)
  ) {
    throw new Error(
      `FATAL: ${stagingMode ? 'Staging' : 'Live'} RAZORPAY_KEY_ID (${requiredPrefix}*), RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET must be non-placeholder credentials.`
    );
  }

  if (String(process.env.SMTP_PASS || '').trim() === 'app-password') {
    throw new Error('FATAL: SMTP_PASS cannot use example placeholder value in production.');
  }

  const smtpRequired = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'STAFF_NOTIFY_EMAIL'];
  const missingSmtp = smtpRequired.filter((key) => !String(process.env[key] || '').trim());
  if (missingSmtp.length) {
    throw new Error(`FATAL: Missing production SMTP configuration: ${missingSmtp.join(', ')}`);
  }

  mfaKey();
  sessionMinutes('STAFF_IDLE_MINUTES', 30);
  sessionMinutes('STAFF_SESSION_MINUTES', 480);
  sessionMinutes('PORTAL_IDLE_MINUTES', 1440);
  const storageProvider = String(process.env.STORAGE_PROVIDER || 'local').trim().toLowerCase();
  if (storageProvider !== 'local') {
    throw new Error(`FATAL: Unsupported STORAGE_PROVIDER="${storageProvider}". Only "local" persistent volume storage is currently implemented.`);
  }

  const backupSyncToken = String(process.env.BACKUP_SYNC_TOKEN || '').trim();
  if (backupSyncToken && (backupSyncToken.length < 32 || isPlaceholderOrTestValue(backupSyncToken))) {
    throw new Error('FATAL: BACKUP_SYNC_TOKEN must be at least 32 characters and non-placeholder when configured.');
  }
}

export function sessionMinutes(name, defaultMinutes) {
  const value = Number(process.env[name] || defaultMinutes);
  if (!Number.isInteger(value) || value < 1 || value > 43200) {
    throw new Error(name + ' must be between 1 and 43200 minutes.');
  }
  return value;
}

export function getAcademicYear() {
  const configured = String(process.env.ACADEMIC_YEAR || '').trim();
  if (/^\d{4}-\d{2}$/.test(configured)) {
    return configured;
  }
  const today = getTodayIstDate();
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${String(startYear + 1).slice(2)}`;
}

export function assertStrongBootstrapPassword(password, label = 'Password') {
  const val = String(password || '');
  if (val.length < 16 || INSECURE_DEMO_PASSWORDS.has(val.toLowerCase())) {
    throw new Error(`FATAL: ${label} must be at least 16 characters and must not match default demo passwords in production.`);
  }
  return val;
}

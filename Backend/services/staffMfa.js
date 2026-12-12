import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { Secret, TOTP } from 'otpauth';
import { getDb } from '../config/db.js';
import { mfaKey } from '../config/env.js';
import { UserModel } from '../models/User.js';

const digest = value => createHash('sha256').update(value).digest('hex');

export function recordSecurityEvent(userId, event) {
  getDb().prepare('INSERT INTO security_events (user_id, event) VALUES (?, ?)').run(userId, event);
}

function encryptSecret(secret, id) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', mfaKey(), iv);
  cipher.setAAD(Buffer.from('sva-mfa:' + id));
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
}

function decryptSecret(encoded, id) {
  const bytes = Buffer.from(encoded, 'base64');
  const cipher = createDecipheriv('aes-256-gcm', mfaKey(), bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from('sva-mfa:' + id));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
}

export function verifyEnrollmentKey() {
  const key = mfaKey();
  const records = getDb().prepare('SELECT user_id, encrypted_secret FROM staff_mfa').all();
  for (const record of records) {
    try {
      if (!key) throw new Error();
      decryptSecret(record.encrypted_secret, record.user_id);
    } catch {
      throw new Error('Cannot read staff MFA enrollment. Restore the original MFA_ENCRYPTION_KEY and check database integrity.');
    }
  }
}

export function needsMfa(user) {
  if (!['admin', 'reception'].includes(user.role)) return false;
  if (mfaKey()) return true;
  // A previously enrolled account must stay protected even in a local restore.
  return Boolean(getDb().prepare('SELECT 1 FROM staff_mfa WHERE user_id = ?').get(user.id));
}

function issueChallenge(user, setup) {
  const db = getDb();
  const token = randomBytes(32).toString('hex');
  const secret = setup ? new Secret({ size: 20 }).base32 : null;
  const now = Date.now();
  db.prepare('DELETE FROM login_challenges WHERE expires_at <= ? OR user_id = ?').run(now, user.id);
  db.prepare(`INSERT INTO login_challenges(token_hash, user_id, token_version, setup_secret, expires_at)
              VALUES (?, ?, ?, ?, ?)`).run(digest(token), user.id, user.token_version,
                setup ? encryptSecret(secret, user.id) : null, now + 300_000);
  return { challenge: token, setupKey: secret };
}

export function beginMfa(user) {
  const enrolled = getDb().prepare('SELECT 1 FROM staff_mfa WHERE user_id = ?').get(user.id);
  return issueChallenge(user, !enrolled);
}

function activate(user, encrypted, counter) {
  const db = getDb();
  db.prepare(`INSERT INTO staff_mfa(user_id, encrypted_secret, last_counter) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET encrypted_secret=excluded.encrypted_secret,
    last_counter=excluded.last_counter`).run(user.id, encrypted, counter);
  db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').run(user.id);
  const codes = Array.from({ length: 8 }, () => randomBytes(10).toString('hex'));
  const store = db.prepare('INSERT INTO recovery_codes(user_id, code_hash) VALUES (?, ?)');
  for (const code of codes) store.run(user.id, digest(code));
  UserModel.incrementTokenVersion(user.id);
  recordSecurityEvent(user.id, 'mfa_enrolled');
  return codes;
}

function consumeChallenge(token, code) {
  const db = getDb();
  const challenge = db.prepare(`UPDATE login_challenges SET attempts = attempts + 1
    WHERE token_hash = ? AND expires_at > ? AND attempts < 5 RETURNING *`).get(digest(token), Date.now());
  if (!challenge) return null;
  const user = UserModel.findAuthById(challenge.user_id);
  if (!user?.is_active || user.token_version !== challenge.token_version || !needsMfa(user)) return null;
  const enrolled = db.prepare('SELECT * FROM staff_mfa WHERE user_id = ?').get(user.id);
  if (!challenge.setup_secret && enrolled && /^[a-f0-9]{20}$/i.test(code)) {
    const result = db.prepare('DELETE FROM recovery_codes WHERE user_id = ? AND code_hash = ?')
      .run(user.id, digest(code.toLowerCase()));
    if (result.changes) {
      UserModel.incrementTokenVersion(user.id);
      recordSecurityEvent(user.id, 'mfa_recovery');
      return issueChallenge(UserModel.findAuthById(user.id), true);
    }
  }
  const encrypted = challenge.setup_secret || enrolled?.encrypted_secret;
  if (!encrypted || !/^\d{6}$/.test(code)) return null;
  const totp = new TOTP({ secret: Secret.fromBase32(decryptSecret(encrypted, user.id)) });
  const timestamp = Date.now();
  const delta = totp.validate({ token: code, timestamp, window: 1 });
  if (delta === null) return null;
  const counter = Math.floor(timestamp / 30000) + delta;
  let recoveryCodes;
  if (challenge.setup_secret) {
    recoveryCodes = activate(user, encrypted, counter);
  } else {
    if (counter <= enrolled.last_counter) return null;
    db.prepare('UPDATE staff_mfa SET last_counter = ? WHERE user_id = ?').run(counter, user.id);
    db.prepare('DELETE FROM login_challenges WHERE user_id = ?').run(user.id);
  }
  return { user: UserModel.findAuthById(user.id), recoveryCodes };
}

export function completeMfa(token, code) {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = consumeChallenge(token, code);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

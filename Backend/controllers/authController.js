import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getDb } from '../config/db.js';
import { beginMfa, completeMfa, needsMfa, recordSecurityEvent } from '../services/staffMfa.js';
import { getAppOrigin } from '../config/env.js';
import { LoginAuditModel } from '../models/LoginAudit.js';
import { UserModel } from '../models/User.js';
import {
  clearAuthCookie,
  setAuthCookie,
  signAuthToken,
} from '../middleware/auth.js';
import { sendMail } from '../utils/mailer.js';

const DUMMY_BCRYPT_HASH = bcrypt.hashSync('sva_constant_time_dummy_secret_value', 10);

const nonWhitespacePassword = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .max(128, 'Password must be at most 128 characters')
  .refine((v) => v.trim().length >= 12, 'Password cannot be whitespace only');

const loginSchema = z.object({
  identifier: z.string().trim().min(2, 'Registration/Employee ID or email is required').max(120),
  password: z.string().min(1, 'Password is required').max(128, 'Password too long'),
  role: z.enum(['student', 'faculty', 'reception', 'admin']).optional(),
  rememberMe: z.boolean().optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(128),
  newPassword: nonWhitespacePassword,
});

function getRequestMeta(req) {
  const ip = req.ip || req.socket?.remoteAddress || '';
  const ua = String(req.headers['user-agent'] || '').slice(0, 240);
  return { ipAddress: String(ip).slice(0, 64), userAgent: ua };
}

const forgotSchema = z.object({
  identifier: z.string().trim().min(2, 'Registration/Employee ID or email is required').max(120),
});

const resetSchema = z.object({
  token: z.string().trim().min(10, 'Invalid reset token').max(200),
  newPassword: nonWhitespacePassword,
});

export async function login(req, res) {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input' });
  }

  const { identifier, password, role, rememberMe = false } = parsed.data;
  const meta = getRequestMeta(req);
  const user = UserModel.findAuthByIdentifier(identifier);
  if (!user) {
    await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
    LoginAuditModel.log({ userId: null, identifier, event: 'login_failed', ...meta });
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) {
    LoginAuditModel.log({
      userId: user.id,
      identifier,
      regNo: user.reg_no,
      role: user.role,
      event: 'login_failed',
      ...meta,
    });
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  if (!user.is_active) {
    LoginAuditModel.log({
      userId: user.id,
      identifier,
      regNo: user.reg_no,
      role: user.role,
      event: 'login_blocked',
      ...meta,
    });
    return res.status(403).json({ error: 'Your account is disabled. Please contact the reception desk.' });
  }

  if (role === 'student' && user.role !== 'student') {
    return res.status(403).json({ error: 'Please use the Faculty login tab for staff accounts.' });
  }
  if (role === 'faculty' && (user.role === 'student' || user.role === 'reception')) {
    return res.status(403).json({ error: 'Please use the appropriate portal login tab for your account role.' });
  }
  if ((role === 'reception' || role === 'admin') && !['admin', 'reception'].includes(user.role)) {
    return res.status(403).json({ error: 'Reception & Admin Desk access requires reception or admin credentials.' });
  }

  const current = UserModel.findAuthById(user.id);
  if (!current?.is_active || current.token_version !== user.token_version) {
    return res.status(401).json({ error: 'Account changed. Please sign in again.' });
  }
  if (needsMfa(current)) return res.status(202).json(beginMfa(current));
  return finishLogin(req, res, current, rememberMe);
}

export function verifyMfa(req, res) {
  const { challenge, code } = req.body || {};
  if (typeof challenge !== 'string' || !/^[0-9a-f]{64}$/.test(challenge) ||
      typeof code !== 'string' || code.length > 32) {
    return res.status(400).json({ error: 'Invalid verification details.' });
  }
  const result = completeMfa(challenge, code.trim());
  if (!result) return res.status(401).json({ error: 'Code invalid, already used or expired. Try a fresh code or sign in again.' });
  if (result.challenge) return res.status(202).json(result);
  return finishLogin(req, res, result.user, false, true, result.recoveryCodes);
}

function finishLogin(req, res, user, rememberMe, verified = false, recoveryCodes) {
  const identifier = user.reg_no;
  const meta = getRequestMeta(req);
  UserModel.touchLastLogin(user.id);
  LoginAuditModel.log({
    userId: user.id,
    identifier,
    regNo: user.reg_no,
    role: user.role,
    event: 'login_success',
    ...meta,
  });

  const token = signAuthToken(user, rememberMe, meta.userAgent, verified);
  setAuthCookie(res, token);

  const safeUser = UserModel.findById(user.id);
  return res.json({ message: 'Login successful', user: safeUser, recoveryCodes });
}

export async function reauthenticate(req, res) {
  const password = req.body?.password;
  const account = UserModel.findAuthById(req.user.id);
  if (typeof password !== 'string' || password.length > 128 || !await bcrypt.compare(password, account.password_hash)) {
    return res.status(403).json({ error: 'Password incorrect.' });
  }
  const updated = getDb().prepare('UPDATE portal_sessions SET verified_at = ? WHERE id = ?')
    .run(Date.now(), req.portalSession.id);
  if (!updated.changes) return res.status(401).json({ error: 'Please sign in again.' });
  recordSecurityEvent(req.user.id, 'reauthenticated');
  return res.sendStatus(204);
}

export function revokeSession(req, res) {
  if (req.params.id === req.portalSession.id) return logout(req, res);
  const deleted = getDb().prepare('DELETE FROM portal_sessions WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.user.id);
  if (!deleted.changes) return res.status(404).json({ error: 'Session not found.' });
  recordSecurityEvent(req.user.id, 'session_revoked');
  return res.sendStatus(204);
}

export function logout(req, res) {
  if (req.user?.id) {
    UserModel.incrementTokenVersion(req.user.id);
    LoginAuditModel.log({
      userId: req.user.id,
      identifier: req.user.reg_no,
      regNo: req.user.reg_no,
      role: req.user.role,
      event: 'logout',
      actorId: req.user.id,
      ...getRequestMeta(req),
    });
  }
  clearAuthCookie(res);
  return res.json({ message: 'Logged out successfully' });
}

export async function changePassword(req, res) {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password payload' });
  }
  const { currentPassword, newPassword } = parsed.data;
  if (currentPassword === newPassword) {
    return res.status(400).json({ error: 'New password must be different from your current password' });
  }

  const authUser = UserModel.findAuthById(req.user.id);
  if (!authUser || !authUser.is_active) {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }

  const ok = await bcrypt.compare(currentPassword, authUser.password_hash);
  if (!ok) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  if (!UserModel.updatePassword(authUser.id, passwordHash, authUser.token_version)) {
    return res.status(409).json({ error: 'Account changed. Please sign in again.' });
  }
  const refreshed = UserModel.findAuthById(authUser.id);
  const token = signAuthToken(refreshed, false, getRequestMeta(req).userAgent, Boolean(req.portalSession.mfa_verified));
  setAuthCookie(res, token);

  LoginAuditModel.log({
    userId: authUser.id,
    identifier: authUser.reg_no,
    regNo: authUser.reg_no,
    role: authUser.role,
    event: 'password_changed',
    actorId: authUser.id,
    ...getRequestMeta(req),
  });

  return res.json({
    message: 'Password updated successfully.',
    user: UserModel.findById(authUser.id),
  });
}

export function me(req, res) {
  return res.json({ user: req.user });
}

export function session(req, res) {
  return res.json({ authenticated: Boolean(req.user), user: req.user || null });
}

export async function forgotPassword(req, res) {
  const parsed = forgotSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid identifier' });
  }

  const user = UserModel.findAuthByIdentifier(parsed.data.identifier);
  const genericMsg = 'If an account matches that ID/email, a password reset token has been generated.';
  if (!user || !user.is_active) {
    return res.json({ message: genericMsg });
  }

  const rawToken = crypto.randomBytes(24).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);

  UserModel.setResetToken(user.id, tokenHash, expiresAt);

  if (user.email) {
    const resetUrl = `${getAppOrigin()}/pages/student-login.html?resetToken=${rawToken}`;
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    const safeName = String(user.name || '').replace(/[&<>"']/g, (char) => entities[char]);
    try {
      await sendMail({
        to: user.email,
        subject: 'Science Vision Academy - Password Reset Request',
        text: `Hello ${user.name},\n\nUse this link to reset your password (valid for 30 minutes):\n${resetUrl}\n\nOr paste Reset Token: ${rawToken}\n\nIf you did not request this, please ignore this email.`,
        html: `<p>Hello ${safeName},</p><p><a href="${resetUrl}">Click here to reset your password</a> (valid for 30 minutes).</p><p>Or copy this token into the reset dialog: <code>${rawToken}</code></p><p>If you did not request this, please ignore this email.</p>`,
      });
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        console.warn('Password reset email delivery failed.');
      }
    }
  }

  return res.json({ message: genericMsg });
}

export async function resetPassword(req, res) {
  const parsed = resetSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input' });
  }

  const tokenHash = crypto.createHash('sha256').update(parsed.data.token).digest('hex');
  const user = UserModel.findByResetTokenHash(tokenHash);
  if (!user) {
    return res.status(400).json({ error: 'Invalid or expired reset token' });
  }
  if (!user.is_active) {
    return res.status(403).json({ error: 'Account is disabled. Please contact the reception desk.' });
  }

  const passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);
  if (!UserModel.updatePassword(user.id, passwordHash, user.token_version, tokenHash)) {
    return res.status(400).json({ error: 'Invalid or expired reset token' });
  }

  return res.json({ message: 'Password updated successfully. You may now log in.' });
}

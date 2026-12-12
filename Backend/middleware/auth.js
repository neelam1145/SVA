import { randomUUID } from 'node:crypto';
import { getDb } from '../config/db.js';
import { needsMfa } from '../services/staffMfa.js';
import jwt from 'jsonwebtoken';
import { getJwtSecret, isCookieSecure, sessionMinutes } from '../config/env.js';
import { UserModel } from '../models/User.js';

export const AUTH_COOKIE_NAME = 'sva_token';
const JWT_SIGN_OPTIONS = {
  algorithm: 'HS256',
  issuer: 'science-vision-academy',
  audience: 'sva-portal',
};

function isStaff(user) {
  return user.role === 'admin' || user.role === 'reception';
}

function idleWindow(user) {
  const minutes = isStaff(user) ? sessionMinutes('STAFF_IDLE_MINUTES', 30) : sessionMinutes('PORTAL_IDLE_MINUTES', 1440);
  return minutes * 60_000;
}

export function signAuthToken(user, rememberMe = false, device = '', mfaVerified = false) {
  const expiresIn = isStaff(user)
    ? sessionMinutes('STAFF_SESSION_MINUTES', 480) * 60
    : (rememberMe ? '30d' : process.env.JWT_EXPIRES_IN || '7d');
  const id = randomUUID();
  const token = jwt.sign(
    { sub: user.id, regNo: user.reg_no, role: user.role, tv: user.token_version },
    getJwtSecret(),
    { ...JWT_SIGN_OPTIONS, jwtid: id, expiresIn }
  );
  const now = Date.now();
  getDb().prepare(`INSERT INTO portal_sessions
    (id, user_id, token_version, created_at, last_seen, verified_at, expires_at, device, mfa_verified)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, user.id, user.token_version, now, now, now, jwt.decode(token).exp * 1000, device, Number(mfaVerified));
  return token;
}

export function verifyAuthToken(token) {
  const { algorithm, issuer, audience } = JWT_SIGN_OPTIONS;
  return jwt.verify(token, getJwtSecret(), { algorithms: [algorithm], issuer, audience });
}

export function setAuthCookie(res, token) {
  const maxAgeMs = jwt.decode(token).exp * 1000 - Date.now();
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isCookieSecure(),
    maxAge: maxAgeMs,
    path: '/',
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isCookieSecure(),
    path: '/',
  });
}

export function bearerToken(req) {
  return /^Bearer +([^\s]+)$/i.exec(req.headers.authorization || '')?.[1];
}

export function extractToken(req) {
  // A request exempted from cookie-origin checks must use only the explicit credential.
  return bearerToken(req) || req.cookies?.[AUTH_COOKIE_NAME] || null;
}

export function readSession(token) {
  if (!token) return null;
  let payload;
  try {
    payload = verifyAuthToken(token);
  } catch {
    return null;
  }
  if (!payload.jti) return null;
  const account = UserModel.findAuthById(payload.sub);
  if (!account?.is_active || account.token_version !== payload.tv || account.role !== payload.role) return null;
  const db = getDb();
  const session = db.prepare('SELECT * FROM portal_sessions WHERE id = ? AND user_id = ? AND token_version = ?')
    .get(payload.jti, account.id, account.token_version);
  const now = Date.now();
  if (!session || session.expires_at <= now || session.last_seen <= now - idleWindow(account)) return null;
  if (!session.mfa_verified && needsMfa(account)) return null;
  if (now - session.last_seen >= 1000) {
    db.prepare('UPDATE portal_sessions SET last_seen = ? WHERE id = ?').run(now, session.id);
  }
  return { user: UserModel.findById(account.id), session };
}

export function optionalAuth(req, _res, next) {
  const auth = readSession(extractToken(req));
  if (auth) {
    req.user = auth.user;
    req.portalSession = auth.session;
  }
  return next();
}

export function authenticate(req, res, next) {
  return optionalAuth(req, res, () => {
    if (!req.user) return res.status(401).json({ error: 'Please sign in again.' });
    return next();
  });
}

export function requireRecentAuth(req, res, next) {
  if (req.portalSession && Date.now() - req.portalSession.verified_at > 10 * 60_000) {
    return res.status(403).json({ code: 'REAUTH_REQUIRED', error: 'Confirm your password to continue.' });
  }
  return next();
}

export function listSessions(req, res) {
  const now = Date.now();
  const sessions = getDb().prepare(`SELECT id, device, created_at, last_seen, expires_at FROM portal_sessions
    WHERE user_id = ? AND token_version = ? AND expires_at > ? AND last_seen > ? ORDER BY last_seen DESC`)
    .all(req.user.id, req.portalSession.token_version, now, now - idleWindow(req.user));
  res.json({ sessions, current: req.portalSession.id });
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions for this resource' });
    }
    return next();
  };
}

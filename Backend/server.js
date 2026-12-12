import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import helmet from 'helmet';

import { verifyEnrollmentKey } from './services/staffMfa.js';
import { closeDb, getDb } from './config/db.js';
import { getJwtSecret, getUploadsSubdir, httpOrigin, isDeployedEnv, parseAllowedOrigins, validateProductionConfig } from './config/env.js';
import { handleWebhook } from './controllers/paymentController.js';
import { authenticate, AUTH_COOKIE_NAME, bearerToken, readSession } from './middleware/auth.js';
import { perMinute } from './middleware/rateLimits.js';
import { FeeModel } from './models/Fee.js';
import { asyncHandler } from './utils/asyncHandler.js';
import adminRoutes from './routes/admin.js';
import authRoutes from './routes/auth.js';
import facultyRoutes from './routes/faculty.js';
import paymentRoutes from './routes/payments.js';
import publicRoutes from './routes/public.js';
import receptionRoutes from './routes/reception.js';
import studentRoutes from './routes/student.js';
import { backupDatabase } from './scripts/backup-db.js';
import { pruneExpiredLogs } from './scripts/prune-logs.js';
import { ensureSeeded } from './scripts/seed.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.resolve(__dirname, '../Frontend');

function isTrustedOrigin(origin) {
  return Boolean(origin) && (origin === httpOrigin(process.env.APP_BASE_URL) || parseAllowedOrigins().includes(origin));
}

function enforceSameOriginForCookieAuth(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ||
      !req.cookies[AUTH_COOKIE_NAME] || bearerToken(req)) return next();

  const origin = req.get('Origin');
  const referer = req.get('Referer');
  if (req.get('Sec-Fetch-Site') === 'cross-site' ||
      (origin !== undefined && !isTrustedOrigin(origin)) ||
      (origin === undefined && referer !== undefined && !isTrustedOrigin(httpOrigin(referer)))) {
    return res.status(403).json({ error: 'Untrusted request origin' });
  }
  return next();
}

function protectDashboardPage(allowedRoles, loginRedirect = '/pages/student-login.html', { allowPaths = [] } = {}) {
  return (req, res, next) => {
    if (allowPaths.includes(req.path)) {
      return next();
    }
    if (!req.path.endsWith('.html') && req.path !== '/') {
      return next();
    }
    res.set('Cache-Control', 'private, no-store');
    const session = readSession(req.cookies?.[AUTH_COOKIE_NAME]);
    if (!session || !allowedRoles.includes(session.user.role)) return res.redirect(loginRedirect);
    return next();
  };
}

export function createApp({ seed = true } = {}) {
  validateProductionConfig();
  getJwtSecret();
  getDb();
  verifyEnrollmentKey();
  if (seed) {
    ensureSeeded();
  }

  const app = express();
  app.set('trust proxy', isDeployedEnv() ? 1 : false);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://checkout.razorpay.com'],
          scriptSrcAttr: ["'none'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com', 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://cdnjs.cloudflare.com', 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'self'"],
          frameSrc: ["'self'", 'https://www.google.com', 'https://maps.google.com', 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
          connectSrc: isDeployedEnv()
            ? ["'self'", 'https://api.razorpay.com']
            : ["'self'", 'http://localhost:4500', 'http://127.0.0.1:4500', 'https://api.razorpay.com'],
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use((_req, res, next) => {
    const started = performance.now();
    const requestId = randomUUID();
    res.set('X-Request-ID', requestId);
    res.on('finish', () => {
      const durationMs = Math.round(performance.now() - started);
      if (process.env.NODE_ENV !== 'test' && (res.statusCode >= 500 || durationMs > 2000)) {
        console.warn(JSON.stringify({ event: 'request_summary', requestId, status: res.statusCode, durationMs }));
      }
    });
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), usb=()');
    if (process.env.REPORT_INLINE_STYLES === 'true') {
      res.set('Content-Security-Policy-Report-Only', "style-src 'self' https://cdnjs.cloudflare.com https://fonts.googleapis.com; report-uri /api/style-report");
    }
    next();
  });

  app.use(
    cors({
      origin(origin, cb) {
        if (!origin || isTrustedOrigin(origin)) {
          return cb(null, true);
        }
        return cb(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    })
  );

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  }, perMinute(300));

  app.post('/api/style-report', perMinute(10), (_req, res) => {
    if (process.env.REPORT_INLINE_STYLES === 'true') console.warn('CSP: inline style report received');
    res.sendStatus(204);
  });

  // Razorpay uses raw-body HMAC rather than a browser session.
  app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), asyncHandler(handleWebhook));

  app.use(cookieParser());
  app.use('/api', enforceSameOriginForCookieAuth);
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/health', (_req, res) => {
    try {
      getDb().prepare('SELECT 1 AS ok').get();
      return res.json({ status: 'ok', db: 'connected', service: 'science-vision-academy', timestamp: new Date().toISOString() });
    } catch {
      return res.status(503).json({ status: 'error', db: 'unavailable', service: 'science-vision-academy' });
    }
  });

  app.use('/api/public', publicRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/student', studentRoutes);
  app.use('/api/faculty', facultyRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/reception', receptionRoutes);
  app.use('/api/payments', paymentRoutes);

  // Block direct unauthenticated access to payment receipts and private study materials
  app.use('/uploads/receipts', (_req, res) => {
    res.status(403).json({ error: 'Direct access to payment receipts is forbidden. Use /api/payments/receipt/:orderId.' });
  });
  app.use('/uploads/study-material', (_req, res) => {
    res.status(403).json({ error: 'Direct access to study materials is forbidden. Use /api/student/study-material/:id/download.' });
  });
  app.use('/uploads/profile-pics', authenticate, express.static(getUploadsSubdir('profile-pics'), {
    dotfiles: 'ignore',
    setHeaders: (res) => res.setHeader('Cache-Control', 'private, no-store'),
  }));

  // Strict CSP for the Reception & Admin Control Desk (zero inline scripts or handlers)
  app.use(
    '/reception',
    helmet.contentSecurityPolicy({
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        scriptSrcAttr: ["'none'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com'],
        fontSrc: ["'self'", 'https://cdnjs.cloudflare.com'],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
        connectSrc: ["'self'"],
      },
    })
  );

  // Protect server-served dashboard views
  app.use('/pages/dashboard', protectDashboardPage(['student', 'admin']));
  app.use('/pages/faculty-dashboard', protectDashboardPage(['faculty', 'admin']));
  app.use('/pages/admin-dashboard', protectDashboardPage(['admin']));
  app.use(
    '/reception',
    protectDashboardPage(['admin', 'reception'], '/reception/login.html', {
      allowPaths: ['/login.html'],
    })
  );

  app.use(
    express.static(frontendDir, {
      etag: true,
      lastModified: true,
      setHeaders(res, filePath) {
        if (/\.(html|css|js)$/i.test(filePath)) {
          if (!res.hasHeader('Cache-Control')) res.setHeader('Cache-Control', 'no-cache');
        }
      },
    })
  );

  app.use((err, _req, res, _next) => {
    if (err && err.message === 'Origin not allowed by CORS') {
      return res.status(403).json({ error: err.message });
    }
    if (err && err.message && err.message.startsWith('Unsupported file type')) {
      return res.status(400).json({ error: err.message });
    }
    if (err && err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Uploaded file exceeds size limit' });
    }
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON request.' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large.' });
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

function scheduleAutomaticBackups() {
  const defaultHours = isDeployedEnv() ? 24 : 0;
  const rawHours = process.env.AUTO_BACKUP_INTERVAL_HOURS;
  const intervalHours = rawHours !== undefined && String(rawHours).trim() !== '' ? Number(rawHours) : defaultHours;
  if (!Number.isFinite(intervalHours) || intervalHours <= 0 || process.env.NODE_ENV === 'test') {
    return null;
  }
  const intervalMs = Math.min(intervalHours * 60 * 60 * 1000, 2147483647);
  const keep = Math.max(1, Number(process.env.BACKUP_RETENTION_COUNT || 14));
  const timer = setInterval(() => {
    try {
      const backupFile = backupDatabase({ keep });
      console.log(`Scheduled database backup created: ${backupFile}`);
    } catch (err) {
      console.error('Scheduled database backup failed:', err?.message || err);
    }
  }, intervalMs);
  timer.unref();
  return timer;
}

function scheduleLogRetentionPruning() {
  if (process.env.NODE_ENV === 'test') {
    return null;
  }
  const runMaintenance = () => {
    try {
      const overdueCount = FeeModel.markOverdueInstallments();
      if (overdueCount > 0) {
        console.log(`Scheduled fee check: marked ${overdueCount} pending installment(s) overdue.`);
      }
      const res = pruneExpiredLogs();
      if (res.deletedLoginAudit > 0 || res.deletedCampusEntries > 0) {
        console.log(
          `Scheduled log retention prune: removed ${res.deletedLoginAudit} login_audit and ${res.deletedCampusEntries} campus_entry_logs rows.`
        );
      }
    } catch (err) {
      console.error('Scheduled log retention prune failed:', err?.message || err);
    }
  };
  runMaintenance();
  const timer = setInterval(runMaintenance, 24 * 60 * 60 * 1000);
  timer.unref();
  return timer;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const port = Number(process.env.PORT || 4500);
  const app = createApp();
  const backupTimer = scheduleAutomaticBackups();
  const pruneTimer = scheduleLogRetentionPruning();
  const server = app.listen(port, () => {
    console.log(`Science Vision Academy server listening on http://localhost:${port}`);
  });

  const shutdown = (signal) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    if (backupTimer) clearInterval(backupTimer);
    if (pruneTimer) clearInterval(pruneTimer);
    server.close(() => {
      closeDb();
      process.exit(0);
    });
    setTimeout(() => {
      closeDb();
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

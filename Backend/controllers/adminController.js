import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getDbPath } from '../config/db.js';
import { getBackupDir, getOffsiteBackupDir } from '../config/env.js';
import { CourseModel } from '../models/Course.js';
import { EnquiryModel } from '../models/Enquiry.js';
import { FeeModel } from '../models/Fee.js';
import { LoginAuditModel } from '../models/LoginAudit.js';
import { NoticeModel } from '../models/Notice.js';
import { ScholarshipModel } from '../models/Scholarship.js';
import { UserModel } from '../models/User.js';
import { createTempSqliteSnapshot } from '../scripts/backup-db.js';
import { pruneExpiredLogs } from '../scripts/prune-logs.js';
import { PRODUCT_CATALOG } from './paymentController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const productsAssetsDir = path.resolve(__dirname, '../assets/products');

const createUserSchema = z.object({
  regNo: z.string().trim().min(3).max(40),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160).optional().or(z.literal('')),
  phone: z.string().trim().max(20).optional().default(''),
  password: z
    .string()
    .min(12, 'Password must be at least 12 characters')
    .max(128, 'Password must be at most 128 characters')
    .refine((v) => v.trim().length >= 12, 'Password cannot be whitespace only'),
  role: z.enum(['student', 'faculty', 'reception', 'admin']),
  batch: z.string().trim().max(100).optional(),
  subject: z.string().trim().max(120).optional(),
  qualification: z.string().trim().max(120).optional(),
});

const createNoticeSchema = z.object({
  title: z.string().trim().min(3),
  body: z.string().trim().min(5),
  category: z.enum(['exam', 'holiday', 'batch', 'general', 'fee']).optional().default('general'),
  priority: z.enum(['normal', 'important', 'urgent']).optional().default('normal'),
  targetRole: z.enum(['all', 'student', 'faculty']).optional().default('all'),
});

const createCourseSchema = z.object({
  slug: z.string().trim().min(2),
  title: z.string().trim().min(2),
  category: z.enum(['school', 'competitive']),
  batchTiming: z.string().trim().min(2),
  feeAmount: z.number().nonnegative(),
  duration: z.string().trim().min(2),
  description: z.string().optional().default(''),
  syllabus: z.array(z.string()).optional().default([]),
});

const createFeeSchema = z.object({
  studentId: z.number().int().positive(),
  academicYear: z.string().trim().optional().default('2026-27'),
  installmentNo: z.number().int().positive(),
  label: z.string().trim().min(2),
  amountInr: z.number().positive(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export function listUsers(_req, res) {
  return res.json({ users: UserModel.listAll() });
}

export async function createUser(req, res) {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user data' });
  }
  const passwordHash = await bcrypt.hash(parsed.data.password, 10);
  try {
    const user = UserModel.create({
      ...parsed.data,
      passwordHash,
    });
    return res.status(201).json({ message: 'Account provisioned', user });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Registration number or email already exists' });
    }
    throw err;
  }
}

export function createNotice(req, res) {
  const parsed = createNoticeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid notice' });
  }
  const notice = NoticeModel.create({ ...parsed.data, publishedBy: req.user.id });
  return res.status(201).json({ message: 'Notice published', notice });
}

export function createCourse(req, res) {
  const parsed = createCourseSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid course' });
  }
  try {
    const course = CourseModel.create(parsed.data);
    return res.status(201).json({ message: 'Course created', course });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'A course with this slug already exists' });
    }
    throw err;
  }
}

export function createFeeInstallment(req, res) {
  const parsed = createFeeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid fee installment' });
  }
  const student = UserModel.findById(parsed.data.studentId);
  if (!student || student.role !== 'student') {
    return res.status(404).json({ error: 'Student account not found' });
  }
  const fee = FeeModel.createInstallment(parsed.data);
  return res.status(201).json({ message: 'Fee installment scheduled', fee });
}

export function listEnquiries(_req, res) {
  return res.json({ enquiries: EnquiryModel.listAll() });
}

export function updateEnquiryStatus(req, res) {
  const id = Number(req.params.id);
  const status = String(req.body?.status || '').trim();
  if (!Number.isInteger(id) || id <= 0 || !['new', 'contacted', 'enrolled'].includes(status)) {
    return res.status(400).json({ error: 'Invalid enquiry ID or status' });
  }
  const updated = EnquiryModel.updateStatus(id, status);
  if (!updated) return res.status(404).json({ error: 'Enquiry not found' });
  return res.json({ message: 'Enquiry status updated', enquiry: updated });
}

export function listScholarships(_req, res) {
  return res.json({ scholarships: ScholarshipModel.listAll() });
}

export function updateScholarshipStatus(req, res) {
  const id = Number(req.params.id);
  const status = String(req.body?.status || '').trim();
  if (!Number.isInteger(id) || id <= 0 || !['registered', 'appeared', 'awarded'].includes(status)) {
    return res.status(400).json({ error: 'Invalid scholarship ID or status' });
  }
  const updated = ScholarshipModel.updateStatus(id, status);
  if (!updated) return res.status(404).json({ error: 'Scholarship registration not found' });
  return res.json({ message: 'Scholarship status updated', scholarship: updated });
}

export function toggleUserActive(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid user ID' });
  }
  if (id === req.user.id) {
    return res.status(400).json({ error: 'Cannot deactivate your own active admin session' });
  }
  const existing = UserModel.findById(id);
  if (!existing) return res.status(404).json({ error: 'User not found' });
  const user = UserModel.setActiveStatus(id, !existing.is_active);
  LoginAuditModel.log({
    userId: user.id,
    identifier: user.reg_no,
    regNo: user.reg_no,
    role: user.role,
    event: 'account_toggled',
    actorId: req.user.id,
  });
  return res.json({ message: `Account ${user.is_active ? 'activated' : 'deactivated'}`, user });
}

function hasValidBackupToken(req) {
  const configured = String(process.env.BACKUP_SYNC_TOKEN || '').trim();
  if (!configured || configured.length < 32) return false;
  const provided = String(req.headers['x-backup-token'] || '').trim();
  if (!provided) return false;
  const a = Buffer.from(configured, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function downloadBackupSnapshot(req, res) {
  const isAdmin = req.user && req.user.role === 'admin';
  if (!isAdmin && !hasValidBackupToken(req)) {
    return res.status(req.user ? 403 : 401).json({ error: 'Admin session or valid X-Backup-Token required' });
  }

  const dbPath = getDbPath();
  if (!dbPath || dbPath === ':memory:') {
    return res.status(400).json({ error: 'Snapshot download is unavailable for in-memory SQLite databases' });
  }

  const tmpSnapshot = createTempSqliteSnapshot(dbPath);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  res.setHeader('Cache-Control', 'no-store');
  return res.download(tmpSnapshot, `sva-offsite-backup-${stamp}.sqlite`, () => {
    try {
      if (fs.existsSync(tmpSnapshot)) fs.unlinkSync(tmpSnapshot);
    } catch {
      // ignore temp snapshot cleanup failure
    }
  });
}

export function pruneLogsMaintenance(_req, res) {
  const result = pruneExpiredLogs();
  return res.json({
    message: 'Data retention pruning completed',
    ...result,
  });
}

export function getOperationalReadiness(_req, res) {
  const dbPath = getDbPath();
  const backupDir = getBackupDir(dbPath);
  const offsiteDir = getOffsiteBackupDir();
  const hasSyncToken = String(process.env.BACKUP_SYNC_TOKEN || '').trim().length >= 32;
  const missingProductPdfs = Object.keys(PRODUCT_CATALOG).filter(
    (slug) => !fs.existsSync(path.join(productsAssetsDir, `${slug}.pdf`))
  );

  return res.json({
    readiness: {
      offsiteBackupConfigured: Boolean(offsiteDir || hasSyncToken || (dbPath !== ':memory:' && path.dirname(backupDir) !== path.dirname(dbPath))),
      backupDir,
      offsiteBackupDir: offsiteDir,
      backupSyncTokenEnabled: hasSyncToken,
      missingProductPdfs,
      allProductPdfsPresent: missingProductPdfs.length === 0,
    },
  });
}

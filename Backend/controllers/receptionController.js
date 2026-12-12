import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getDb } from '../config/db.js';
import { getAcademicYear } from '../config/env.js';
import { CampusEntryLogModel } from '../models/CampusEntryLog.js';
import { CourseModel } from '../models/Course.js';
import { EnquiryModel } from '../models/Enquiry.js';
import { FeeModel } from '../models/Fee.js';
import { LoginAuditModel } from '../models/LoginAudit.js';
import { NoticeModel } from '../models/Notice.js';
import { PaymentModel } from '../models/Payment.js';
import { ScheduleModel } from '../models/Schedule.js';
import { ScholarshipModel } from '../models/Scholarship.js';
import { UserModel } from '../models/User.js';
import { generatePaymentReceiptPdf } from '../utils/receiptPdf.js';
import { IST_SQL_OFFSET } from '../utils/istTime.js';

const nonWhitespaceOptionalPassword = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .max(128, 'Password must be at most 128 characters')
  .refine((v) => v.trim().length >= 12, 'Password cannot be whitespace only');

const createUserSchema = z.object({
  regNo: z.string().trim().min(3, 'Registration / Employee ID must be at least 3 characters').max(40),
  name: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email required').max(160).optional().or(z.literal('')),
  phone: z.string().trim().max(20).optional().default(''),
  role: z.enum(['student', 'faculty', 'reception', 'admin']).optional().default('student'),
  batch: z.string().trim().max(100).optional().default(''),
  subject: z.string().trim().max(120).optional().default(''),
  qualification: z.string().trim().max(120).optional().default(''),
  password: nonWhitespaceOptionalPassword.optional().or(z.literal('')),
  generateTempPassword: z.boolean().optional().default(true),
});

const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email('Valid email required').max(160).optional().or(z.literal('')),
  phone: z.string().trim().max(20).optional(),
  batch: z.string().trim().max(100).optional(),
  subject: z.string().trim().max(120).optional(),
  qualification: z.string().trim().max(120).optional(),
  role: z.enum(['student', 'faculty', 'reception', 'admin']).optional(),
});

const resetPasswordSchema = z.object({
  newPassword: nonWhitespaceOptionalPassword.optional().or(z.literal('')),
});

const checkInSchema = z.object({
  userId: z.number().int().positive().optional(),
  regNo: z.string().trim().optional(),
  visitorName: z.string().trim().optional(),
  phone: z.string().trim().max(20).optional().default(''),
  entryType: z.enum(['student', 'faculty', 'visitor']).optional().default('visitor'),
  batch: z.string().trim().max(100).optional().default(''),
  purpose: z.string().trim().max(200).optional().default(''),
  notes: z.string().trim().max(300).optional().default(''),
});

const createEnquirySchema = z.object({
  firstName: z.string().trim().min(2, 'First name is required'),
  lastName: z.string().trim().optional().default(''),
  email: z.string().trim().email('Valid email is required'),
  phone: z.string().trim().regex(/^[0-9]{10}$/, '10-digit mobile number required'),
  course: z.string().trim().min(2, 'Course / batch interest is required'),
  message: z.string().trim().min(3, 'Enquiry notes / message is required'),
});

const convertEnquirySchema = z.object({
  regNo: z.string().trim().min(3).max(40).optional().or(z.literal('')),
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().max(160).optional().or(z.literal('')),
  phone: z.string().trim().max(20).optional(),
  batch: z.string().trim().min(2).max(100).optional(),
  password: nonWhitespaceOptionalPassword.optional().or(z.literal('')),
  installment: z
    .object({
      installmentNo: z.number().int().positive().optional().default(1),
      label: z.string().trim().min(2),
      amountInr: z.number().positive(),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    })
    .optional(),
});

const createFeeSchema = z.object({
  studentId: z.number().int().positive(),
  academicYear: z.string().trim().optional().default('2026-27'),
  installmentNo: z.number().int().positive(),
  label: z.string().trim().min(2),
  amountInr: z.number().positive(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const offlineFeeSchema = z.object({
  method: z.enum(['cash', 'upi_desk', 'cheque']),
  referenceNo: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(300).optional().default(''),
});

const timetableSchema = z.object({
  batch: z.string().trim().min(2),
  dayOfWeek: z.string().trim().min(3),
  startTime: z.string().trim().min(3),
  endTime: z.string().trim().min(3),
  subject: z.string().trim().min(2),
  facultyId: z.number().int().positive().nullable().optional(),
  facultyName: z.string().trim().min(2),
  room: z.string().trim().min(1),
});

const calendarSchema = z.object({
  title: z.string().trim().min(2),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  eventType: z.enum(['exam', 'holiday', 'batch', 'scholarship']),
  description: z.string().trim().optional().default(''),
  batch: z.string().trim().optional().default('all'),
});

const noticeSchema = z.object({
  title: z.string().trim().min(3),
  body: z.string().trim().min(5),
  category: z.enum(['exam', 'holiday', 'batch', 'general', 'fee']).optional().default('general'),
  priority: z.enum(['normal', 'important', 'urgent']).optional().default('normal'),
  targetRole: z.enum(['all', 'student', 'faculty']).optional().default('all'),
});

const courseSchema = z.object({
  slug: z.string().trim().min(2),
  title: z.string().trim().min(2),
  category: z.enum(['school', 'competitive']),
  batchTiming: z.string().trim().min(2),
  feeAmount: z.number().nonnegative(),
  duration: z.string().trim().min(2),
  description: z.string().optional().default(''),
  syllabus: z.array(z.string()).optional().default([]),
});

function generateTempPassword() {
  return `SVA-${crypto.randomBytes(4).toString('hex')}`;
}

function getRequestMeta(req) {
  const ip = req.ip || req.socket?.remoteAddress || '';
  const ua = String(req.headers['user-agent'] || '').slice(0, 240);
  return { ipAddress: String(ip).slice(0, 64), userAgent: ua };
}

function assertCanManageUser(actor, target, res) {
  if (!target) {
    res.status(404).json({ error: 'User not found' });
    return false;
  }
  if (actor.role === 'reception' && ['admin', 'reception'].includes(target.role)) {
    res.status(403).json({ error: 'Reception staff cannot modify admin or reception accounts' });
    return false;
  }
  return true;
}

function generateNextStudentRegNo(db) {
  const year = new Date().getFullYear();
  const prefix = `SVA${year}`;
  const countRow = db
    .prepare('SELECT COUNT(*) AS count FROM users WHERE reg_no LIKE ?')
    .get(`${prefix}%`);
  let seq = Number(countRow?.count || 0) + 1;
  while (seq < 100000) {
    const candidate = `${prefix}${String(seq).padStart(3, '0')}`;
    const exists = db.prepare('SELECT 1 FROM users WHERE LOWER(reg_no) = LOWER(?)').get(candidate);
    if (!exists) return candidate;
    seq += 1;
  }
  return `${prefix}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export function getSummary(_req, res) {
  const db = getDb();
  const entryStats = CampusEntryLogModel.todayStats();
  const feeAgg = db
    .prepare(
      `SELECT
         COUNT(CASE WHEN status != 'paid' THEN 1 END) AS pending_fees_count,
         COALESCE(SUM(CASE WHEN status != 'paid' THEN amount_inr ELSE 0 END), 0) AS pending_fees_total,
         COALESCE(SUM(CASE WHEN status = 'paid' AND date(paid_at, '${IST_SQL_OFFSET}') = date('now', '${IST_SQL_OFFSET}') THEN amount_inr ELSE 0 END), 0) AS collected_today
       FROM fees`
    )
    .get();
  const enqAgg = db
    .prepare(
      `SELECT
         COUNT(*) AS total_enquiries,
         COUNT(CASE WHEN status = 'new' THEN 1 END) AS new_enquiries
       FROM enquiries`
    )
    .get();
  const userAgg = db
    .prepare(
      `SELECT
         COUNT(*) AS total_users,
         COUNT(CASE WHEN role = 'student' AND is_active = 1 THEN 1 END) AS active_students,
         COUNT(CASE WHEN is_active = 0 THEN 1 END) AS disabled_users
       FROM users`
    )
    .get();

  return res.json({
    summary: {
      checkedInToday: entryStats.checkedInToday,
      currentlyInside: entryStats.currentlyInside,
      recentLoginsToday: LoginAuditModel.countRecentLoginsToday(),
      failedLoginsToday: LoginAuditModel.countTodayFailed(),
      pendingFeesCount: Number(feeAgg?.pending_fees_count || 0),
      pendingFeesTotal: Number(feeAgg?.pending_fees_total || 0),
      collectedToday: Number(feeAgg?.collected_today || 0),
      totalEnquiries: Number(enqAgg?.total_enquiries || 0),
      newEnquiries: Number(enqAgg?.new_enquiries || 0),
      totalUsers: Number(userAgg?.total_users || 0),
      activeStudents: Number(userAgg?.active_students || 0),
      disabledUsers: Number(userAgg?.disabled_users || 0),
    },
  });
}

export function listUsers(req, res) {
  const { role, batch, status, search, page, limit } = req.query;
  const result = UserModel.listPaginated({
    role, batch, status, search, page, limit, excludeAdmins: req.user.role === 'reception',
  });
  return res.json(result);
}

export async function createUser(req, res) {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user payload' });
  }
  const data = parsed.data;
  if (req.user.role === 'reception' && data.role !== 'student') {
    return res.status(403).json({ error: 'Reception staff can only provision student accounts' });
  }

  const plainPassword = data.password || generateTempPassword();
  const passwordHash = await bcrypt.hash(plainPassword, 10);

  try {
    const user = UserModel.create({
      regNo: data.regNo,
      name: data.name,
      email: data.email || null,
      phone: data.phone || null,
      passwordHash,
      role: data.role,
      batch: data.batch || null,
      subject: data.subject || null,
      qualification: data.qualification || null,
      mustChangePassword: data.generateTempPassword !== false || !data.password,
    });
    const payload = { message: 'Account provisioned', user };
    if (!data.password || data.generateTempPassword) {
      payload.tempPassword = plainPassword;
    }
    return res.status(201).json(payload);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Registration number or email already exists' });
    }
    throw err;
  }
}

export function updateUser(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid user ID' });
  }
  const parsed = updateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update data' });
  }
  const existing = UserModel.findById(id);
  if (!assertCanManageUser(req.user, existing, res)) return;

  const updates = { ...parsed.data };
  if (updates.role !== undefined && updates.role !== existing.role) {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Only admins can change account roles' });
    }
    if (id === req.user.id) {
      return res.status(400).json({ error: 'Cannot change your own active admin role' });
    }
  }

  try {
    const user = UserModel.updateProfile(id, updates);
    if (updates.role !== undefined && updates.role !== existing.role) {
      UserModel.incrementTokenVersion(id);
    }
    return res.json({ message: 'Account details updated', user: UserModel.findById(id) });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Email already belongs to another account' });
    }
    throw err;
  }
}

export function toggleUserActive(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid user ID' });
  }
  if (id === req.user.id) {
    return res.status(400).json({ error: 'Cannot deactivate your own active session' });
  }
  const existing = UserModel.findById(id);
  if (!assertCanManageUser(req.user, existing, res)) return;

  const user = UserModel.setActiveStatus(id, !existing.is_active);
  LoginAuditModel.log({
    userId: user.id,
    identifier: user.reg_no,
    regNo: user.reg_no,
    role: user.role,
    event: 'account_toggled',
    actorId: req.user.id,
    ...getRequestMeta(req),
  });
  return res.json({ message: `Account ${user.is_active ? 'activated' : 'blocked'}`, user });
}

export async function resetUserPassword(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid user ID' });
  }
  const parsed = resetPasswordSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password input' });
  }
  const existing = UserModel.findById(id);
  if (!assertCanManageUser(req.user, existing, res)) return;

  const tempPassword = parsed.data.newPassword || generateTempPassword();
  const passwordHash = await bcrypt.hash(tempPassword, 10);
  const user = UserModel.setTempPassword(id, passwordHash);

  LoginAuditModel.log({
    userId: user.id,
    identifier: user.reg_no,
    regNo: user.reg_no,
    role: user.role,
    event: 'password_reset',
    actorId: req.user.id,
    ...getRequestMeta(req),
  });

  return res.json({
    message: 'Temporary password generated. User will be prompted to change it.',
    user,
    tempPassword,
  });
}

export function forceLogoutUser(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid user ID' });
  }
  if (id === req.user.id) {
    return res.status(400).json({ error: 'Use standard logout to sign out your current session' });
  }
  const existing = UserModel.findById(id);
  if (!assertCanManageUser(req.user, existing, res)) return;

  UserModel.incrementTokenVersion(id);
  LoginAuditModel.log({
    userId: existing.id,
    identifier: existing.reg_no,
    regNo: existing.reg_no,
    role: existing.role,
    event: 'force_logout',
    actorId: req.user.id,
    ...getRequestMeta(req),
  });

  return res.json({ message: `All active sessions revoked for ${existing.name}`, user: UserModel.findById(id) });
}

export function listLoginLogs(req, res) {
  const { event, role, search, date, page, limit } = req.query;
  return res.json(LoginAuditModel.list({ event, role, search, date, page, limit }));
}

export function listEntryLogs(req, res) {
  const { date, entryType, openOnly, search, limit } = req.query;
  const logs = CampusEntryLogModel.list({
    date,
    entryType,
    openOnly: openOnly === 'true' || openOnly === '1',
    search,
    limit,
  });
  return res.json({ logs });
}

export function checkInEntry(req, res) {
  const parsed = checkInSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid check-in payload' });
  }
  const data = parsed.data;
  let user = null;
  if (data.userId) {
    user = UserModel.findById(data.userId);
    if (!user) return res.status(404).json({ error: 'Registered user not found' });
  } else if (data.regNo) {
    user = UserModel.findAuthByIdentifier(data.regNo);
    if (!user) return res.status(404).json({ error: `No member found matching ${data.regNo}` });
  }

  const visitorName = user ? user.name : (data.visitorName || '').trim();
  if (!visitorName || visitorName.length < 2) {
    return res.status(400).json({ error: 'Visitor name or valid Reg/Emp ID is required' });
  }

  const entryType = user
    ? user.role === 'faculty'
      ? 'faculty'
      : 'student'
    : data.entryType;

  const result = CampusEntryLogModel.checkIn({
    userId: user ? user.id : null,
    visitorName,
    phone: data.phone || user?.phone || null,
    entryType,
    batch: data.batch || user?.batch || null,
    purpose: data.purpose || (user ? 'Regular Campus Entry' : 'Walk-In Desk Visit'),
    loggedBy: req.user.id,
    notes: data.notes || null,
  });

  if (result.conflict) {
    return res.status(409).json({
      error: `${visitorName} is already checked in and has not checked out yet.`,
      openEntry: result.openEntry,
    });
  }

  return res.status(201).json({ message: 'Checked in successfully', entry: result.entry });
}

export function checkOutEntry(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid entry log ID' });
  }
  const result = CampusEntryLogModel.checkOut(id);
  if (result.notFound) {
    return res.status(404).json({ error: 'Entry log record not found' });
  }
  return res.json({
    message: result.alreadyCheckedOut ? 'Entry was already checked out' : 'Checked out successfully',
    entry: result.entry,
  });
}

export function listEnquiries(_req, res) {
  return res.json({ enquiries: EnquiryModel.listAll() });
}

export function createWalkInEnquiry(req, res) {
  const parsed = createEnquirySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid enquiry data' });
  }
  const enquiry = EnquiryModel.create(parsed.data);
  return res.status(201).json({ message: 'Walk-in enquiry recorded', enquiry });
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

export async function convertEnquiry(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid enquiry ID' });
  }
  const parsed = convertEnquirySchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid conversion payload' });
  }

  const enquiryPre = EnquiryModel.findById(id);
  if (!enquiryPre) {
    return res.status(404).json({ error: 'Enquiry not found' });
  }
  if (enquiryPre.status === 'enrolled') {
    return res.status(409).json({ error: 'This enquiry has already been converted to a student account' });
  }

  const data = parsed.data;
  const plainPassword = data.password || generateTempPassword();
  const passwordHash = await bcrypt.hash(plainPassword, 10);

  const db = getDb();
  db.exec('BEGIN IMMEDIATE;');
  try {
    const enquiry = db.prepare('SELECT * FROM enquiries WHERE id = ?').get(id);
    if (!enquiry) {
      db.exec('ROLLBACK;');
      return res.status(404).json({ error: 'Enquiry not found' });
    }
    if (enquiry.status === 'enrolled') {
      db.exec('ROLLBACK;');
      return res.status(409).json({ error: 'This enquiry has already been converted to a student account' });
    }

    const regNo = data.regNo || generateNextStudentRegNo(db);
    const fullName = data.name || `${enquiry.first_name} ${enquiry.last_name || ''}`.trim();
    const rawEmail = data.email !== undefined ? data.email : enquiry.email;
    const email = rawEmail ? String(rawEmail).trim().toLowerCase() : null;
    const phone = data.phone !== undefined ? data.phone : enquiry.phone;
    const batch = data.batch || enquiry.course;

    const userRes = db
      .prepare(
        `INSERT INTO users (reg_no, name, email, phone, password_hash, role, batch, must_change_password)
         VALUES (?, ?, ?, ?, ?, 'student', ?, 1)`
      )
      .run(regNo, fullName, email, phone || null, passwordHash, batch);

    const studentId = Number(userRes.lastInsertRowid);
    let fee = null;
    if (data.installment) {
      const feeRes = db
        .prepare(
          `INSERT INTO fees (student_id, academic_year, installment_no, label, amount_inr, due_date, status)
           VALUES (?, ?, ?, ?, ?, ?, 'pending')`
        )
        .run(
          studentId,
          getAcademicYear(),
          data.installment.installmentNo,
          data.installment.label,
          data.installment.amountInr,
          data.installment.dueDate
        );
      fee = db.prepare('SELECT * FROM fees WHERE id = ?').get(feeRes.lastInsertRowid);
    }

    db.prepare("UPDATE enquiries SET status = 'enrolled' WHERE id = ?").run(id);
    const updatedEnquiry = db.prepare('SELECT * FROM enquiries WHERE id = ?').get(id);
    const student = db
      .prepare(
        'SELECT id, reg_no, name, email, phone, role, batch, subject, qualification, avatar_url, is_active, last_login_at, must_change_password, created_at FROM users WHERE id = ?'
      )
      .get(studentId);

    db.exec('COMMIT;');
    return res.status(201).json({
      message: 'Enquiry converted to student account',
      student,
      tempPassword: plainPassword,
      fee,
      enquiry: updatedEnquiry,
    });
  } catch (err) {
    db.exec('ROLLBACK;');
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Registration number or email already exists for another account' });
    }
    throw err;
  }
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

export function listFees(req, res) {
  const { status, studentId, search, page, limit } = req.query;
  return res.json(FeeModel.listForReception({ status, studentId, search, page, limit }));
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

export async function recordOfflineFee(req, res) {
  const feeId = Number(req.params.id);
  if (!Number.isInteger(feeId) || feeId <= 0) {
    return res.status(400).json({ error: 'Invalid fee installment ID' });
  }
  const parsed = offlineFeeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment method or details' });
  }

  const result = FeeModel.recordOfflinePayment({
    feeId,
    method: parsed.data.method,
    referenceNo: parsed.data.referenceNo,
    collectedBy: req.user.id,
    notes: parsed.data.notes,
  });

  if (result.notFound) {
    return res.status(404).json({ error: 'Fee installment not found' });
  }
  if (result.conflict) {
    return res.status(409).json({ error: 'This fee installment has already been paid' });
  }

  const generated = await generatePaymentReceiptPdf(result.payment);
  const updatedPayment = PaymentModel.updateReceiptPath(result.payment.razorpay_order_id, generated.filePath);

  return res.json({
    message: 'Offline fee payment recorded',
    fee: result.fee,
    payment: updatedPayment,
    receiptNo: result.receiptNo,
    receiptUrl: `/api/payments/receipt/${encodeURIComponent(result.payment.razorpay_order_id)}`,
  });
}

export function listTimetable(req, res) {
  const { batch, facultyId } = req.query;
  return res.json({ timetable: ScheduleModel.getTimetable({ batch, facultyId }) });
}

function validateFacultyRef(facultyId, res) {
  if (facultyId === null || facultyId === undefined) return true;
  const fac = UserModel.findById(facultyId);
  if (!fac || !['faculty', 'admin'].includes(fac.role)) {
    res.status(404).json({ error: 'Assigned faculty account not found' });
    return false;
  }
  return true;
}

export function createTimetableSlot(req, res) {
  const parsed = timetableSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid timetable slot' });
  }
  if (!validateFacultyRef(parsed.data.facultyId, res)) return;
  const slot = ScheduleModel.addTimetableSlot(parsed.data);
  return res.status(201).json({ message: 'Timetable slot added', slot });
}

export function updateTimetableSlot(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid timetable slot ID' });
  }
  const parsed = timetableSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid timetable update' });
  }
  const existing = ScheduleModel.findTimetableById(id);
  if (!existing) return res.status(404).json({ error: 'Timetable slot not found' });
  if (!validateFacultyRef(parsed.data.facultyId, res)) return;
  const slot = ScheduleModel.updateTimetableSlot(id, parsed.data);
  return res.json({ message: 'Timetable slot updated', slot });
}

export function deleteTimetableSlot(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid timetable slot ID' });
  }
  const ok = ScheduleModel.deleteTimetableSlot(id);
  if (!ok) return res.status(404).json({ error: 'Timetable slot not found' });
  return res.json({ message: 'Timetable slot removed' });
}

export function listCalendarEvents(req, res) {
  const { batch } = req.query;
  return res.json({ events: ScheduleModel.getCalendarEvents({ batch }) });
}

export function createCalendarEvent(req, res) {
  const parsed = calendarSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid calendar event' });
  }
  const event = ScheduleModel.addCalendarEvent(parsed.data);
  return res.status(201).json({ message: 'Calendar event added', event });
}

export function updateCalendarEvent(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid calendar event ID' });
  }
  const parsed = calendarSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid calendar update' });
  }
  const existing = ScheduleModel.findCalendarEventById(id);
  if (!existing) return res.status(404).json({ error: 'Calendar event not found' });
  const event = ScheduleModel.updateCalendarEvent(id, parsed.data);
  return res.json({ message: 'Calendar event updated', event });
}

export function deleteCalendarEvent(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid calendar event ID' });
  }
  const ok = ScheduleModel.deleteCalendarEvent(id);
  if (!ok) return res.status(404).json({ error: 'Calendar event not found' });
  return res.json({ message: 'Calendar event removed' });
}

export function listNotices(req, res) {
  const { category } = req.query;
  return res.json({ notices: NoticeModel.list({ targetRole: req.user.role, category }) });
}

export function createNotice(req, res) {
  const parsed = noticeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid notice' });
  }
  const notice = NoticeModel.create({ ...parsed.data, publishedBy: req.user.id });
  return res.status(201).json({ message: 'Notice published', notice });
}

export function listCourses(_req, res) {
  return res.json({ courses: CourseModel.list({ activeOnly: false }) });
}

export function createCourse(req, res) {
  const parsed = courseSchema.safeParse(req.body);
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

export function updateCourse(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid course ID' });
  }
  const parsed = courseSchema.partial().extend({ isActive: z.number().int().min(0).max(1).optional() }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid course update' });
  }
  const course = CourseModel.update(id, parsed.data);
  if (!course) return res.status(404).json({ error: 'Course not found' });
  return res.json({ message: 'Course updated', course });
}

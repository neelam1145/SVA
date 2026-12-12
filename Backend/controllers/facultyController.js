import fs from 'node:fs';
import { z } from 'zod';
import { getDb } from '../config/db.js';
import { AttendanceModel } from '../models/Attendance.js';
import { CourseModel } from '../models/Course.js';
import { DoubtModel } from '../models/Doubt.js';
import { NoticeModel } from '../models/Notice.js';
import { ScheduleModel } from '../models/Schedule.js';
import { StudyMaterialModel } from '../models/StudyMaterial.js';
import { TestReportModel } from '../models/TestReport.js';
import { UserModel } from '../models/User.js';

function getAuthorizedBatches(user) {
  return ScheduleModel.getAssignedBatchesForUser(user);
}

function findStudentRecordsByIds(studentIds) {
  const uniqueIds = [...new Set(studentIds.map(Number))];
  if (!uniqueIds.length) return { missing: [], students: [] };
  const placeholders = uniqueIds.map(() => '?').join(', ');
  const rows = getDb()
    .prepare(`SELECT id, batch FROM users WHERE role = 'student' AND id IN (${placeholders})`)
    .all(...uniqueIds);
  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  const missing = uniqueIds.filter((id) => !byId.has(id));
  return { missing, students: rows };
}

const markAttendanceSchema = z.object({
  batch: z.string().trim().min(2),
  subject: z.string().trim().min(2),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  records: z
    .array(
      z.object({
        studentId: z.number().int().positive(),
        status: z.enum(['present', 'absent', 'late']),
        remarks: z.string().optional(),
      })
    )
    .min(1, 'At least one student record is required'),
});

const uploadMarksSchema = z.object({
  title: z.string().trim().min(2),
  subject: z.string().trim().min(2),
  batch: z.string().trim().min(2),
  testDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  maxMarks: z.number().positive(),
  entries: z
    .array(
      z.object({
        studentId: z.number().int().positive(),
        obtainedMarks: z.number().min(0),
        remarks: z.string().optional(),
      })
    )
    .min(1),
});

const replyDoubtSchema = z.object({
  reply: z.string().trim().min(3, 'Reply cannot be empty'),
  status: z.enum(['replied', 'resolved']).optional().default('replied'),
});

export function getOverview(req, res) {
  const allowedBatches = getAuthorizedBatches(req.user);
  const allStudents = UserModel.listStudents({});
  const students = allowedBatches
    ? allStudents.filter((s) => s.batch && allowedBatches.has(s.batch))
    : allStudents;
  const allDoubts = DoubtModel.listAll({});
  const doubts = allowedBatches
    ? allDoubts.filter((d) => d.batch && allowedBatches.has(d.batch))
    : allDoubts;
  const pendingDoubts = doubts.filter((d) => d.status === 'pending');
  const slots = ScheduleModel.getTimetable({ facultyId: req.user.id });
  const notices = NoticeModel.list({ targetRole: 'faculty' }).slice(0, 5);
  const assignedBatches = allowedBatches
    ? [...allowedBatches]
    : [...new Set([
        ...CourseModel.list({ activeOnly: true }).map((c) => c.title),
        ...allStudents.map((s) => s.batch).filter(Boolean),
      ])];

  return res.json({
    faculty: req.user,
    assignedBatches,
    stats: {
      totalStudents: students.length,
      pendingDoubts: pendingDoubts.length,
      repliedDoubts: doubts.filter((d) => d.status !== 'pending').length,
      weeklyClasses: slots.length,
    },
    pendingDoubts: pendingDoubts.slice(0, 5),
    notices,
    slots,
  });
}

export function listStudents(req, res) {
  const allowedBatches = getAuthorizedBatches(req.user);
  const requestedBatch = String(req.query.batch || '').trim();
  if (allowedBatches && requestedBatch && requestedBatch !== 'all' && !allowedBatches.has(requestedBatch)) {
    return res.status(403).json({ error: 'Not authorized to view students outside your assigned batches' });
  }
  const rawStudents = UserModel.listStudents({
    batch: req.query.batch,
    search: req.query.search,
  });
  const students = allowedBatches
    ? rawStudents.filter((s) => s.batch && allowedBatches.has(s.batch))
    : rawStudents;
  const enriched = students.map((s) => {
    const att = AttendanceModel.summaryForStudent(s.id);
    const tests = TestReportModel.listForStudent(s.id);
    const avgScore = tests.length
      ? Math.round(tests.reduce((a, t) => a + (t.obtained_marks / t.max_marks) * 100, 0) / tests.length)
      : 0;
    return { ...s, attendancePercentage: att.percentage, averageScore: avgScore, testsCount: tests.length };
  });
  return res.json({ students: enriched });
}

export function getAttendanceSheet(req, res) {
  const allowedBatches = getAuthorizedBatches(req.user);
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const subject = req.query.subject || 'Physics';
  const requestedBatch = String(req.query.batch || '').trim();

  if (allowedBatches) {
    if (allowedBatches.size === 0) {
      return res.status(403).json({ error: 'No batch assignments configured for this faculty account' });
    }
    if (requestedBatch && requestedBatch !== 'all' && !allowedBatches.has(requestedBatch)) {
      return res.status(403).json({ error: 'Not authorized to view attendance outside your assigned batches' });
    }
  }

  const batch = requestedBatch || (allowedBatches ? [...allowedBatches][0] : '12th Science (PCM)');
  const rows = AttendanceModel.listByDateAndBatch({
    date,
    batch,
    batches: allowedBatches && batch === 'all' ? [...allowedBatches] : null,
    subject,
  });
  return res.json({ date, batch, subject, students: rows });
}

export function markAttendance(req, res) {
  const parsed = markAttendanceSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid attendance payload' });
  }
  const { batch, subject, date, records } = parsed.data;
  const allowedBatches = getAuthorizedBatches(req.user);
  if (allowedBatches && (batch === 'all' || !allowedBatches.has(batch))) {
    return res.status(403).json({ error: 'Not authorized to mark attendance for this batch' });
  }

  const { missing, students } = findStudentRecordsByIds(records.map((r) => r.studentId));
  if (missing.length) {
    return res.status(404).json({ error: `Student account not found: ${missing.join(', ')}` });
  }
  const outOfBatch = students.filter((s) => s.batch !== batch).map((s) => s.id);
  if (outOfBatch.length) {
    return res.status(403).json({ error: `One or more students do not belong to batch ${batch}` });
  }

  const count = AttendanceModel.upsertMany(
    records.map((r) => ({ ...r, batch, subject, date })),
    req.user.id
  );
  return res.json({ message: `Attendance saved for ${count} students`, count });
}

export function getMarks(req, res) {
  const allowedBatches = getAuthorizedBatches(req.user);
  const requestedBatch = String(req.query.batch || '').trim();
  if (allowedBatches && requestedBatch && requestedBatch !== 'all' && !allowedBatches.has(requestedBatch)) {
    return res.status(403).json({ error: 'Not authorized to view marks outside your assigned batches' });
  }
  const rawReports = TestReportModel.listByBatch({
    batch: req.query.batch,
    subject: req.query.subject,
  });
  const reports = allowedBatches
    ? rawReports.filter((r) => r.batch && allowedBatches.has(r.batch))
    : rawReports;
  return res.json({ reports });
}

export function uploadMarks(req, res) {
  const parsed = uploadMarksSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid marks payload' });
  }
  const { title, subject, batch, testDate, maxMarks, entries } = parsed.data;
  const allowedBatches = getAuthorizedBatches(req.user);
  if (allowedBatches && (batch === 'all' || !allowedBatches.has(batch))) {
    return res.status(403).json({ error: 'Not authorized to upload marks for this batch' });
  }

  const { missing, students } = findStudentRecordsByIds(entries.map((e) => e.studentId));
  if (missing.length) {
    return res.status(404).json({ error: `Student account not found: ${missing.join(', ')}` });
  }
  const outOfBatch = students.filter((s) => s.batch !== batch).map((s) => s.id);
  if (outOfBatch.length) {
    return res.status(403).json({ error: `One or more students do not belong to batch ${batch}` });
  }

  const sorted = [...entries].sort((a, b) => b.obtainedMarks - a.obtainedMarks);
  const ranked = sorted.map((e, idx) => ({
    studentId: e.studentId,
    title,
    subject,
    batch,
    testDate,
    maxMarks,
    obtainedMarks: Math.min(e.obtainedMarks, maxMarks),
    rank: idx + 1,
    remarks: e.remarks,
  }));

  const count = TestReportModel.createMany(ranked, req.user.id);
  return res.status(201).json({ message: `Marks uploaded for ${count} students`, count });
}

export function getDoubts(req, res) {
  const allowedBatches = getAuthorizedBatches(req.user);
  const rawDoubts = DoubtModel.listAll({ status: req.query.status, subject: req.query.subject });
  const doubts = allowedBatches
    ? rawDoubts.filter((d) => d.batch && allowedBatches.has(d.batch))
    : rawDoubts;
  return res.json({ doubts });
}

export function replyDoubt(req, res) {
  const parsed = replyDoubtSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reply' });
  }
  const doubtId = Number(req.params.id);
  if (!Number.isInteger(doubtId) || doubtId <= 0) {
    return res.status(400).json({ error: 'Invalid doubt ID' });
  }
  const existing = getDb()
    .prepare('SELECT d.id, s.batch AS student_batch FROM doubts d JOIN users s ON s.id = d.student_id WHERE d.id = ?')
    .get(doubtId);
  if (!existing) {
    return res.status(404).json({ error: 'Doubt not found' });
  }
  const allowedBatches = getAuthorizedBatches(req.user);
  if (allowedBatches && (!existing.student_batch || !allowedBatches.has(existing.student_batch))) {
    return res.status(403).json({ error: 'Not authorized to reply to doubts outside your assigned batches' });
  }
  const updated = DoubtModel.reply(doubtId, {
    reply: parsed.data.reply,
    facultyId: req.user.id,
    status: parsed.data.status,
  });
  return res.json({ message: 'Reply sent successfully', doubt: updated });
}

export function getTimetable(req, res) {
  const allowedBatches = getAuthorizedBatches(req.user);
  let slots;
  if (req.user.role === 'admin') {
    slots = req.query.all === '1' ? ScheduleModel.getTimetable({}) : ScheduleModel.getTimetable({ facultyId: req.user.id });
  } else if (req.query.all === '1') {
    slots = ScheduleModel.getTimetable({}).filter(
      (s) => s.faculty_id === req.user.id || (s.batch && allowedBatches.has(s.batch))
    );
  } else {
    slots = ScheduleModel.getTimetable({ facultyId: req.user.id });
  }
  return res.json({ faculty: req.user, slots });
}

function isSafeHttpUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function removeUploadedFileSafely(file) {
  try {
    if (file?.path && fs.existsSync(file.path)) {
      fs.unlinkSync(file.path);
    }
  } catch {
    // ignore cleanup error
  }
}

export function uploadMaterial(req, res) {
  const title = String(req.body?.title || '').trim();
  const subject = String(req.body?.subject || '').trim();
  const batch = String(req.body?.batch || 'all').trim();
  const type = String(req.body?.type || 'pdf').trim();
  const description = String(req.body?.description || '').trim();
  const externalUrl = String(req.body?.externalUrl || '').trim() || null;

  if (!title || !subject) {
    removeUploadedFileSafely(req.file);
    return res.status(400).json({ error: 'Title and subject are required' });
  }
  if (externalUrl && !isSafeHttpUrl(externalUrl)) {
    removeUploadedFileSafely(req.file);
    return res.status(400).json({ error: 'External URL must start with http:// or https://' });
  }
  const fileUrl = req.file ? `/uploads/study-material/${req.file.filename}` : null;
  if (!fileUrl && !externalUrl) {
    return res.status(400).json({ error: 'Please attach a file or provide an external link' });
  }

  const allowedBatches = getAuthorizedBatches(req.user);
  if (allowedBatches && (!batch || batch === 'all' || !allowedBatches.has(batch))) {
    removeUploadedFileSafely(req.file);
    return res.status(403).json({ error: 'You can only upload study material for your assigned batches' });
  }

  const material = StudyMaterialModel.create({
    title,
    subject,
    batch,
    type: ['pdf', 'video', 'practice', 'formula'].includes(type) ? type : 'pdf',
    description,
    fileUrl,
    externalUrl,
    isPublic: req.body?.isPublic === 'true' || req.body?.isPublic === true ? 1 : 0,
    uploadedBy: req.user.id,
  });

  return res.status(201).json({ message: 'Study material published', material });
}

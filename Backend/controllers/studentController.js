import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { getUploadsSubdir } from '../config/env.js';
import { AttendanceModel } from '../models/Attendance.js';
import { CourseModel } from '../models/Course.js';
import { DoubtModel } from '../models/Doubt.js';
import { FeeModel } from '../models/Fee.js';
import { NoticeModel } from '../models/Notice.js';
import { PaymentModel } from '../models/Payment.js';
import { ScheduleModel } from '../models/Schedule.js';
import { StudyMaterialModel } from '../models/StudyMaterial.js';
import { TestReportModel } from '../models/TestReport.js';
import { UserModel } from '../models/User.js';
import { isPathInsideDir } from '../utils/pathSafety.js';

const doubtSchema = z.object({
  subject: z.string().trim().min(2, 'Subject is required'),
  topic: z.string().trim().min(2, 'Topic is required'),
  question: z.string().trim().min(5, 'Please describe your question'),
});

export function getOverview(req, res) {
  const student = req.user;
  const attendance = AttendanceModel.summaryForStudent(student.id);
  const testReports = TestReportModel.listForStudent(student.id);
  const doubts = DoubtModel.listForStudent(student.id);
  const notices = NoticeModel.list({ targetRole: 'student' }).slice(0, 5);
  const fees = FeeModel.summaryForStudent(student.id);
  const upcomingEvents = ScheduleModel.getCalendarEvents({ batch: student.batch }).slice(0, 4);

  const avgScore = testReports.length
    ? Math.round(
        testReports.reduce((acc, r) => acc + (r.obtained_marks / r.max_marks) * 100, 0) /
          testReports.length
      )
    : 0;

  return res.json({
    student,
    stats: {
      attendancePercentage: attendance.percentage,
      testsTaken: testReports.length,
      avgScore,
      pendingDoubts: doubts.filter((d) => d.status === 'pending').length,
      dueFee: fees.dueAmount,
    },
    recentTests: testReports.slice(0, 4),
    recentDoubts: doubts.slice(0, 3),
    notices,
    upcomingEvents,
  });
}

export function getAttendance(req, res) {
  return res.json({
    summary: AttendanceModel.summaryForStudent(req.user.id),
    records: AttendanceModel.listForStudent(req.user.id),
  });
}

export function getTimetable(req, res) {
  if (req.user.role === 'student') {
    const batch = req.user.batch;
    return res.json({ batch, slots: ScheduleModel.getStudentTimetable(batch) });
  }
  const batch = req.query.batch || req.user.batch || '12th Science (PCM)';
  return res.json({
    batch,
    slots: ScheduleModel.getTimetable({ batch }),
  });
}

export function getCalendar(req, res) {
  return res.json({
    events: ScheduleModel.getCalendarEvents({ batch: req.user.batch }),
  });
}

export function getTestReports(req, res) {
  const reports = TestReportModel.listForStudent(req.user.id, req.query.subject);
  const percentages = reports.map((r) => (r.obtained_marks / r.max_marks) * 100);
  const avg = percentages.length
    ? Math.round(percentages.reduce((a, b) => a + b, 0) / percentages.length)
    : 0;
  const highest = percentages.length ? Math.round(Math.max(...percentages)) : 0;
  const bestRank = reports.filter((r) => r.rank).length
    ? Math.min(...reports.filter((r) => r.rank).map((r) => r.rank))
    : null;

  return res.json({
    summary: {
      totalTests: reports.length,
      averagePercentage: avg,
      highestPercentage: highest,
      bestRank,
    },
    reports,
  });
}

export function getStudyMaterial(req, res) {
  const materialsList =
    req.user.role === 'admin'
      ? StudyMaterialModel.list({ batch: req.query.batch || 'all', subject: req.query.subject })
      : StudyMaterialModel.listForStudent({ studentBatch: req.user.batch, subject: req.query.subject });
  const materials = materialsList.map((m) => ({
    ...m,
    download_url:
      m.file_url && m.file_url.startsWith('/uploads/study-material/')
        ? `/api/student/study-material/${m.id}/download`
        : m.file_url || m.external_url,
  }));
  return res.json({ materials });
}

function canAccessRestrictedMaterial(user, mat) {
  if (!user || !mat) return false;
  if (user.role === 'admin') return true;
  const matBatch = String(mat.batch || '').trim().toLowerCase();
  if (Boolean(mat.is_public) || !matBatch || matBatch === 'all') return true;

  if (user.role === 'student') {
    const studentBatch = String(user.batch || '').trim().toLowerCase();
    return Boolean(studentBatch && studentBatch === matBatch);
  }

  if (user.role === 'faculty') {
    if (mat.uploaded_by === user.id) return true;
    const assigned = ScheduleModel.getAssignedBatchesForUser(user);
    return Boolean(assigned && Array.from(assigned).some((b) => String(b).trim().toLowerCase() === matBatch));
  }

  return false;
}

export function downloadStudyMaterial(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid material ID' });
  }
  const mat = StudyMaterialModel.findById(id);
  if (!mat || !mat.file_url) {
    return res.status(404).json({ error: 'Material file not found' });
  }
  if (!canAccessRestrictedMaterial(req.user, mat)) {
    return res.status(403).json({ error: 'You are not enrolled in this batch material' });
  }
  const studyUploadsDir = getUploadsSubdir('study-material');
  const filename = path.basename(mat.file_url);
  const filePath = path.join(studyUploadsDir, filename);
  if (!isPathInsideDir(studyUploadsDir, filePath) || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Uploaded file no longer exists on server' });
  }
  return res.download(filePath, filename);
}

export function getSyllabus(req, res) {
  const courses = CourseModel.list({ activeOnly: true });
  return res.json({
    studentBatch: req.user.batch,
    courses,
  });
}

export function getDoubts(req, res) {
  return res.json({ doubts: DoubtModel.listForStudent(req.user.id) });
}

export function askDoubt(req, res) {
  const parsed = doubtSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid doubt submission' });
  }
  const doubt = DoubtModel.create({
    studentId: req.user.id,
    ...parsed.data,
  });
  return res.status(201).json({ message: 'Doubt submitted successfully', doubt });
}

export function getNotices(req, res) {
  return res.json({
    notices: NoticeModel.list({ targetRole: 'student', category: req.query.category }),
  });
}

export function getFees(req, res) {
  const summary = FeeModel.summaryForStudent(req.user.id);
  const transactions = PaymentModel.listForUser(req.user.id);
  return res.json({ ...summary, transactions });
}

export function updateAvatar(req, res) {
  if (!req.file) {
    return res.status(400).json({ error: 'No image uploaded' });
  }
  const previousAvatar = req.user?.avatar_url;
  const avatarUrl = `/uploads/profile-pics/${req.file.filename}`;
  const user = UserModel.updateAvatar(req.user.id, avatarUrl);

  if (previousAvatar && previousAvatar.startsWith('/uploads/profile-pics/') && previousAvatar !== avatarUrl) {
    try {
      const profilePicsDir = getUploadsSubdir('profile-pics');
      const oldFile = path.join(profilePicsDir, path.basename(previousAvatar));
      if (isPathInsideDir(profilePicsDir, oldFile) && fs.existsSync(oldFile)) {
        fs.unlinkSync(oldFile);
      }
    } catch {
      // ignore old avatar cleanup error
    }
  }
  return res.json({ message: 'Profile picture updated', user });
}

import { getDb } from '../config/db.js';
import { getTodayIstDate, isIsoCalendarDate } from '../utils/istTime.js';

export function getScholarshipStatus(today = getTodayIstDate()) {
  const configured = String(process.env.SCHOLARSHIP_EXAM_DATE || '').trim();
  if (configured) {
    if (isIsoCalendarDate(configured) && configured >= today) {
      return { open: true, examDate: configured, reason: null };
    }
    return {
      open: false,
      examDate: null,
      reason: 'Scholarship registration is closed because no upcoming exam date is active.',
    };
  }

  try {
    const upcoming = getDb()
      .prepare("SELECT event_date FROM calendar_events WHERE event_type = 'scholarship' AND event_date >= ? ORDER BY event_date ASC")
      .all(today)
      .find(({ event_date }) => isIsoCalendarDate(event_date));
    if (upcoming) {
      return { open: true, examDate: upcoming.event_date, reason: null };
    }
  } catch {
    // ignore lookup failure and fall through to closed state
  }

  return {
    open: false,
    examDate: null,
    reason: 'Scholarship registration is currently closed until the next screening date is announced.',
  };
}

export function resolveDefaultExamDate(today = getTodayIstDate()) {
  return getScholarshipStatus(today).examDate;
}

export const ScholarshipModel = {
  create({ studentName, email, phone, currentClass, schoolName = '', examDate }) {
    const resolvedDate = examDate || resolveDefaultExamDate();
    if (!isIsoCalendarDate(resolvedDate)) {
      throw new Error('Scholarship registration is currently closed.');
    }
    const yearSuffix = String(resolvedDate).slice(2, 4) || '27';
    const rand = Math.floor(1000 + Math.random() * 9000);
    const rollNumber = `SVASCH${yearSuffix}-${Date.now().toString().slice(-4)}${rand}`;
    const res = getDb()
      .prepare(
        `INSERT INTO scholarships (student_name, email, phone, current_class, school_name, exam_date, roll_number)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(studentName, email, phone, currentClass, schoolName, resolvedDate, rollNumber);
    return getDb().prepare('SELECT * FROM scholarships WHERE id = ?').get(res.lastInsertRowid);
  },

  findById(id) {
    return getDb().prepare('SELECT * FROM scholarships WHERE id = ?').get(id);
  },

  listAll() {
    return getDb().prepare('SELECT * FROM scholarships ORDER BY created_at DESC, id DESC').all();
  },

  updateStatus(id, status) {
    getDb().prepare('UPDATE scholarships SET status = ? WHERE id = ?').run(status, id);
    return getDb().prepare('SELECT * FROM scholarships WHERE id = ?').get(id);
  },
};

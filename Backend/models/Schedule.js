import { getDb } from '../config/db.js';

export const ScheduleModel = {
  getStudentTimetable(batch) {
    // A missing batch or the staff "all" filter must never select every class.
    if (!batch || batch === 'all') return [];
    return this.getTimetable({ batch });
  },

  getTimetable({ batch, facultyId } = {}) {
    let sql = 'SELECT * FROM timetable_slots WHERE 1=1';
    const params = [];
    if (batch && batch !== 'all') {
      sql += ' AND batch = ?';
      params.push(batch);
    }
    if (facultyId) {
      sql += ' AND faculty_id = ?';
      params.push(facultyId);
    }
    sql += ' ORDER BY id ASC';
    return getDb().prepare(sql).all(...params);
  },

  addTimetableSlot({ batch, dayOfWeek, startTime, endTime, subject, facultyId = null, facultyName, room }) {
    const res = getDb()
      .prepare(
        `INSERT INTO timetable_slots (batch, day_of_week, start_time, end_time, subject, faculty_id, faculty_name, room)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(batch, dayOfWeek, startTime, endTime, subject, facultyId, facultyName, room);
    return getDb().prepare('SELECT * FROM timetable_slots WHERE id = ?').get(res.lastInsertRowid);
  },

  findTimetableById(id) {
    return getDb().prepare('SELECT * FROM timetable_slots WHERE id = ?').get(id);
  },

  updateTimetableSlot(id, fields) {
    const map = {
      batch: 'batch',
      dayOfWeek: 'day_of_week',
      startTime: 'start_time',
      endTime: 'end_time',
      subject: 'subject',
      facultyId: 'faculty_id',
      facultyName: 'faculty_name',
      room: 'room',
    };
    const sets = [];
    const params = [];
    for (const [key, col] of Object.entries(map)) {
      if (fields[key] !== undefined) {
        sets.push(`${col} = ?`);
        params.push(fields[key]);
      }
    }
    if (sets.length === 0) return this.findTimetableById(id);
    params.push(id);
    getDb().prepare(`UPDATE timetable_slots SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return this.findTimetableById(id);
  },

  deleteTimetableSlot(id) {
    const res = getDb().prepare('DELETE FROM timetable_slots WHERE id = ?').run(id);
    return res.changes > 0;
  },

  getCalendarEvents({ batch } = {}) {
    let sql = 'SELECT * FROM calendar_events WHERE 1=1';
    const params = [];
    if (batch && batch !== 'all') {
      sql += " AND (batch = ? OR batch = 'all')";
      params.push(batch);
    }
    sql += ' ORDER BY event_date ASC';
    return getDb().prepare(sql).all(...params);
  },

  addCalendarEvent({ title, eventDate, eventType, description = '', batch = 'all' }) {
    const res = getDb()
      .prepare(
        `INSERT INTO calendar_events (title, event_date, event_type, description, batch)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(title, eventDate, eventType, description, batch);
    return getDb().prepare('SELECT * FROM calendar_events WHERE id = ?').get(res.lastInsertRowid);
  },

  findCalendarEventById(id) {
    return getDb().prepare('SELECT * FROM calendar_events WHERE id = ?').get(id);
  },

  updateCalendarEvent(id, fields) {
    const map = {
      title: 'title',
      eventDate: 'event_date',
      eventType: 'event_type',
      description: 'description',
      batch: 'batch',
    };
    const sets = [];
    const params = [];
    for (const [key, col] of Object.entries(map)) {
      if (fields[key] !== undefined) {
        sets.push(`${col} = ?`);
        params.push(fields[key]);
      }
    }
    if (sets.length === 0) return this.findCalendarEventById(id);
    params.push(id);
    getDb().prepare(`UPDATE calendar_events SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return this.findCalendarEventById(id);
  },

  getAssignedBatchesForUser(user) {
    if (!user || user.role === 'admin') return null;
    const batches = new Set();
    if (user.batch) {
      for (const part of String(user.batch).split(',')) {
        const trimmed = part.trim();
        if (trimmed && trimmed.toLowerCase() !== 'all') {
          batches.add(trimmed);
        }
      }
    }
    for (const slot of this.getTimetable({ facultyId: user.id })) {
      const trimmed = String(slot.batch || '').trim();
      if (trimmed && trimmed.toLowerCase() !== 'all') {
        batches.add(trimmed);
      }
    }
    return batches;
  },

  deleteCalendarEvent(id) {
    const res = getDb().prepare('DELETE FROM calendar_events WHERE id = ?').run(id);
    return res.changes > 0;
  },
};

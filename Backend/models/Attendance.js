import { getDb } from '../config/db.js';

export const AttendanceModel = {
  listForStudent(studentId) {
    return getDb()
      .prepare(
        `SELECT a.*, u.name AS marked_by_name
         FROM attendance a
         LEFT JOIN users u ON u.id = a.marked_by
         WHERE a.student_id = ?
         ORDER BY a.date DESC, a.id DESC`
      )
      .all(studentId);
  },

  summaryForStudent(studentId) {
    const row = getDb()
      .prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END) AS present,
           SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END) AS absent,
           SUM(CASE WHEN status = 'late' THEN 1 ELSE 0 END) AS late
         FROM attendance WHERE student_id = ?`
      )
      .get(studentId);
    const total = Number(row?.total || 0);
    const present = Number(row?.present || 0) + Number(row?.late || 0);
    return {
      total,
      present: Number(row?.present || 0),
      absent: Number(row?.absent || 0),
      late: Number(row?.late || 0),
      percentage: total ? Math.round((present / total) * 100) : 0,
    };
  },

  listByDateAndBatch({ date, batch, batches = null, subject }) {
    if (Array.isArray(batches) && batches.length === 0) {
      return [];
    }
    let sql = `
      SELECT u.id AS student_id, u.reg_no, u.name, u.batch,
             COALESCE(a.status, 'present') AS status,
             a.remarks, a.date
      FROM users u
      LEFT JOIN attendance a
        ON a.student_id = u.id AND a.date = ? AND a.subject = ?
      WHERE u.role = 'student' AND u.is_active = 1
    `;
    const params = [date, subject];
    if (batch && batch !== 'all') {
      sql += ' AND u.batch = ?';
      params.push(batch);
    } else if (Array.isArray(batches) && batches.length > 0) {
      const placeholders = batches.map(() => '?').join(', ');
      sql += ` AND u.batch IN (${placeholders})`;
      params.push(...batches);
    }
    sql += ' ORDER BY u.reg_no ASC';
    return getDb().prepare(sql).all(...params);
  },

  upsertMany(records, markedBy) {
    const db = getDb();
    const stmt = db.prepare(`
      INSERT INTO attendance (student_id, batch, subject, date, status, marked_by, remarks)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(student_id, date, subject)
      DO UPDATE SET status = excluded.status, marked_by = excluded.marked_by, remarks = excluded.remarks
    `);
    db.exec('BEGIN');
    try {
      for (const r of records) {
        stmt.run(r.studentId, r.batch, r.subject, r.date, r.status, markedBy, r.remarks || null);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return records.length;
  },
};

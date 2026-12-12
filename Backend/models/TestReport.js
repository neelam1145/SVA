import { getDb } from '../config/db.js';

export const TestReportModel = {
  listForStudent(studentId, subject) {
    let sql = 'SELECT * FROM test_reports WHERE student_id = ?';
    const params = [studentId];
    if (subject && subject !== 'all') {
      sql += ' AND LOWER(subject) = LOWER(?)';
      params.push(subject);
    }
    sql += ' ORDER BY test_date DESC, id DESC';
    return getDb().prepare(sql).all(...params);
  },

  listByBatch({ batch, subject } = {}) {
    let sql = `
      SELECT tr.*, u.reg_no, u.name AS student_name
      FROM test_reports tr
      JOIN users u ON u.id = tr.student_id
      WHERE 1=1
    `;
    const params = [];
    if (batch && batch !== 'all') {
      sql += ' AND tr.batch = ?';
      params.push(batch);
    }
    if (subject && subject !== 'all') {
      sql += ' AND LOWER(tr.subject) = LOWER(?)';
      params.push(subject);
    }
    sql += ' ORDER BY tr.test_date DESC, tr.obtained_marks DESC';
    return getDb().prepare(sql).all(...params);
  },

  createMany(entries, uploadedBy) {
    const db = getDb();
    const stmt = db.prepare(
      `INSERT INTO test_reports (student_id, title, subject, batch, test_date, max_marks, obtained_marks, rank, remarks, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    db.exec('BEGIN');
    try {
      for (const e of entries) {
        stmt.run(
          e.studentId,
          e.title,
          e.subject,
          e.batch,
          e.testDate,
          e.maxMarks,
          e.obtainedMarks,
          e.rank || null,
          e.remarks || null,
          uploadedBy
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return entries.length;
  },
};

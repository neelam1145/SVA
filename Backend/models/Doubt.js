import { getDb } from '../config/db.js';

export const DoubtModel = {
  listForStudent(studentId) {
    return getDb()
      .prepare(
        `SELECT d.*, f.name AS replied_by_name
         FROM doubts d
         LEFT JOIN users f ON f.id = d.replied_by
         WHERE d.student_id = ?
         ORDER BY d.created_at DESC, d.id DESC`
      )
      .all(studentId);
  },

  listAll({ status, subject } = {}) {
    let sql = `
      SELECT d.*, s.name AS student_name, s.reg_no, s.batch, f.name AS replied_by_name
      FROM doubts d
      JOIN users s ON s.id = d.student_id
      LEFT JOIN users f ON f.id = d.replied_by
      WHERE 1=1
    `;
    const params = [];
    if (status && status !== 'all') {
      sql += ' AND d.status = ?';
      params.push(status);
    }
    if (subject && subject !== 'all') {
      sql += ' AND LOWER(d.subject) = LOWER(?)';
      params.push(subject);
    }
    sql += " ORDER BY CASE d.status WHEN 'pending' THEN 0 ELSE 1 END, d.created_at DESC";
    return getDb().prepare(sql).all(...params);
  },

  create({ studentId, subject, topic, question }) {
    const res = getDb()
      .prepare(
        `INSERT INTO doubts (student_id, subject, topic, question, status)
         VALUES (?, ?, ?, ?, 'pending')`
      )
      .run(studentId, subject, topic, question);
    return getDb().prepare('SELECT * FROM doubts WHERE id = ?').get(res.lastInsertRowid);
  },

  reply(doubtId, { reply, facultyId, status = 'replied' }) {
    getDb()
      .prepare(
        `UPDATE doubts SET reply = ?, replied_by = ?, status = ?, replied_at = datetime('now')
         WHERE id = ?`
      )
      .run(reply, facultyId, status, doubtId);
    return getDb().prepare('SELECT * FROM doubts WHERE id = ?').get(doubtId);
  },
};

import { getDb } from '../config/db.js';

export const StudyMaterialModel = {
  findById(id) {
    return getDb().prepare('SELECT * FROM study_materials WHERE id = ?').get(id);
  },

  list({ batch, subject, publicOnly = false } = {}) {
    let sql = `
      SELECT sm.*, u.name AS uploaded_by_name
      FROM study_materials sm
      LEFT JOIN users u ON u.id = sm.uploaded_by
      WHERE 1=1
    `;
    const params = [];
    if (publicOnly) {
      sql += ' AND sm.is_public = 1';
    }
    if (batch && batch !== 'all') {
      sql += " AND (sm.batch = ? OR sm.batch = 'all')";
      params.push(batch);
    }
    if (subject && subject !== 'all') {
      sql += ' AND LOWER(sm.subject) = LOWER(?)';
      params.push(subject);
    }
    sql += ' ORDER BY sm.created_at DESC, sm.id DESC';
    return getDb().prepare(sql).all(...params);
  },

  listForStudent({ studentBatch, subject } = {}) {
    const cleanBatch = String(studentBatch || '').trim();
    const hasSpecificBatch = Boolean(cleanBatch && cleanBatch.toLowerCase() !== 'all');
    let sql = `
      SELECT sm.*, u.name AS uploaded_by_name
      FROM study_materials sm
      LEFT JOIN users u ON u.id = sm.uploaded_by
      WHERE (sm.is_public = 1 OR LOWER(TRIM(COALESCE(sm.batch, ''))) = 'all'${hasSpecificBatch ? ' OR LOWER(TRIM(sm.batch)) = LOWER(?)' : ''})
    `;
    const params = [];
    if (hasSpecificBatch) {
      params.push(cleanBatch);
    }
    if (subject && subject !== 'all') {
      sql += ' AND LOWER(sm.subject) = LOWER(?)';
      params.push(subject);
    }
    sql += ' ORDER BY sm.created_at DESC, sm.id DESC';
    return getDb().prepare(sql).all(...params);
  },

  create({ title, subject, batch = 'all', type = 'pdf', description = '', fileUrl = null, externalUrl = null, isPublic = 0, uploadedBy }) {
    const res = getDb()
      .prepare(
        `INSERT INTO study_materials (title, subject, batch, type, description, file_url, external_url, is_public, uploaded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(title, subject, batch, type, description, fileUrl, externalUrl, isPublic ? 1 : 0, uploadedBy);
    return getDb().prepare('SELECT * FROM study_materials WHERE id = ?').get(res.lastInsertRowid);
  },
};

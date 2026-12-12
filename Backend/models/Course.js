import { getDb } from '../config/db.js';

export const CourseModel = {
  list({ activeOnly = true } = {}) {
    const sql = activeOnly
      ? 'SELECT * FROM courses WHERE is_active = 1 ORDER BY id ASC'
      : 'SELECT * FROM courses ORDER BY id ASC';
    return getDb()
      .prepare(sql)
      .all()
      .map((c) => ({ ...c, syllabus: safeParse(c.syllabus_json) }));
  },

  findBySlug(slug) {
    const row = getDb().prepare('SELECT * FROM courses WHERE slug = ?').get(slug);
    return row ? { ...row, syllabus: safeParse(row.syllabus_json) } : null;
  },

  create({ slug, title, category, batchTiming, feeAmount, duration, syllabus = [], description = '' }) {
    const res = getDb()
      .prepare(
        `INSERT INTO courses (slug, title, category, batch_timing, fee_amount, duration, syllabus_json, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(slug, title, category, batchTiming, feeAmount, duration, JSON.stringify(syllabus), description);
    return getDb().prepare('SELECT * FROM courses WHERE id = ?').get(res.lastInsertRowid);
  },

  update(id, fields) {
    const map = {
      title: 'title',
      category: 'category',
      batchTiming: 'batch_timing',
      feeAmount: 'fee_amount',
      duration: 'duration',
      description: 'description',
      isActive: 'is_active',
    };
    const sets = [];
    const params = [];
    for (const [key, col] of Object.entries(map)) {
      if (fields[key] !== undefined) {
        sets.push(`${col} = ?`);
        params.push(fields[key]);
      }
    }
    if (fields.syllabus !== undefined) {
      sets.push('syllabus_json = ?');
      params.push(JSON.stringify(fields.syllabus));
    }
    if (sets.length === 0) return getDb().prepare('SELECT * FROM courses WHERE id = ?').get(id);
    params.push(id);
    getDb().prepare(`UPDATE courses SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    const row = getDb().prepare('SELECT * FROM courses WHERE id = ?').get(id);
    return row ? { ...row, syllabus: safeParse(row.syllabus_json) } : null;
  },
};

function safeParse(raw) {
  try {
    return JSON.parse(raw || '[]');
  } catch {
    return [];
  }
}

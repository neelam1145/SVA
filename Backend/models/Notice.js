import { getDb } from '../config/db.js';

export const NoticeModel = {
  list({ targetRole = 'all', category } = {}) {
    let sql = `
      SELECT n.*, u.name AS published_by_name
      FROM notices n
      LEFT JOIN users u ON u.id = n.published_by
      WHERE 1=1
    `;
    const params = [];
    if (targetRole !== 'admin') {
      sql += " AND (n.target_role = 'all' OR n.target_role = ?)";
      params.push(targetRole);
    }
    if (category && category !== 'all') {
      sql += ' AND n.category = ?';
      params.push(category);
    }
    sql += ' ORDER BY n.published_at DESC, n.id DESC';
    return getDb().prepare(sql).all(...params);
  },

  create({ title, body, category = 'general', priority = 'normal', targetRole = 'all', publishedBy }) {
    const res = getDb()
      .prepare(
        `INSERT INTO notices (title, body, category, priority, target_role, published_by)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(title, body, category, priority, targetRole, publishedBy);
    return getDb().prepare('SELECT * FROM notices WHERE id = ?').get(res.lastInsertRowid);
  },
};

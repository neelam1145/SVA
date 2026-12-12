import { getDb } from '../config/db.js';

const PUBLIC_COLS =
  'id, reg_no, name, email, phone, role, batch, subject, qualification, avatar_url, is_active, last_login_at, must_change_password, created_at';

const PUBLIC_COLS_U =
  'u.id, u.reg_no, u.name, u.email, u.phone, u.role, u.batch, u.subject, u.qualification, u.avatar_url, u.is_active, u.last_login_at, u.must_change_password, u.created_at';

export const UserModel = {
  findById(id) {
    return getDb().prepare(`SELECT ${PUBLIC_COLS} FROM users WHERE id = ?`).get(id);
  },

  findAuthById(id) {
    return getDb().prepare('SELECT * FROM users WHERE id = ?').get(id);
  },

  findAuthByIdentifier(identifier) {
    const val = String(identifier || '').trim();
    return getDb()
      .prepare(
        `SELECT * FROM users WHERE LOWER(reg_no) = LOWER(?) OR LOWER(email) = LOWER(?)`
      )
      .get(val, val);
  },

  findByResetTokenHash(tokenHash) {
    return getDb()
      .prepare(
        `SELECT * FROM users WHERE reset_token_hash = ? AND reset_token_expires_at > datetime('now')`
      )
      .get(tokenHash);
  },

  listStudents({ batch, search } = {}) {
    let sql = `SELECT ${PUBLIC_COLS} FROM users WHERE role = 'student' AND is_active = 1`;
    const params = [];
    if (batch && batch !== 'all') {
      sql += ' AND batch = ?';
      params.push(batch);
    }
    if (search) {
      sql += ' AND (LOWER(name) LIKE ? OR LOWER(reg_no) LIKE ?)';
      const q = `%${search.toLowerCase()}%`;
      params.push(q, q);
    }
    sql += ' ORDER BY reg_no ASC';
    return getDb().prepare(sql).all(...params);
  },

  listAll() {
    return getDb().prepare(`SELECT ${PUBLIC_COLS} FROM users ORDER BY role, reg_no`).all();
  },

  listPaginated({ role, batch, status, search, page = 1, limit = 25, excludeAdmins = false } = {}) {
    let where = 'WHERE 1=1';
    const params = [];

    if (excludeAdmins) where += " AND u.role IN ('student', 'faculty', 'reception')";
    if (role && role !== 'all') {
      where += ' AND u.role = ?';
      params.push(role);
    }
    if (batch && batch !== 'all') {
      where += ' AND u.batch = ?';
      params.push(batch);
    }
    if (status === 'active') {
      where += ' AND u.is_active = 1';
    } else if (status === 'disabled' || status === 'blocked') {
      where += ' AND u.is_active = 0';
    }
    if (search) {
      const q = `%${String(search).trim().toLowerCase()}%`;
      where +=
        ' AND (LOWER(u.name) LIKE ? OR LOWER(u.reg_no) LIKE ? OR LOWER(COALESCE(u.email, \'\')) LIKE ? OR LOWER(COALESCE(u.phone, \'\')) LIKE ?)';
      params.push(q, q, q, q);
    }

    const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
    const safePage = Math.max(Number(page) || 1, 1);
    const offset = (safePage - 1) * safeLimit;

    const totalRow = getDb()
      .prepare(`SELECT COUNT(*) AS count FROM users u ${where}`)
      .get(...params);

    const rows = getDb()
      .prepare(
        `SELECT ${PUBLIC_COLS_U},
                COALESCE(SUM(CASE WHEN f.status != 'paid' THEN 1 ELSE 0 END), 0) AS pending_fee_count,
                COALESCE(SUM(CASE WHEN f.status != 'paid' THEN f.amount_inr ELSE 0 END), 0) AS due_amount
         FROM users u
         LEFT JOIN fees f ON f.student_id = u.id
         ${where}
         GROUP BY u.id
         ORDER BY u.created_at DESC, u.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, safeLimit, offset);

    return {
      users: rows,
      total: Number(totalRow?.count || 0),
      page: safePage,
      limit: safeLimit,
    };
  },

  create({ regNo, name, email, phone, passwordHash, role, batch = null, subject = null, qualification = null, mustChangePassword = false }) {
    const cleanRegNo = String(regNo || '').trim();
    const cleanEmail = email ? String(email).trim().toLowerCase() : null;
    const res = getDb()
      .prepare(
        `INSERT INTO users (reg_no, name, email, phone, password_hash, role, batch, subject, qualification, must_change_password)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        cleanRegNo,
        name,
        cleanEmail,
        phone || null,
        passwordHash,
        role,
        batch,
        subject,
        qualification,
        mustChangePassword ? 1 : 0
      );
    return this.findById(res.lastInsertRowid);
  },

  updateProfile(id, fields) {
    const allowed = ['name', 'email', 'phone', 'batch', 'subject', 'qualification', 'role'];
    const sets = [];
    const params = [];
    for (const key of allowed) {
      if (fields[key] !== undefined) {
        sets.push(`${key} = ?`);
        let val = fields[key] === '' ? null : fields[key];
        if (key === 'email' && val !== null) {
          val = String(val).trim().toLowerCase();
        }
        params.push(val);
      }
    }
    if (sets.length === 0) return this.findById(id);
    params.push(id);
    getDb().prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return this.findById(id);
  },

  touchLastLogin(id) {
    getDb().prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(id);
  },

  setResetToken(id, tokenHash, expiresAt) {
    getDb()
      .prepare('UPDATE users SET reset_token_hash = ?, reset_token_expires_at = ? WHERE id = ?')
      .run(tokenHash, expiresAt, id);
  },

  updatePassword(id, passwordHash, version, resetHash = null) {
    const result = getDb().prepare(`
      UPDATE users SET password_hash = ?, must_change_password = 0, reset_token_hash = NULL,
        reset_token_expires_at = NULL, token_version = token_version + 1
      WHERE id = ? AND token_version = ? AND is_active = 1
        AND (? IS NULL OR (reset_token_hash = ? AND reset_token_expires_at > datetime('now')))
    `).run(passwordHash, id, version, resetHash, resetHash);
    return result.changes === 1;
  },

  setTempPassword(id, passwordHash) {
    getDb()
      .prepare(
        'UPDATE users SET password_hash = ?, must_change_password = 1, reset_token_hash = NULL, reset_token_expires_at = NULL, token_version = token_version + 1 WHERE id = ?'
      )
      .run(passwordHash, id);
    return this.findById(id);
  },

  incrementTokenVersion(id) {
    getDb()
      .prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?')
      .run(id);
  },

  setActiveStatus(id, isActive) {
    getDb()
      .prepare('UPDATE users SET is_active = ?, token_version = token_version + 1 WHERE id = ?')
      .run(isActive ? 1 : 0, id);
    return this.findById(id);
  },

  updateAvatar(id, avatarUrl) {
    getDb().prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(avatarUrl, id);
    return this.findById(id);
  },
};

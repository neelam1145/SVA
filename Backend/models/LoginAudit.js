import { getDb } from '../config/db.js';
import { IST_SQL_OFFSET } from '../utils/istTime.js';

export const LoginAuditModel = {
  log({
    userId = null,
    identifier,
    regNo = null,
    role = null,
    event,
    actorId = null,
    ipAddress = null,
    userAgent = null,
  }) {
    const res = getDb()
      .prepare(
        `INSERT INTO login_audit (user_id, identifier, reg_no, role, event, actor_id, ip_address, user_agent)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, String(identifier || ''), regNo, role, event, actorId, ipAddress, userAgent);
    return getDb().prepare('SELECT * FROM login_audit WHERE id = ?').get(res.lastInsertRowid);
  },

  list({ event, role, search, date, page = 1, limit = 30 } = {}) {
    let where = 'WHERE 1=1';
    const params = [];

    if (event && event !== 'all') {
      where += ' AND la.event = ?';
      params.push(event);
    }
    if (role && role !== 'all') {
      where += ' AND la.role = ?';
      params.push(role);
    }
    if (date) {
      where += ` AND date(la.created_at, '${IST_SQL_OFFSET}') = ?`;
      params.push(date);
    }
    if (search) {
      const q = `%${String(search).trim().toLowerCase()}%`;
      where +=
        " AND (LOWER(la.identifier) LIKE ? OR LOWER(COALESCE(la.reg_no, '')) LIKE ? OR LOWER(COALESCE(u.name, '')) LIKE ?)";
      params.push(q, q, q);
    }

    const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
    const safePage = Math.max(Number(page) || 1, 1);
    const offset = (safePage - 1) * safeLimit;

    const totalRow = getDb()
      .prepare(
        `SELECT COUNT(*) AS count
         FROM login_audit la
         LEFT JOIN users u ON u.id = la.user_id
         ${where}`
      )
      .get(...params);

    const logs = getDb()
      .prepare(
        `SELECT la.*,
                u.name AS user_name,
                actor.name AS actor_name,
                actor.reg_no AS actor_reg_no
         FROM login_audit la
         LEFT JOIN users u ON u.id = la.user_id
         LEFT JOIN users actor ON actor.id = la.actor_id
         ${where}
         ORDER BY la.created_at DESC, la.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, safeLimit, offset);

    return {
      logs,
      total: Number(totalRow?.count || 0),
      page: safePage,
      limit: safeLimit,
    };
  },

  countTodayFailed() {
    const row = getDb()
      .prepare(
        `SELECT COUNT(*) AS count
         FROM login_audit
         WHERE event IN ('login_failed', 'login_blocked')
           AND date(created_at, '${IST_SQL_OFFSET}') = date('now', '${IST_SQL_OFFSET}')`
      )
      .get();
    return Number(row?.count || 0);
  },

  countRecentLoginsToday() {
    const row = getDb()
      .prepare(
        `SELECT COUNT(*) AS count
         FROM login_audit
         WHERE event = 'login_success'
           AND date(created_at, '${IST_SQL_OFFSET}') = date('now', '${IST_SQL_OFFSET}')`
      )
      .get();
    return Number(row?.count || 0);
  },

  pruneOlderThan(retentionDays = 90) {
    const days = Math.max(1, Math.floor(Number(retentionDays) || 90));
    const res = getDb()
      .prepare("DELETE FROM login_audit WHERE created_at < datetime('now', ?)")
      .run(`-${days} days`);
    return Number(res.changes || 0);
  },
};

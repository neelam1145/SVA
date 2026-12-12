import { getDb } from '../config/db.js';
import { IST_SQL_OFFSET } from '../utils/istTime.js';

export const CampusEntryLogModel = {
  findById(id) {
    return getDb()
      .prepare(
        `SELECT cel.*,
                u.reg_no AS user_reg_no,
                u.role AS user_role,
                staff.name AS logged_by_name
         FROM campus_entry_logs cel
         LEFT JOIN users u ON u.id = cel.user_id
         LEFT JOIN users staff ON staff.id = cel.logged_by
         WHERE cel.id = ?`
      )
      .get(id);
  },

  findOpenForUser(userId) {
    if (!userId) return null;
    return getDb()
      .prepare('SELECT * FROM campus_entry_logs WHERE user_id = ? AND check_out_at IS NULL')
      .get(userId);
  },

  checkIn({
    userId = null,
    visitorName,
    phone = null,
    entryType,
    batch = null,
    purpose = null,
    loggedBy = null,
    notes = null,
  }) {
    if (userId) {
      const open = this.findOpenForUser(userId);
      if (open) {
        return { conflict: true, openEntry: open };
      }
    }

    try {
      const res = getDb()
        .prepare(
          `INSERT INTO campus_entry_logs (user_id, visitor_name, phone, entry_type, batch, purpose, logged_by, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          userId || null,
          visitorName,
          phone || null,
          entryType,
          batch || null,
          purpose || null,
          loggedBy || null,
          notes || null
        );
      return { entry: this.findById(res.lastInsertRowid) };
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return { conflict: true, openEntry: this.findOpenForUser(userId) };
      }
      throw err;
    }
  },

  checkOut(id) {
    const existing = this.findById(id);
    if (!existing) return { notFound: true };
    if (existing.check_out_at) {
      return { alreadyCheckedOut: true, entry: existing };
    }
    getDb()
      .prepare("UPDATE campus_entry_logs SET check_out_at = datetime('now') WHERE id = ? AND check_out_at IS NULL")
      .run(id);
    return { entry: this.findById(id) };
  },

  list({ date, entryType, openOnly = false, search, limit = 100 } = {}) {
    let where = 'WHERE 1=1';
    const params = [];

    if (date) {
      where += ` AND date(cel.check_in_at, '${IST_SQL_OFFSET}') = ?`;
      params.push(date);
    }
    if (entryType && entryType !== 'all') {
      where += ' AND cel.entry_type = ?';
      params.push(entryType);
    }
    if (openOnly) {
      where += ' AND cel.check_out_at IS NULL';
    }
    if (search) {
      const q = `%${String(search).trim().toLowerCase()}%`;
      where +=
        " AND (LOWER(cel.visitor_name) LIKE ? OR LOWER(COALESCE(cel.phone, '')) LIKE ? OR LOWER(COALESCE(u.reg_no, '')) LIKE ? OR LOWER(COALESCE(cel.batch, '')) LIKE ?)";
      params.push(q, q, q, q);
    }

    const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 300);

    return getDb()
      .prepare(
        `SELECT cel.*,
                u.reg_no AS user_reg_no,
                u.role AS user_role,
                staff.name AS logged_by_name
         FROM campus_entry_logs cel
         LEFT JOIN users u ON u.id = cel.user_id
         LEFT JOIN users staff ON staff.id = cel.logged_by
         ${where}
         ORDER BY CASE WHEN cel.check_out_at IS NULL THEN 0 ELSE 1 END ASC, cel.check_in_at DESC, cel.id DESC
         LIMIT ?`
      )
      .all(...params, safeLimit);
  },

  todayStats() {
    const row = getDb()
      .prepare(
        `SELECT
           COUNT(CASE WHEN date(check_in_at, '${IST_SQL_OFFSET}') = date('now', '${IST_SQL_OFFSET}') THEN 1 END) AS checked_in_today,
           COUNT(CASE WHEN check_out_at IS NULL THEN 1 END) AS currently_inside
         FROM campus_entry_logs`
      )
      .get();
    return {
      checkedInToday: Number(row?.checked_in_today || 0),
      currentlyInside: Number(row?.currently_inside || 0),
    };
  },

  pruneOlderThan(retentionDays = 180) {
    const days = Math.max(1, Math.floor(Number(retentionDays) || 180));
    const maxAbandonedDays = Math.max(days * 2, 365);
    const res = getDb()
      .prepare(
        `DELETE FROM campus_entry_logs
         WHERE (check_in_at < datetime('now', ?) AND check_out_at IS NOT NULL)
            OR check_in_at < datetime('now', ?)`
      )
      .run(`-${days} days`, `-${maxAbandonedDays} days`);
    return Number(res.changes || 0);
  },
};

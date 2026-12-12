import { getDb } from '../config/db.js';

export const EnquiryModel = {
  create({ firstName, lastName = '', email, phone, course, message }) {
    const res = getDb()
      .prepare(
        `INSERT INTO enquiries (first_name, last_name, email, phone, course, message)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(firstName, lastName, email, phone, course, message);
    return getDb().prepare('SELECT * FROM enquiries WHERE id = ?').get(res.lastInsertRowid);
  },

  findById(id) {
    return getDb().prepare('SELECT * FROM enquiries WHERE id = ?').get(id);
  },

  listAll() {
    return getDb().prepare('SELECT * FROM enquiries ORDER BY created_at DESC, id DESC').all();
  },

  updateStatus(id, status) {
    getDb().prepare('UPDATE enquiries SET status = ? WHERE id = ?').run(status, id);
    return getDb().prepare('SELECT * FROM enquiries WHERE id = ?').get(id);
  },
};

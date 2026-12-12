import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..');

let dbInstance = null;

export function getDbPath() {
  const configured = process.env.DB_PATH || './data/sva.sqlite';
  if (configured === ':memory:') return ':memory:';
  return path.isAbsolute(configured) ? configured : path.resolve(backendRoot, configured);
}

export function getDb() {
  if (dbInstance) return dbInstance;
  const dbPath = getDbPath();
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  dbInstance = new DatabaseSync(dbPath);
  dbInstance.exec('PRAGMA journal_mode = WAL;');
  dbInstance.exec('PRAGMA foreign_keys = ON;');
  initSchema(dbInstance);
  return dbInstance;
}

export function closeDb() {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore close errors
    }
    dbInstance = null;
  }
}

export function resetDbForTests(customDbPath = ':memory:') {
  closeDb();
  process.env.DB_PATH = customDbPath;
  return getDb();
}

export function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reg_no TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      email TEXT UNIQUE,
      phone TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('student', 'faculty', 'reception', 'admin')),
      batch TEXT,
      subject TEXT,
      qualification TEXT,
      avatar_url TEXT,
      reset_token_hash TEXT,
      reset_token_expires_at TEXT,
      token_version INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      must_change_password INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('school', 'competitive')),
      batch_timing TEXT NOT NULL,
      fee_amount INTEGER NOT NULL DEFAULT 0,
      duration TEXT NOT NULL,
      syllabus_json TEXT NOT NULL DEFAULT '[]',
      description TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      batch TEXT NOT NULL,
      subject TEXT NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('present', 'absent', 'late')),
      marked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      remarks TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, date, subject)
    );

    CREATE TABLE IF NOT EXISTS test_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      batch TEXT NOT NULL,
      test_date TEXT NOT NULL,
      max_marks REAL NOT NULL,
      obtained_marks REAL NOT NULL,
      rank INTEGER,
      remarks TEXT,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS study_materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      batch TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('pdf', 'video', 'practice', 'formula')),
      description TEXT,
      file_url TEXT,
      external_url TEXT,
      is_public INTEGER NOT NULL DEFAULT 0,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS doubts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      topic TEXT NOT NULL,
      question TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'replied', 'resolved')),
      reply TEXT,
      replied_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      replied_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general' CHECK(category IN ('exam', 'holiday', 'batch', 'general', 'fee')),
      priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('normal', 'important', 'urgent')),
      target_role TEXT NOT NULL DEFAULT 'all' CHECK(target_role IN ('all', 'student', 'faculty')),
      published_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      published_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      academic_year TEXT NOT NULL DEFAULT '2026-27',
      installment_no INTEGER NOT NULL,
      label TEXT NOT NULL,
      amount_inr INTEGER NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'paid', 'overdue')),
      paid_at TEXT,
      receipt_no TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_fees_student_status ON fees(student_id, status);
    CREATE INDEX IF NOT EXISTS idx_fees_status_due_date ON fees(status, due_date);

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      fee_id INTEGER REFERENCES fees(id) ON DELETE SET NULL,
      payment_type TEXT NOT NULL CHECK(payment_type IN ('fee', 'product')),
      item_name TEXT NOT NULL,
      buyer_name TEXT,
      buyer_email TEXT,
      buyer_phone TEXT,
      amount_inr INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      razorpay_order_id TEXT UNIQUE NOT NULL,
      razorpay_payment_id TEXT,
      razorpay_signature TEXT,
      method TEXT,
      status TEXT NOT NULL DEFAULT 'created' CHECK(status IN ('created', 'paid', 'failed')),
      receipt_path TEXT,
      metadata_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      paid_at TEXT
    );

    CREATE TABLE IF NOT EXISTS scholarships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      current_class TEXT NOT NULL,
      school_name TEXT,
      exam_date TEXT NOT NULL DEFAULT '2027-01-10',
      roll_number TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'registered' CHECK(status IN ('registered', 'appeared', 'awarded')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS enquiries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      first_name TEXT NOT NULL,
      last_name TEXT,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      course TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'contacted', 'enrolled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS timetable_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch TEXT NOT NULL,
      day_of_week TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      subject TEXT NOT NULL,
      faculty_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      faculty_name TEXT NOT NULL,
      room TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS calendar_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      event_date TEXT NOT NULL,
      event_type TEXT NOT NULL CHECK(event_type IN ('exam', 'holiday', 'batch', 'scholarship')),
      description TEXT,
      batch TEXT DEFAULT 'all'
    );

    CREATE TABLE IF NOT EXISTS analytics_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_name TEXT NOT NULL,
      page_path TEXT NOT NULL DEFAULT '/',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS login_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      identifier TEXT NOT NULL,
      reg_no TEXT,
      role TEXT,
      event TEXT NOT NULL CHECK(event IN (
        'login_success',
        'login_failed',
        'login_blocked',
        'logout',
        'force_logout',
        'password_reset',
        'password_changed',
        'account_toggled'
      )),
      actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_login_audit_user_created ON login_audit(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_login_audit_event_created ON login_audit(event, created_at DESC);

    CREATE TABLE IF NOT EXISTS campus_entry_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      visitor_name TEXT NOT NULL,
      phone TEXT,
      entry_type TEXT NOT NULL CHECK(entry_type IN ('student', 'faculty', 'visitor')),
      batch TEXT,
      purpose TEXT,
      check_in_at TEXT NOT NULL DEFAULT (datetime('now')),
      check_out_at TEXT,
      logged_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      notes TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_campus_entry_checkin ON campus_entry_logs(check_in_at DESC);
    CREATE INDEX IF NOT EXISTS idx_campus_entry_user_checkin ON campus_entry_logs(user_id, check_in_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_campus_entry_open_user
      ON campus_entry_logs(user_id)
      WHERE user_id IS NOT NULL AND check_out_at IS NULL;

    CREATE TABLE IF NOT EXISTS processed_webhooks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT UNIQUE NOT NULL,
      event_type TEXT NOT NULL,
      processed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_processed_webhooks_event_id ON processed_webhooks(event_id);
  `);

  migrateUsersSchema(db);
  ensureCaseInsensitiveUserIndexes(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS staff_mfa (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      encrypted_secret TEXT NOT NULL,
      last_counter INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recovery_codes (
      user_id INTEGER NOT NULL REFERENCES staff_mfa(user_id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      PRIMARY KEY (user_id, code_hash)
    );
    CREATE TABLE IF NOT EXISTS login_challenges (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_version INTEGER NOT NULL,
      setup_secret TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS portal_sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_version INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      last_seen INTEGER NOT NULL,
      verified_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      mfa_verified INTEGER NOT NULL,
      device TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_session_user ON portal_sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_session_expiry ON portal_sessions(expires_at);
    CREATE TABLE IF NOT EXISTS security_events (
      id INTEGER PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      event TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TRIGGER IF NOT EXISTS revoke_user_sessions AFTER UPDATE OF token_version ON users
    WHEN NEW.token_version <> OLD.token_version BEGIN
      DELETE FROM portal_sessions WHERE user_id = NEW.id;
      DELETE FROM login_challenges WHERE user_id = NEW.id;
    END;
  `);
}

function ensureCaseInsensitiveUserIndexes(db) {
  const dupReg = db
    .prepare('SELECT LOWER(reg_no) AS k, COUNT(*) AS c FROM users GROUP BY LOWER(reg_no) HAVING c > 1')
    .get();
  if (!dupReg) {
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_reg_no_nocase ON users(LOWER(reg_no));');
  }
  const dupEmail = db
    .prepare(
      'SELECT LOWER(email) AS k, COUNT(*) AS c FROM users WHERE email IS NOT NULL GROUP BY LOWER(email) HAVING c > 1'
    )
    .get();
  if (!dupEmail) {
    db.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_nocase ON users(LOWER(email)) WHERE email IS NOT NULL;'
    );
  }
}

function migrateUsersSchema(db) {
  const tableMeta = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get();
  const existingCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);

  if (tableMeta?.sql && !tableMeta.sql.includes("'reception'")) {
    const hasTokenVersion = existingCols.includes('token_version');
    const hasLastLogin = existingCols.includes('last_login_at');
    const hasMustChange = existingCols.includes('must_change_password');

    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          reg_no TEXT UNIQUE NOT NULL,
          name TEXT NOT NULL,
          email TEXT UNIQUE,
          phone TEXT,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('student', 'faculty', 'reception', 'admin')),
          batch TEXT,
          subject TEXT,
          qualification TEXT,
          avatar_url TEXT,
          reset_token_hash TEXT,
          reset_token_expires_at TEXT,
          token_version INTEGER NOT NULL DEFAULT 1,
          is_active INTEGER NOT NULL DEFAULT 1,
          last_login_at TEXT,
          must_change_password INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO users_new (
          id, reg_no, name, email, phone, password_hash, role, batch, subject, qualification,
          avatar_url, reset_token_hash, reset_token_expires_at, token_version, is_active,
          last_login_at, must_change_password, created_at
        )
        SELECT
          id, reg_no, name, email, phone, password_hash, role, batch, subject, qualification,
          avatar_url, reset_token_hash, reset_token_expires_at,
          ${hasTokenVersion ? 'token_version' : '1'},
          is_active,
          ${hasLastLogin ? 'last_login_at' : 'NULL'},
          ${hasMustChange ? 'must_change_password' : '0'},
          created_at
        FROM users;
        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
      `);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  const postCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!postCols.includes('token_version')) {
    db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;');
  }
  if (!postCols.includes('last_login_at')) {
    db.exec('ALTER TABLE users ADD COLUMN last_login_at TEXT;');
  }
  if (!postCols.includes('must_change_password')) {
    db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;');
  }
}

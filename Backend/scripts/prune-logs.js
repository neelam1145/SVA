import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { closeDb, getDb } from '../config/db.js';
import { getCampusEntryRetentionDays, getLoginAuditRetentionDays } from '../config/env.js';
import { CampusEntryLogModel } from '../models/CampusEntryLog.js';
import { LoginAuditModel } from '../models/LoginAudit.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..');

export function pruneExpiredLogs({
  loginAuditDays = getLoginAuditRetentionDays(),
  campusEntryDays = getCampusEntryRetentionDays(),
} = {}) {
  const db = getDb();
  db.prepare('DELETE FROM login_challenges WHERE expires_at <= ?').run(Date.now());
  db.prepare('DELETE FROM portal_sessions WHERE expires_at <= ?').run(Date.now());
  db.prepare("DELETE FROM security_events WHERE created_at < datetime('now', ?)").run('-' + loginAuditDays + ' days');
  const deletedLoginAudit = LoginAuditModel.pruneOlderThan(loginAuditDays);
  const deletedCampusEntries = CampusEntryLogModel.pruneOlderThan(campusEntryDays);
  return {
    loginAuditDays,
    campusEntryDays,
    deletedLoginAudit,
    deletedCampusEntries,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  dotenv.config({ path: path.join(backendRoot, '.env') });
  try {
    const result = pruneExpiredLogs();
    console.log(
      `Log retention prune complete: removed ${result.deletedLoginAudit} login_audit rows (>${result.loginAuditDays}d) and ${result.deletedCampusEntries} campus_entry_logs rows (>${result.campusEntryDays}d).`
    );
  } finally {
    closeDb();
  }
}

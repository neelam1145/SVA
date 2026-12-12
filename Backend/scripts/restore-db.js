import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { invalidateRestoredAccess } from './recovery.js';
import { getDbPath } from '../config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(backendRoot, '.env') });

export function restoreDatabase({ backupPath, targetDbPath = getDbPath() } = {}) {
  if (!backupPath || !fs.existsSync(backupPath)) {
    throw new Error(`Backup file not found: ${backupPath}`);
  }
  if (!targetDbPath || targetDbPath === ':memory:') {
    throw new Error('Cannot restore into :memory: target');
  }

  // 1. Validate source backup integrity before touching live database
  const srcDb = new DatabaseSync(backupPath);
  try {
    const check = srcDb.prepare('PRAGMA integrity_check;').get();
    if (!check || check.integrity_check !== 'ok') {
      throw new Error(`Backup file is corrupted: ${backupPath}`);
    }
  } finally {
    srcDb.close();
  }

  fs.mkdirSync(path.dirname(targetDbPath), { recursive: true });

  // 2. Preserve safety copy of previous DB before replacing
  let safetyCopy = null;
  if (fs.existsSync(targetDbPath)) {
    safetyCopy = `${targetDbPath}.pre-restore-${Date.now()}.bak`;
    fs.copyFileSync(targetDbPath, safetyCopy);
  }

  // 3. Remove stale WAL/SHM files cleanly and copy verified snapshot into place
  for (const suffix of ['-wal', '-shm']) {
    if (fs.existsSync(`${targetDbPath}${suffix}`)) {
      fs.unlinkSync(`${targetDbPath}${suffix}`);
    }
  }
  fs.copyFileSync(backupPath, targetDbPath);

  const restored = new DatabaseSync(targetDbPath);
  try {
    if (restored.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name='token_version'").get()) {
      invalidateRestoredAccess(restored);
    }
    const users = restored.prepare('SELECT COUNT(*) AS c FROM users').get();
    return { targetDbPath, safetyCopy, userCount: Number(users?.c || 0) };
  } finally {
    restored.close();
  }
}

if (process.argv[1] && process.argv[1] === __filename) {
  const backupArg = process.argv[2];
  if (!backupArg) {
    console.error('Usage: node scripts/restore-db.js <path-to-backup.sqlite>');
    process.exit(1);
  }
  const resolved = path.resolve(process.cwd(), backupArg);
  const res = restoreDatabase({ backupPath: resolved });
  console.log(`Restored database cleanly (${res.userCount} users). Safety copy: ${res.safetyCopy || 'none'}`);
}

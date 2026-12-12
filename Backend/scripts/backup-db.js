import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { getDbPath } from '../config/db.js';
import { getBackupDir, getOffsiteBackupDir } from '../config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(backendRoot, '.env') });

function pruneOldBackups(dir, keep) {
  if (!Number.isInteger(keep) || keep <= 0) return;
  const existing = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('sva-backup-') && f.endsWith('.sqlite'))
    .sort()
    .reverse();
  for (const stale of existing.slice(keep)) {
    fs.unlinkSync(path.join(dir, stale));
  }
}

function verifySqliteSnapshot(filePath) {
  const verifyDb = new DatabaseSync(filePath);
  try {
    const check = verifyDb.prepare('PRAGMA integrity_check;').get();
    if (!check || check.integrity_check !== 'ok') {
      throw new Error(`Backup integrity check failed for ${filePath}`);
    }
  } finally {
    verifyDb.close();
  }
}

export function createTempSqliteSnapshot(dbPath = getDbPath()) {
  if (!dbPath || dbPath === ':memory:' || !fs.existsSync(dbPath)) {
    throw new Error(`Source database file not found: ${dbPath}`);
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const tmpFile = path.join(os.tmpdir(), `sva-snapshot-${stamp}-${process.pid}.sqlite`);
  const escapedOut = tmpFile.replace(/'/g, "''");
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`VACUUM INTO '${escapedOut}';`);
  } finally {
    db.close();
  }
  verifySqliteSnapshot(tmpFile);
  return tmpFile;
}

export function backupDatabase({
  dbPath = getDbPath(),
  backupDir,
  offsiteDir = getOffsiteBackupDir(),
  keep = 14,
} = {}) {
  const targetBackupDir = backupDir || getBackupDir(dbPath);
  if (!dbPath || dbPath === ':memory:' || !fs.existsSync(dbPath)) {
    throw new Error(`Source database file not found: ${dbPath}`);
  }
  fs.mkdirSync(targetBackupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `sva-backup-${stamp}.sqlite`;
  const outPath = path.join(targetBackupDir, filename);
  const escapedOut = outPath.replace(/'/g, "''");

  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`VACUUM INTO '${escapedOut}';`);
  } finally {
    db.close();
  }

  verifySqliteSnapshot(outPath);
  pruneOldBackups(targetBackupDir, keep);

  if (offsiteDir && path.resolve(offsiteDir) !== path.resolve(targetBackupDir)) {
    fs.mkdirSync(offsiteDir, { recursive: true });
    const offsitePath = path.join(offsiteDir, filename);
    fs.copyFileSync(outPath, offsitePath);
    verifySqliteSnapshot(offsitePath);
    pruneOldBackups(offsiteDir, keep);
  }

  return outPath;
}

if (process.argv[1] && process.argv[1] === __filename) {
  const backupFile = backupDatabase();
  console.log(`Database backup created & verified: ${backupFile}`);
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { getDbPath } from '../config/db.js';
import { getUploadsDir } from '../config/env.js';
import { isPathInsideDir } from '../utils/pathSafety.js';
import { backupDatabase } from './backup-db.js';

function recoveryKey() {
  const hex = process.env.BACKUP_ENCRYPTION_KEY?.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(hex || '') || /^(.)\1+$/.test(hex) ||
    [process.env.JWT_SECRET, process.env.MFA_ENCRYPTION_KEY].some(k => k?.trim().toLowerCase() === hex)) {
    throw new Error('Set a separate 32-byte hexadecimal BACKUP_ENCRYPTION_KEY.');
  }
  return Buffer.from(hex, 'hex');
}

function* files(dir, prefix = 'uploads') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const name = prefix + '/' + entry.name;
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(absolute, name);
    else if (entry.isFile()) yield { name, absolute };
    else throw new Error('Uploads must contain only regular files and directories.');
  }
}

async function writeNew(target, source, action) {
  if (!target || fs.existsSync(target)) throw new Error('Choose a new, unused destination directory.');
  const root = fs.realpathSync(source);
  const parent = fs.realpathSync(path.dirname(path.resolve(target)));
  const out = path.join(parent, path.basename(target));
  if (out === root || isPathInsideDir(root, out)) throw new Error('Keep the destination outside the source directory.');
  const stage = fs.mkdtempSync(path.join(parent, '.sva-recovery-'));
  try {
    const result = await action(stage);
    if (fs.existsSync(out)) throw new Error('Destination already exists.');
    fs.renameSync(stage, out);
    return result;
  } catch (err) {
    fs.rmSync(stage, { recursive: true, force: true });
    throw err;
  }
}

async function transfer(source, dest, cipher, encrypt) {
  const hash = createHash('sha256');
  const input = fs.createReadStream(source, { flags: fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) });
  const output = fs.createWriteStream(dest, { mode: 0o600, flags: 'wx' });
  (encrypt ? input : cipher).on('data', chunk => hash.update(chunk));
  await pipeline(input, cipher, output);
  return hash.digest('hex');
}

export async function backupFull(target, dbPath = getDbPath(), uploads = getUploadsDir()) {
  const key = recoveryKey();
  if (!fs.lstatSync(uploads).isDirectory()) throw new Error('Expected an uploads directory.');
  return writeNew(target, uploads, async stage => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sva-private-'));
    try {
      const snapshot = backupDatabase({ dbPath, backupDir: temp, offsiteDir: null });
      const entries = [];
      for (const { name, absolute } of [{ name: 'sva.sqlite', absolute: snapshot }, ...files(uploads)]) {
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', key, iv);
        cipher.setAAD(Buffer.from(name));
        const hash = await transfer(absolute, path.join(stage, entries.length + '.bin'), cipher, true);
        entries.push({ name, hash, iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex') });
      }
      const nonce = randomBytes(12);
      const seal = createCipheriv('aes-256-gcm', key, nonce);
      seal.setAAD(Buffer.from('sva-manifest-v1'));
      const encrypted = Buffer.concat([seal.update(JSON.stringify(entries)), seal.final()]);
      fs.writeFileSync(path.join(stage, 'index.bin'), Buffer.concat([nonce, seal.getAuthTag(), encrypted]), { mode: 0o600 });
      return entries.length;
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });
}

export function invalidateRestoredAccess(db) {
  const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(r => r.name));
  db.exec('BEGIN IMMEDIATE');
  try {
    if (tables.has('portal_sessions')) db.exec('DELETE FROM portal_sessions');
    if (tables.has('login_challenges')) db.exec('DELETE FROM login_challenges');
    db.exec('UPDATE users SET token_version=token_version+1, reset_token_hash=NULL, reset_token_expires_at=NULL');
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export async function restoreFull(source, target) {
  const key = recoveryKey();
  return writeNew(target, source, async stage => {
    const index = fs.readFileSync(path.join(source, 'index.bin'));
    const open = createDecipheriv('aes-256-gcm', key, index.subarray(0, 12));
    open.setAAD(Buffer.from('sva-manifest-v1'));
    open.setAuthTag(index.subarray(12, 28));
    const entries = JSON.parse(Buffer.concat([open.update(index.subarray(28)), open.final()]).toString());
    if (entries[0]?.name !== 'sva.sqlite') throw new Error('Database missing from backup.');
    const uploads = path.join(stage, 'uploads');
    fs.mkdirSync(uploads, { mode: 0o700 });
    for (const [i, entry] of entries.entries()) {
      const dest = path.resolve(stage, entry.name);
      if (i > 0 && !isPathInsideDir(uploads, dest)) throw new Error('Invalid upload path.');
      fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(entry.iv, 'hex'));
      decipher.setAAD(Buffer.from(entry.name));
      decipher.setAuthTag(Buffer.from(entry.tag, 'hex'));
      const digest = await transfer(path.join(source, i + '.bin'), dest, decipher, false);
      if (digest !== entry.hash) throw new Error('Backup checksum failed.');
    }
    const db = new DatabaseSync(path.join(stage, 'sva.sqlite'));
    try {
      if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
          db.prepare('PRAGMA foreign_key_check').get()) throw new Error('SQLite validation failed.');
      invalidateRestoredAccess(db);
    } finally {
      db.close();
    }
    return entries.length;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [operation, source, dest] = process.argv.slice(2);
  if (operation === 'backup' && source && !dest) console.log('Files encrypted:', await backupFull(source));
  else if (operation === 'restore' && source && dest) console.log('Files verified and restored:', await restoreFull(source, dest));
  else throw new Error('Usage: npm run backup:full -- NEW_DIR or npm run restore:full -- BACKUP_DIR NEW_DIR');
}

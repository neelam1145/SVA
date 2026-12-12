import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { getDbPath } from '../config/db.js';
import {
  assertStrongBootstrapPassword,
  getBackupDir,
  getOffsiteBackupDir,
  getUploadsDir,
  isDeployedEnv,
  validateProductionConfig,
} from '../config/env.js';
import { getCustomProductsDir, listStoreProducts } from '../utils/productCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..');

function ensureWritableDirectory(label, directory) {
  fs.mkdirSync(directory, { recursive: true });
  fs.accessSync(directory, fs.constants.W_OK);
  console.log(`PASS ${label}: ${directory}`);
}

function hasExistingUsers(dbPath) {
  if (!fs.existsSync(dbPath)) return false;
  const db = new DatabaseSync(dbPath);
  try {
    const tbl = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
    if (!tbl) return false;
    const row = db.prepare('SELECT COUNT(*) AS count FROM users').get();
    return Number(row?.count || 0) > 0;
  } finally {
    db.close();
  }
}

export async function runDeploymentCheck() {
  validateProductionConfig();

  if (!isDeployedEnv()) {
    throw new Error('FATAL: Set NODE_ENV=production or NODE_ENV=staging before running the deployment check.');
  }

  const dbPath = getDbPath();
  if (!dbPath || dbPath === ':memory:') {
    throw new Error('FATAL: DB_PATH cannot use SQLite in-memory storage in production.');
  }

  ensureWritableDirectory('Database directory', path.dirname(dbPath));
  ensureWritableDirectory('Uploads directory', getUploadsDir());
  const backupDir = getBackupDir(dbPath);
  ensureWritableDirectory('Backups directory', backupDir);

  const offsiteDir = getOffsiteBackupDir();
  if (offsiteDir) {
    ensureWritableDirectory('Off-site backup directory', offsiteDir);
  }
  const hasSyncToken = String(process.env.BACKUP_SYNC_TOKEN || '').trim().length >= 32;
  const sameDiskBackup = path.resolve(path.dirname(backupDir)) === path.resolve(path.dirname(dbPath));
  if (sameDiskBackup && !offsiteDir && !hasSyncToken) {
    const msg =
      'Backup directory shares the same disk path as DB_PATH and no OFFSITE_BACKUP_DIR or BACKUP_SYNC_TOKEN is configured.';
    if (process.env.REQUIRE_OFFSITE_BACKUP === 'true') {
      throw new Error(`FATAL: ${msg}`);
    }
    console.warn(`WARN ${msg}`);
  } else {
    console.log('PASS Off-site backup replication or pull endpoint configured.');
  }

  const productsDir = getCustomProductsDir();
  const catalogProducts = await listStoreProducts();
  const missingDigitalPdfs = catalogProducts
    .filter((p) => p.fulfillmentType === 'digital_pdf' && !p.disabledByEnv && !p.hasPdf)
    .map((p) => p.slug);
  const missingOptionalPdfs = catalogProducts
    .filter((p) => p.fulfillmentType !== 'digital_pdf' && !p.disabledByEnv && !p.hasPdf)
    .map((p) => p.slug);

  if (missingDigitalPdfs.length > 0) {
    const msg = `Valid custom PDF files are missing/unreadable in ${productsDir} for enabled digital store slugs: ${missingDigitalPdfs.join(', ')}.`;
    if (process.env.REQUIRE_PRODUCT_PDFS === 'true') {
      throw new Error(`FATAL: ${msg}`);
    }
    console.warn(`WARN ${msg}`);
  }
  if (missingOptionalPdfs.length > 0) {
    console.warn(
      `WARN Valid custom PDF files are missing/unreadable in ${productsDir} for store slugs: ${missingOptionalPdfs.join(', ')}.`
    );
  }
  if (missingDigitalPdfs.length === 0 && missingOptionalPdfs.length === 0) {
    console.log('PASS Custom store fulfillment PDFs present and readable for all catalog items.');
  } else if (missingDigitalPdfs.length === 0) {
    console.log('PASS Enabled digital store PDFs present and readable.');
  }

  if (!hasExistingUsers(dbPath) && process.env.SEED_ALLOW_EMPTY_PROD !== 'true') {
    assertStrongBootstrapPassword(
      process.env.BOOTSTRAP_ADMIN_PASS || process.env.SEED_ADMIN_PASS,
      'BOOTSTRAP_ADMIN_PASS'
    );
    console.log('PASS First-boot admin bootstrap password configured.');
  } else {
    console.log('PASS Existing user records detected (or SEED_ALLOW_EMPTY_PROD=true).');
  }

  console.log('PASS Production environment and persistent storage configuration.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  dotenv.config({ path: path.join(backendRoot, '.env') });
  try {
    await runDeploymentCheck();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

// Create a consistent, timestamped backup of the SQLite database.
// Uses SQLite's VACUUM INTO, which produces a clean, fully-consistent copy
// even while the app is running (WAL-safe). Keeps the most recent N backups.
//
// Usage:  node src/scripts/backup.js  [optional-target-dir]
//         (or set BACKUP_DIR in server/.env — e.g. a NAS share \\NAS\finaxis-backups)
// Schedule this daily via Windows Task Scheduler (see DEPLOYMENT.md).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, statSync, unlinkSync, cpSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { DB_PATH, UPLOAD_DIR } from '../db.js';

const KEEP = 30; // retain the 30 most recent backups
const __dirname = dirname(fileURLToPath(import.meta.url));
// Target precedence: command-line argument > BACKUP_DIR in .env > server/backups.
const targetDir = process.argv[2] || (process.env.BACKUP_DIR || '').trim() || join(__dirname, '..', '..', 'backups');

// A backup that silently writes nowhere is worse than no backup at all: if the target is
// unreachable (NAS asleep, share not mapped, drive unplugged) stop with a non-zero exit so
// the scheduled task is reported as FAILED instead of quietly "succeeding" every night.
try {
  mkdirSync(targetDir, { recursive: true });
} catch (e) {
  console.error(`BACKUP FAILED: cannot reach the backup target: ${targetDir}`);
  console.error(`  ${e.message}`);
  console.error('  Check the NAS/share is online and BACKUP_DIR in server/.env is correct.');
  process.exit(1);
}

const now = new Date();
const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 23); // 2026-07-16T12-30-00-123
let outFile = join(targetDir, `app-${stamp}.db`);
// VACUUM INTO refuses to write over an existing file, so never hand it a name that is already
// there — e.g. a manual run in the same second as the scheduled one. Milliseconds make that
// almost impossible; the counter makes it certain.
for (let n = 2; existsSync(outFile); n++) outFile = join(targetDir, `app-${stamp}-${n}.db`);

try {
  const db = new DatabaseSync(DB_PATH);
  db.exec(`VACUUM INTO '${outFile.replace(/\\/g, '/').replace(/'/g, "''")}'`);
  db.close();
} catch (e) {
  console.error(`BACKUP FAILED: could not write the database snapshot to ${outFile}`);
  console.error(`  ${e.message}`);
  process.exit(1);
}
console.log(`Backup written: ${outFile}`);

// Uploaded document files live outside the database, so mirror them too.
// (A mirror rather than timestamped copies — otherwise 30 retained backups
// would multiply the storage of every attachment.)
//
// Incremental on purpose: uploads are written once under a UUID name and never modified, so
// a file that already exists at the destination is by definition identical. force:false skips
// those instead of re-copying the whole folder across the network every single night.
if (existsSync(UPLOAD_DIR)) {
  const uploadsDest = join(targetDir, 'uploads');
  const before = existsSync(uploadsDest) ? readdirSync(uploadsDest).length : 0;
  try {
    cpSync(UPLOAD_DIR, uploadsDest, { recursive: true, force: false, errorOnExist: false });
  } catch (e) {
    console.error(`BACKUP FAILED: database snapshot is written, but attachments could not be mirrored to ${uploadsDest}`);
    console.error(`  ${e.message}`);
    process.exit(1);
  }
  const after = readdirSync(uploadsDest).length;
  const total = readdirSync(UPLOAD_DIR).length;
  console.log(`Attachments mirrored: ${after - before} new, ${total} total → ${uploadsDest}`);
}

// prune old backups
const backups = readdirSync(targetDir)
  .filter((f) => f.startsWith('app-') && f.endsWith('.db'))
  .map((f) => ({ f, t: statSync(join(targetDir, f)).mtimeMs }))
  .sort((a, b) => b.t - a.t);
for (const old of backups.slice(KEEP)) {
  unlinkSync(join(targetDir, old.f));
  console.log(`Pruned old backup: ${old.f}`);
}

// Create a consistent, timestamped backup of the SQLite database.
// Uses SQLite's `VACUUM INTO`, which produces a clean, fully-consistent copy
// even while the app is running (WAL-safe). Keeps the most recent N backups.
//
// Usage:  node src/scripts/backup.js  [optional-target-dir]
// Schedule this daily via Windows Task Scheduler (see DEPLOYMENT.md).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, statSync, unlinkSync, cpSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { DB_PATH } from '../db.js';

const KEEP = 30; // retain the 30 most recent backups
const __dirname = dirname(fileURLToPath(import.meta.url));
const targetDir = process.argv[2] || join(__dirname, '..', '..', 'backups');
mkdirSync(targetDir, { recursive: true });

const now = new Date();
const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19); // 2026-07-16T12-30-00
const outFile = join(targetDir, `app-${stamp}.db`);

const db = new DatabaseSync(DB_PATH);
db.exec(`VACUUM INTO '${outFile.replace(/\\/g, '/').replace(/'/g, "''")}'`);
db.close();
console.log(`Backup written: ${outFile}`);

// Uploaded document files live outside the database, so mirror them too.
// (A mirror rather than timestamped copies — otherwise 30 retained backups
// would multiply the storage of every attachment.)
const uploadsSrc = join(__dirname, '..', '..', 'data', 'uploads');
if (existsSync(uploadsSrc)) {
  const uploadsDest = join(targetDir, 'uploads');
  cpSync(uploadsSrc, uploadsDest, { recursive: true, force: true });
  const count = readdirSync(uploadsSrc).length;
  console.log(`Attachments mirrored: ${count} file(s) → ${uploadsDest}`);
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

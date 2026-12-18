// Dev servers that do NOT fight the live app.
//
// `npm run dev` binds port 4000 — the same port the FinaxisLOS Windows service holds — so it
// dies with EADDRINUSE. This runs the dev API on another port (4001 by default) and points the
// Vite UI at it, so staff keep using the live app on 4000 while you develop.
//
//   npm run dev:safe                  API :4001 + UI :5173, with its OWN database
//   npm run dev:safe -- --live-data   same, but against the REAL database and uploads
//   npm run dev:safe -- --port 4002   use a different API port
//
// By default the dev server gets its own DATA_DIR (./dev-data), so test cases, junk uploads and
// deleted rows can never touch real client data. Delete that folder any time to start clean.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const liveData = argv.includes('--live-data');
const pi = argv.indexOf('--port');
const PORT = pi !== -1 && argv[pi + 1] ? argv[pi + 1] : '4001';
const DEV_DATA = join(root, 'dev-data');
const DEV_EMAIL = 'dev@finaxis.co.in';
const DEV_PASS = 'dev1234';

if (PORT === '4000') {
  console.error('\n  Port 4000 is the live app. Pick another port, or stop the service first:');
  console.error('    Stop-Service finaxislos.exe   (admin PowerShell)\n');
  process.exit(1);
}

const env = { ...process.env, PORT, VITE_API_BASE: `http://localhost:${PORT}/api` };
if (!liveData) {
  mkdirSync(DEV_DATA, { recursive: true });
  env.DATA_DIR = DEV_DATA;
}

console.log('');
console.log(`  API   http://localhost:${PORT}        (hot reload)`);
console.log('  UI    http://localhost:5173        <- open this one');
console.log(`  Data  ${liveData ? 'THE REAL DATABASE — changes are permanent' : DEV_DATA + '  (throwaway)'}`);
console.log('  Live  http://localhost:4000        untouched, still serving staff');
console.log('');
if (liveData) console.log('  !! --live-data: you are editing real client data. Be careful.\n');

// The UI reads VITE_API_BASE from the environment, which beats client/.env.local — so the
// ASP.NET override in that file is ignored here without anyone having to edit it.
//
// Spawned directly rather than through `concurrently`: passing quoted sub-commands through a
// Windows shell mangles its arguments. Every arg below is space-free, so nothing needs quoting.
const started = [];
const run = (label, prefix) => {
  const p = spawn('npm', ['--prefix', prefix, 'run', 'dev'],
    { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], shell: true });
  const tag = (buf) => String(buf).split(/\r?\n/).filter(Boolean).forEach((l) => console.log(`[${label}] ${l}`));
  p.stdout.on('data', tag);
  p.stderr.on('data', tag);
  p.on('close', (code) => {
    console.log(`[${label}] exited (${code})`);
    if (code) stopAll(code);
  });
  started.push(p);
  return p;
};
const stopAll = (code = 0) => {
  for (const p of started) { try { p.kill(); } catch {} }
  process.exit(code);
};
run('SERVER', 'server');
run('CLIENT', 'client');

// First run against a fresh dev database: it has no users, so nobody could log in. Wait for the
// server to create the schema, then add a dev-only login. Never for --live-data.
if (!liveData) {
  (async () => {
    const dbFile = join(DEV_DATA, 'app.db');
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const r = await fetch(`http://localhost:${PORT}/api/health`);
        if (!r.ok) continue;
      } catch { continue; }
      if (!existsSync(dbFile)) continue;
      let empty = false;
      try {
        const db = new DatabaseSync(dbFile);
        empty = db.prepare('SELECT COUNT(*) c FROM users').get().c === 0;
        db.close();
      } catch { continue; }
      if (empty) {
        console.log('\n  Fresh dev database — creating a dev-only login…');
        // NOT shell:true — a Windows shell would split "Dev User" into two arguments and
        // silently shift the role and password along by one.
        const mk = spawn(process.execPath, ['src/scripts/set-user.js', DEV_EMAIL, 'Dev User', 'Admin', DEV_PASS],
          { cwd: join(root, 'server'), env, stdio: 'ignore' });
        mk.on('close', () => console.log(`  Log in at http://localhost:5173 with  ${DEV_EMAIL} / ${DEV_PASS}\n`));
      }
      return;
    }
  })();
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

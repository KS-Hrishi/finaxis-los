// Preflight: refuse to start on a Node version that cannot run this app.
//
// Why this exists as a separate process rather than a check inside the app:
// the blocker is `node:sqlite`, which does not exist before Node 22.5 and needs
// --experimental-sqlite until Node 24. That failure happens while Node is still
// RESOLVING the module graph, so it fires before any code in config.js or
// index.js gets to run — a guard in there would never print. npm runs this file
// first via the "prestart" / "predev" / "preseed" / "prebackup" hooks, in its own
// process, so the message below is what a newcomer actually sees.
//
// `engines` in package.json only makes npm print a warning, which is easy to miss.

const MIN_MAJOR = 24;
const major = Number(process.versions.node.split('.')[0]);

if (!Number.isFinite(major) || major < MIN_MAJOR) {
  const line = '='.repeat(68);
  console.error(`
${line}
  FinAxis LOS needs Node ${MIN_MAJOR} or newer. You are running ${process.version}.

  The app stores data in SQLite through Node's own built-in 'node:sqlite'
  module, which is why there is no database server and nothing to compile.
  That module is not usable before Node ${MIN_MAJOR}, so the app cannot start.

  Install the current LTS from https://nodejs.org, reopen your terminal,
  check it with 'node -v', then run 'npm run install:all' again.
${line}
`);
  process.exit(1);
}

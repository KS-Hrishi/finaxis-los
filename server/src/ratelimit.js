// Login throttle + per-account lockout — the wall in front of /api/auth/login.
//
// In-memory only (two Maps), matching this app's single-process, <20-user design:
// no Redis, nothing external. Counters reset on server restart, which is fine at
// this scale — a restart clears any active lockout, it doesn't weaken anything.
//
// EVERY knob is read from server/.env, so limits can be loosened, tightened, or
// switched off entirely without touching code — just edit .env and restart:
//   LOGIN_RATELIMIT=off            → disable completely
//   LOGIN_MAX_ATTEMPTS=5           → failed tries per account before it locks
//   LOGIN_LOCKOUT_MINUTES=15       → how long a lock lasts
//   LOGIN_WINDOW_MINUTES=15        → rolling window failures are counted over
//   LOGIN_IP_MAX=30                → failed tries from one source before it locks
//
// Two layers:
//   1. Per-ACCOUNT lockout — the real protection against a targeted brute-force.
//      Keyed by the submitted email (whether or not the account exists), so it
//      never reveals which emails are real.
//   2. Per-SOURCE throttle — a lighter backstop against password-spraying. Behind
//      a reverse proxy (Tailscale Serve / Cloudflare Tunnel) the source collapses
//      to the proxy address, so this acts as a coarse global cap; the per-account
//      layer is what does the heavy lifting.

const num = (v, d) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
};

const ON = String(process.env.LOGIN_RATELIMIT ?? 'on').toLowerCase() !== 'off';
const MAX_ATTEMPTS = num(process.env.LOGIN_MAX_ATTEMPTS, 5);
const LOCKOUT_MS = num(process.env.LOGIN_LOCKOUT_MINUTES, 15) * 60_000;
const WINDOW_MS = num(process.env.LOGIN_WINDOW_MINUTES, 15) * 60_000;
const IP_MAX = num(process.env.LOGIN_IP_MAX, 30);

const accounts = new Map(); // key: lowercased email -> { fails, first, lockedUntil }
const sources = new Map();  // key: ip            -> { fails, first, lockedUntil }

const keyFor = (email) => String(email || '').trim().toLowerCase();
const mins = (ms) => Math.max(1, Math.ceil(ms / 60_000));

// Fetch (or freshly start) a counter, resetting it once its window has elapsed
// and it isn't currently locked.
function bucket(map, key) {
  const now = Date.now();
  let e = map.get(key);
  if (!e || (e.lockedUntil <= now && now - e.first > WINDOW_MS)) {
    e = { fails: 0, first: now, lockedUntil: 0 };
    map.set(key, e);
  }
  return e;
}

// Call BEFORE checking the password. Returns null when allowed, otherwise
// { retryAfterSec, message } describing the block.
export function checkLogin(email, ip) {
  if (!ON) return null;
  const now = Date.now();

  const a = accounts.get(keyFor(email));
  if (a && a.lockedUntil > now) {
    const ms = a.lockedUntil - now;
    return { retryAfterSec: Math.ceil(ms / 1000),
      message: `Too many failed attempts for this account. Try again in ${mins(ms)} minute(s), or ask your admin to reset your password.` };
  }

  const s = sources.get(ip);
  if (s && s.lockedUntil > now) {
    const ms = s.lockedUntil - now;
    return { retryAfterSec: Math.ceil(ms / 1000),
      message: `Too many failed sign-in attempts. Please wait ${mins(ms)} minute(s) and try again.` };
  }

  return null;
}

// Call after a WRONG password.
export function recordFailure(email, ip) {
  if (!ON) return;
  const now = Date.now();

  const a = bucket(accounts, keyFor(email));
  a.fails += 1;
  if (a.fails >= MAX_ATTEMPTS) { a.lockedUntil = now + LOCKOUT_MS; a.fails = 0; a.first = now; }

  const s = bucket(sources, ip);
  s.fails += 1;
  if (s.fails >= IP_MAX) { s.lockedUntil = now + LOCKOUT_MS; s.fails = 0; s.first = now; }
}

// Call after a SUCCESSFUL password — clears that account's failure streak so a
// correct login always wipes the slate. The source counter is left to decay on
// its own window (one good login shouldn't reset a spray in progress).
export function recordSuccess(email) {
  if (!ON) return;
  accounts.delete(keyFor(email));
}

export function rateLimitSummary() {
  return ON
    ? `login rate-limit ON — ${MAX_ATTEMPTS} tries/account → ${LOCKOUT_MS / 60_000}min lock (window ${WINDOW_MS / 60_000}min, source cap ${IP_MAX})`
    : 'login rate-limit OFF';
}

// Keep memory bounded — drop stale, unlocked counters every 10 minutes.
const sweep = setInterval(() => {
  const now = Date.now();
  for (const [k, e] of accounts) if (e.lockedUntil <= now && now - e.first > WINDOW_MS) accounts.delete(k);
  for (const [k, e] of sources) if (e.lockedUntil <= now && now - e.first > WINDOW_MS) sources.delete(k);
}, 10 * 60_000);
sweep.unref?.();

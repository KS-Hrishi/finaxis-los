import { scryptSync, randomBytes, timingSafeEqual, createHmac } from 'node:crypto';

const SECRET = process.env.AUTH_SECRET || 'finaxis-dev-secret-change-me-in-production';
const TOKEN_TTL_HOURS = 12;

// ---------- password hashing (scrypt, no native deps) ----------
export function hashPassword(pw) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(pw, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const hashBuf = Buffer.from(hash, 'hex');
  const testBuf = scryptSync(pw, salt, 64);
  return hashBuf.length === testBuf.length && timingSafeEqual(hashBuf, testBuf);
}

// ---------- stateless signed tokens (HMAC, JWT-like) ----------
const b64url = (buf) => Buffer.from(buf).toString('base64url');
const sign = (data) => createHmac('sha256', SECRET).update(data).digest('base64url');

export function issueToken(user) {
  const roles = (user.roles || user.role || '').split(',').map((r) => r.trim()).filter(Boolean);
  const payload = {
    uid: user.id,
    name: user.name,
    role: roles[0] || user.role, // primary role, for display
    roles,                       // full set — permissions are checked against this
    exp: Date.now() + TOKEN_TTL_HOURS * 3600 * 1000,
  };
  const body = b64url(JSON.stringify(payload));
  return `${body}.${sign(body)}`;
}

export function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (sign(body) !== sig) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

// ---------- express middleware ----------
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const payload = verifyToken(token);
  if (!payload) return res.status(401).json({ error: 'Unauthorized' });
  // tolerate tokens issued before multi-role existed
  if (!payload.roles?.length) payload.roles = payload.role ? [payload.role] : [];
  req.user = payload;
  next();
}

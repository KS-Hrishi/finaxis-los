import './config.js'; // must be first — loads .env before auth.js reads AUTH_SECRET
import express from 'express';
import cors from 'cors';
import { db, UPLOAD_DIR, storageStats } from './db.js';
import { STAGES, KANBAN_COLUMNS, PHASES, stageBySeq, MAX_SEQ, STAGE_SUBTASKS } from './stages.js';
import { computeLight, LIGHTS, daysInStage, caseAge, pendencyLight, PENDENCY_LIGHTS } from './status.js';
import { verifyPassword, hashPassword, issueToken, requireAuth } from './auth.js';
import { checkLogin, recordFailure, recordSuccess, rateLimitSummary } from './ratelimit.js';
import { can, globalPerms, caseCaps, requirePerm, ROLES, parseRoles, serializeRoles, validRoles, isPartner, requirePartner, PARTNER_ROLE } from './permissions.js';
import { startAutomation, runAutomation, runDailyDigest, runWeeklyDigest } from './automation.js';
import { mailConfigured, mailMode, sendMail } from './mailer.js';
import { buildCma } from './cma.js';
import { extractFromFile, readText } from './extract.js';
import { readZip } from './unzip.js';
import { TYPES, UNCLASSIFIED, UNCLASSIFIED_LABEL } from './classify.js';
import { ocrBuffer, ocrAvailable } from './ocr.js';
import { textToItems, csvToItems, xlsxRows, docxText } from './pendencylist.js';
import { parseOnePagerDocx } from './onepagerimport.js';
import { buildOnePagerDocx, inrText } from './onepagerdocx.js';
import { buildZip } from './zip.js';
import { DSA, DSA_VERSION } from './agreement.js';
import multer from 'multer';
import { existsSync, unlinkSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname, basename } from 'node:path';
import { randomUUID, randomBytes } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = join(__dirname, '..', '..', 'client', 'dist');
// UPLOAD_DIR comes from db.js so the server, the backup script and the CLI tools can never
// disagree about where the data lives (it is created and write-checked there).

// Uploaded files are stored on disk with a generated name (never the user's raw
// filename) and are only served back through an authenticated endpoint.
const ALLOWED_MIME = new Set([
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword',
]);
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => cb(null, `${randomUUID()}${extname(file.originalname).slice(0, 10)}`),
  }),
  // no per-file size limit (removed on request) — files stream to disk
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME.has(file.mimetype)) return cb(new Error('Unsupported file type. Allowed: PDF, JPG, PNG, WEBP, Word, Excel.'));
    cb(null, true);
  },
});

const app = express();
app.use(cors());
app.use(express.json());

// In production, serve the built React app (static assets) from the same server.
const SERVE_CLIENT = existsSync(CLIENT_DIST);
if (SERVE_CLIENT) app.use(express.static(CLIENT_DIST));

const nowISO = () => new Date().toISOString();

// ---------- helpers ----------
function enrichCase(c) {
  const stage = stageBySeq[c.current_stage_seq] || {};
  const light = computeLight(c);
  const connector = connectorOf(c.connector_id);
  return {
    ...c,
    stage_name: stage.name,
    phase: stage.phase,
    owner_role: stage.ownerRole,
    light,
    light_meta: LIGHTS[light],
    days_in_stage: daysInStage(c),
    age_days: caseAge(c),
    progress_pct: Math.round((c.current_stage_seq / MAX_SEQ) * 100),
    connector_code: connector?.code || null,
    connector_name: connector?.name || null,
  };
}

const userName = (id) => {
  if (!id) return null;
  const u = db.prepare('SELECT name FROM users WHERE id=?').get(id);
  return u ? u.name : null;
};

// The connector that sourced a case. Looked up per case like userName() — the list is
// ~24 rows and a page shows a handful of cases, so this is not worth caching.
const connectorOf = (id) => {
  if (!id) return null;
  return db.prepare('SELECT id,code,name FROM connectors WHERE id=?').get(id) || null;
};

// Remove every uploaded file belonging to a case from disk (before its DB rows go).
const unlinkCaseFiles = (caseId) => {
  for (const f of db.prepare('SELECT file_path FROM document_files WHERE case_id=?').all(caseId)) {
    try { unlinkSync(join(UPLOAD_DIR, f.file_path)); } catch {}
  }
  for (const f of db.prepare('SELECT file_path FROM pendency_files WHERE case_id=?').all(caseId)) {
    try { unlinkSync(join(UPLOAD_DIR, f.file_path)); } catch {}
  }
};

// Remove all partner/pendency rows for a case (call inside the delete transaction).
const deleteCasePartnerData = (caseId) => {
  db.prepare('DELETE FROM pendency_files WHERE case_id=?').run(caseId);
  db.prepare('DELETE FROM pendency_events WHERE case_id=?').run(caseId);
  db.prepare('DELETE FROM pendencies WHERE case_id=?').run(caseId);
  db.prepare('DELETE FROM case_partners WHERE case_id=?').run(caseId);
};

function fullCase(id) {
  const c = db.prepare('SELECT * FROM cases WHERE id=?').get(id);
  if (!c) return null;
  const client = db.prepare('SELECT * FROM clients WHERE id=?').get(c.client_id);
  const promoters = db.prepare('SELECT * FROM promoters WHERE client_id=?').all(c.client_id);
  const history = db.prepare('SELECT * FROM stage_history WHERE case_id=? ORDER BY id').all(id)
    .map((h) => ({ ...h, from_name: h.from_seq ? stageBySeq[h.from_seq]?.name : null, to_name: stageBySeq[h.to_seq]?.name, moved_by_name: userName(h.moved_by) }));
  const documents = db.prepare('SELECT * FROM documents WHERE case_id=? ORDER BY id').all(id)
    .map((d) => ({
      ...d,
      files: db.prepare('SELECT id,file_name,file_size,mime_type,uploaded_by,uploaded_at FROM document_files WHERE document_id=? ORDER BY id').all(d.id)
        .map((f) => ({ ...f, uploaded_by_name: userName(f.uploaded_by) })),
    }));
  const queries = db.prepare('SELECT * FROM queries WHERE case_id=? ORDER BY id').all(id)
    .map((q) => ({ ...q, responsible_name: userName(q.responsible_id) }));
  const tasks = db.prepare('SELECT * FROM tasks WHERE case_id=? ORDER BY id').all(id)
    .map((t) => ({ ...t, owner_name: userName(t.owner_id) }));
  const enriched = enrichCase(c);
  return {
    ...enriched,
    client,
    promoters,
    history,
    documents,
    queries,
    tasks,
    rm_name: userName(c.rm_id),
    ca_name: userName(c.ca_id),
    credit_mgr_name: userName(c.credit_mgr_id),
    next_stage: c.current_stage_seq < MAX_SEQ ? stageBySeq[c.current_stage_seq + 1] : null,
    doc_progress: documents.length ? Math.round((documents.filter((d) => d.status !== 'pending' || d.files.length > 0).length / documents.length) * 100) : 0,
    pendency_count: db.prepare('SELECT COUNT(*) n FROM pendencies WHERE case_id=?').get(id).n,
  };
}

// ---------- auth (public) ----------
app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  // guard the credential check itself — stop brute-force before it starts
  const limited = checkLogin(email, ip);
  if (limited) return res.status(429).json({ error: limited.message });
  const user = db.prepare('SELECT * FROM users WHERE lower(email)=lower(?) AND active=1').get(String(email).trim());
  if (!user || !verifyPassword(password, user.password_hash)) {
    recordFailure(email, ip);
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  recordSuccess(email);
  const token = issueToken(user);
  const roles = parseRoles(user.roles || user.role);
  res.json({
    token,
    user: {
      id: user.id, name: user.name, role: roles[0], roles, department: user.department, email: user.email,
      must_change_password: user.must_change_password ? 1 : 0,
    },
    permissions: globalPerms(roles),
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const u = db.prepare('SELECT id,name,role,roles,department,email,must_change_password FROM users WHERE id=? AND active=1').get(req.user.uid);
  if (!u) return res.status(401).json({ error: 'Unauthorized' });
  const roles = parseRoles(u.roles || u.role); 
  res.json({
    user: {
      id: u.id, name: u.name, role: roles[0], roles, department: u.department, email: u.email,
      must_change_password: u.must_change_password ? 1 : 0,
    },
    permissions: globalPerms(roles),
  });
});

// Self-service password change (any signed-in user, for their own account only).
app.post('/api/auth/change-password', requireAuth, (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (!current_password || !new_password) return res.status(400).json({ error: 'Current and new password are required' });
  if (String(new_password).length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
  const u = db.prepare('SELECT * FROM users WHERE id=? AND active=1').get(req.user.uid);
  if (!u) return res.status(401).json({ error: 'Unauthorized' });
  if (!verifyPassword(current_password, u.password_hash)) return res.status(401).json({ error: 'Your current password is incorrect' });
  if (verifyPassword(new_password, u.password_hash)) return res.status(400).json({ error: 'New password must be different from the current one' });
  // they've now chosen their own password — lift the forced-change flag
  db.prepare('UPDATE users SET password_hash=?, must_change_password=0 WHERE id=?').run(hashPassword(new_password), u.id);
  res.json({ ok: true });
});

// ======================================================================
//  PUBLIC client upload portal — NO LOGIN. A staff-generated link lets a
//  client upload documents into a case's checklist. Registered BEFORE the
//  auth gate below, so these routes skip requireAuth. Every route re-checks
//  the token against the DB (revoke/expiry bite immediately) and is scoped
//  strictly to the link's case + its requested checklist rows.
// ======================================================================
const FIRM_NAME = process.env.FIRM_NAME || 'FinAxis Wealth & Finance';
const CLIENT_UPLOAD_MAX_FILES = 30;

// in-memory throttle for the public endpoints (per token+IP, rolling minute)
const pubHits = new Map();
const pubThrottle = (req, res, next) => {
  const key = `${req.params.token || ''}|${req.ip || ''}`;
  const now = Date.now();
  const h = pubHits.get(key);
  if (!h || now - h.start > 60_000) pubHits.set(key, { start: now, n: 1 });
  else { h.n++; if (h.n > 120) return res.status(429).json({ error: 'Too many requests — please slow down.' }); }
  next();
};
setInterval(() => { const now = Date.now(); for (const [k, h] of pubHits) if (now - h.start > 120_000) pubHits.delete(k); }, 300_000).unref?.();

// resolve a link token → the row, or null if missing / revoked / expired
const resolveLink = (token) => {
  if (!token || token.length < 20) return null;
  const l = db.prepare('SELECT * FROM upload_links WHERE token=?').get(String(token));
  if (!l || l.revoked_at) return null;
  if (l.expires_at && new Date(l.expires_at).getTime() < Date.now()) return null;
  return l;
};
// the public shape of a link: firm + client + requested rows with the CLIENT'S OWN files only
const publicLinkView = (l) => {
  const c = db.prepare('SELECT id, code, client_id FROM cases WHERE id=?').get(l.case_id) || {};
  const client = db.prepare('SELECT name FROM clients WHERE id=?').get(c.client_id) || {};
  const rows = db.prepare(
    `SELECT d.id, d.doc_type, d.status FROM upload_link_docs ld JOIN documents d ON d.id = ld.document_id
       WHERE ld.link_id=? ORDER BY d.id`
  ).all(l.id);
  const items = rows.map((d) => ({
    document_id: d.id, doc_type: d.doc_type,
    files: db.prepare('SELECT id, file_name, file_size, uploaded_at FROM document_files WHERE document_id=? AND upload_link_id=? ORDER BY id').all(d.id, l.id),
  }));
  return { firm: FIRM_NAME, client_name: client.name || 'your case', note: l.note || null, expires_at: l.expires_at, items };
};

app.get('/api/public/upload/:token', pubThrottle, (req, res) => {
  const l = resolveLink(req.params.token);
  if (!l) return res.status(410).json({ error: 'This upload link is no longer active. Please contact FinAxis for a new one.' });
  res.json(publicLinkView(l));
});

app.post('/api/public/upload/:token/documents/:docId/files', pubThrottle, (req, res) => {
  const l = resolveLink(req.params.token);
  if (!l) return res.status(410).json({ error: 'This upload link is no longer active.' });
  const docId = Number(req.params.docId);
  const requested = db.prepare('SELECT 1 FROM upload_link_docs WHERE link_id=? AND document_id=?').get(l.id, docId);
  const d = db.prepare('SELECT * FROM documents WHERE id=? AND case_id=?').get(docId, l.case_id);
  if (!requested || !d) return res.status(404).json({ error: 'That document is not part of this request.' });
  upload.array('files', CLIENT_UPLOAD_MAX_FILES)(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.files || !req.files.length) return res.status(400).json({ error: 'No files uploaded' });
    const ins = db.prepare(`INSERT INTO document_files (document_id,case_id,file_name,file_path,file_size,mime_type,uploaded_by,upload_link_id,uploaded_at) VALUES (?,?,?,?,?,?,?,?,?)`);
    for (const f of req.files) ins.run(d.id, d.case_id, basename(f.originalname), f.filename, f.size, f.mimetype, null, l.id, nowISO());
    if (d.status === 'pending') db.prepare("UPDATE documents SET status='received', received_at=COALESCE(received_at, ?) WHERE id=?").run(nowISO(), d.id);
    db.prepare('UPDATE upload_links SET upload_count=upload_count+?, last_used_at=? WHERE id=?').run(req.files.length, nowISO(), l.id);
    const code = (db.prepare('SELECT code FROM cases WHERE id=?').get(l.case_id) || {}).code || '';
    notifyStaff(l.case_id, { type: 'client_upload', severity: 'warning', title: `📎 Client uploaded: ${d.doc_type}`, body: `The client uploaded ${req.files.length} file${req.files.length === 1 ? '' : 's'} for "${d.doc_type}" on ${code} via their upload link.` });
    res.status(201).json(publicLinkView(resolveLink(req.params.token)));
  });
});

// download / remove a file the CLIENT uploaded through THIS link (never a staff file)
const ownClientFile = (req) => {
  const l = resolveLink(req.params.token);
  if (!l) return { err: 410 };
  const f = db.prepare('SELECT * FROM document_files WHERE id=? AND upload_link_id=?').get(Number(req.params.fileId), l.id);
  if (!f) return { err: 404 };
  return { l, f };
};
app.get('/api/public/upload/:token/files/:fileId', pubThrottle, (req, res) => {
  const { f, err } = ownClientFile(req);
  if (err) return res.status(err).json({ error: err === 410 ? 'Link no longer active.' : 'File not found' });
  const abs = join(UPLOAD_DIR, f.file_path);
  if (!existsSync(abs)) return res.status(404).json({ error: 'File missing on disk' });
  res.download(abs, f.file_name || 'document');
});
app.delete('/api/public/upload/:token/files/:fileId', pubThrottle, (req, res) => {
  const { f, err } = ownClientFile(req);
  if (err) return res.status(err).json({ error: err === 410 ? 'Link no longer active.' : 'File not found' });
  const d = db.prepare('SELECT status FROM documents WHERE id=?').get(f.document_id) || {};
  if (d.status === 'verified') return res.status(400).json({ error: 'This document has been verified and can no longer be changed.' });
  try { unlinkSync(join(UPLOAD_DIR, f.file_path)); } catch {}
  db.prepare('DELETE FROM document_files WHERE id=?').run(f.id);
  res.json({ ok: true });
});

// ---------- everything below requires a valid token ----------
app.use('/api', requireAuth);

// Fail-closed isolation: external partner accounts may ONLY reach the partner
// portal API (/partner/*) and their own auth endpoints (/auth/*). Every internal
// data endpoint is refused, so a partner can never see cases, clients or MIS.
app.use('/api', (req, res, next) => {
  if (isPartner(req.user.roles) && !req.path.startsWith('/partner') && !req.path.startsWith('/auth')) {
    return res.status(403).json({ error: 'Not available for partner accounts.' });
  }
  next();
});

// ---------- reference ----------
app.get('/api/stages', (_req, res) => res.json(STAGES.map((s) => ({ ...s, subtasks: STAGE_SUBTASKS[s.seq] || [] }))));
app.get('/api/phases', (_req, res) => res.json(PHASES));
app.get('/api/lights', (_req, res) => res.json(LIGHTS));
app.get('/api/users', (req, res) => {
  // ?all=1 (admin only) returns inactive users too; default returns active for dropdowns.
  const all = req.query.all === '1' && can.manageUsers(req.user.roles);
  const rows = all
    ? db.prepare('SELECT id,name,role,roles,department,email,active FROM users ORDER BY active DESC, id').all()
    : db.prepare('SELECT id,name,role,roles,department,email,active FROM users WHERE active=1 ORDER BY id').all();
  res.json(rows.map((u) => ({ ...u, roles: parseRoles(u.roles || u.role) })));
});

app.get('/api/roles', (_req, res) => res.json(ROLES));

app.post('/api/users', requirePerm(can.manageUsers), (req, res) => {
  const b = req.body || {};
  const roles = parseRoles(b.roles ?? b.role); // accept either an array or a single role
  if (!b.name || !b.email || !roles.length || !b.password) {
    return res.status(400).json({ error: 'name, email, at least one role, and password are required' });
  }
  if (!validRoles(roles)) return res.status(400).json({ error: 'Invalid role in list' });
  const exists = db.prepare('SELECT id FROM users WHERE lower(email)=lower(?)').get(b.email.trim());
  if (exists) return res.status(409).json({ error: 'A user with this email already exists' });
  // admin-issued password → they must pick their own on first sign-in
  const info = db.prepare('INSERT INTO users (name,role,roles,department,email,password_hash,active,must_change_password) VALUES (?,?,?,?,?,?,1,1)')
    .run(b.name, roles[0], serializeRoles(roles), b.department || roles[0], b.email.trim(), hashPassword(b.password));
  const u = db.prepare('SELECT id,name,role,roles,department,email,active FROM users WHERE id=?').get(Number(info.lastInsertRowid));
  res.status(201).json({ ...u, roles: parseRoles(u.roles) });
});

app.patch('/api/users/:id', requirePerm(can.manageUsers), (req, res) => {
  const id = Number(req.params.id);
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(id);
  if (!u) return res.status(404).json({ error: 'User not found' });
  const { name, department, active, email } = req.body || {};
  const nextRoles = req.body?.roles !== undefined || req.body?.role !== undefined
    ? parseRoles(req.body.roles ?? req.body.role)
    : parseRoles(u.roles || u.role);
  if (!nextRoles.length) return res.status(400).json({ error: 'A user must have at least one role' });
  if (!validRoles(nextRoles)) return res.status(400).json({ error: 'Invalid role in list' });
  // guard: an admin cannot deactivate or drop their own Admin role (avoids lockout)
  if (id === req.user.uid && (active === 0 || active === false || !nextRoles.includes('Admin'))) {
    return res.status(400).json({ error: 'You cannot deactivate your own account or remove your own Admin role.' });
  }
  // email must stay unique — it's the login identifier
  let nextEmail = u.email;
  if (email !== undefined && email !== null && String(email).trim() !== '') {
    nextEmail = String(email).trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(nextEmail)) return res.status(400).json({ error: 'That does not look like a valid email address' });
    const clash = db.prepare('SELECT id,name FROM users WHERE lower(email)=lower(?) AND id<>?').get(nextEmail, id);
    if (clash) return res.status(409).json({ error: `"${clash.name}" already uses ${nextEmail}. Emails must be unique — they are the login.` });
  }
  db.prepare('UPDATE users SET name=?, role=?, roles=?, department=?, active=?, email=? WHERE id=?')
    .run(name ?? u.name, nextRoles[0], serializeRoles(nextRoles), department ?? u.department,
         active === undefined ? u.active : (active ? 1 : 0), nextEmail, id);
  const out = db.prepare('SELECT id,name,role,roles,department,email,active FROM users WHERE id=?').get(id);
  res.json({ ...out, roles: parseRoles(out.roles) });
});

app.post('/api/users/:id/password', requirePerm(can.manageUsers), (req, res) => {
  const id = Number(req.params.id);
  const { password } = req.body || {};
  if (!password || password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  const u = db.prepare('SELECT id FROM users WHERE id=?').get(id);
  if (!u) return res.status(404).json({ error: 'User not found' });
  // admin reset → force the user to choose their own on next sign-in
  db.prepare('UPDATE users SET password_hash=?, must_change_password=1 WHERE id=?').run(hashPassword(password), id);
  res.json({ ok: true });
});

// ---------- cases ----------
app.get('/api/cases', (req, res) => {
  const { rm, ca, bank, light, phase, stage, urgency, q, active } = req.query;
  let rows = db.prepare('SELECT * FROM cases ORDER BY id DESC').all().map(enrichCase);
  // attach names + client
  rows = rows.map((c) => {
    const client = db.prepare('SELECT name, constitution, industry FROM clients WHERE id=?').get(c.client_id);
    return { ...c, client_name: client?.name, constitution: client?.constitution, industry: client?.industry, rm_name: userName(c.rm_id), ca_name: userName(c.ca_id) };
  });
  if (active === 'true') rows = rows.filter((c) => !c.outcome);
  if (rm) rows = rows.filter((c) => c.rm_name === rm);
  if (ca) rows = rows.filter((c) => c.ca_name === ca);
  if (bank) rows = rows.filter((c) => c.bank === bank);
  if (light) rows = rows.filter((c) => c.light === light);
  if (phase) rows = rows.filter((c) => c.phase === phase);
  if (stage) rows = rows.filter((c) => String(c.current_stage_seq) === String(stage));
  if (urgency) rows = rows.filter((c) => c.urgency === urgency);
  if (q) {
    const term = String(q).toLowerCase();
    rows = rows.filter((c) => c.client_name?.toLowerCase().includes(term) || c.code.toLowerCase().includes(term));
  }
  res.json(rows);
});

app.get('/api/cases/:id', (req, res) => {
  const c = fullCase(Number(req.params.id));
  if (!c) return res.status(404).json({ error: 'Case not found' });
  const stage = stageBySeq[c.current_stage_seq] || {};
  c.caps = caseCaps(req.user.roles, stage.ownerRole, c);
  res.json(c);
});

// advance / move stage
app.post('/api/cases/:id/move', (req, res) => {
  const id = Number(req.params.id);
  const { to_seq, note, moved_by, outcome } = req.body || {};
  const c = db.prepare('SELECT * FROM cases WHERE id=?').get(id);
  if (!c) return res.status(404).json({ error: 'Case not found' });

  // permission check: rejecting vs advancing
  const currentOwner = stageBySeq[c.current_stage_seq]?.ownerRole;
  if (outcome === 'rejected') {
    if (!can.reject(req.user.roles)) return res.status(403).json({ error: 'Only Credit Manager / Credit Head and above can reject a case.' });
  } else if (!can.advance(req.user.roles, currentOwner)) {
    return res.status(403).json({ error: `This stage is owned by ${currentOwner}. Only that role (or a manager) can advance it.` });
  }

  const target = to_seq ? Number(to_seq) : Math.min(c.current_stage_seq + 1, MAX_SEQ);
  const stage = stageBySeq[target];
  if (!stage) return res.status(400).json({ error: 'Invalid stage' });

  const enteredAt = new Date();
  const slaDue = stage.wait === 'none' ? new Date(enteredAt.getTime() + stage.slaHours * 3600 * 1000).toISOString() : null;
  const approvalPending = stage.approval ? 1 : 0;

  let closedAt = c.closed_at, finalOutcome = c.outcome;
  if (outcome === 'rejected') { finalOutcome = 'rejected'; closedAt = nowISO(); }
  // Disbursement Released (36) marks the disbursed milestone; the case fully closes
  // only when it reaches the final stage (39, Post-Disbursement Follow-up), so it can
  // still walk through Case Closed → Handover → Follow-up first.
  if (stage.name === 'Case Closed' || stage.name === 'Disbursement Released') { finalOutcome = 'disbursed'; }
  if (target === MAX_SEQ) closedAt = nowISO();

  db.prepare('INSERT INTO stage_history (case_id,from_seq,to_seq,moved_by,note,sla_met,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(id, c.current_stage_seq, target, moved_by || null, note || `Moved to ${stage.name}`, c.sla_due && new Date() <= new Date(c.sla_due) ? 1 : 0, nowISO());

  // moving the case resets the escalation ladder — the new stage starts fresh
  db.prepare('UPDATE cases SET current_stage_seq=?, stage_entered_at=?, sla_due=?, approval_pending=?, outcome=?, closed_at=?, next_action=?, escalation_level=0 WHERE id=?')
    .run(target, enteredAt.toISOString(), slaDue, approvalPending, finalOutcome, closedAt, `Complete: ${stage.name}`, id);

  // seed subtasks for the new stage
  const subs = STAGE_SUBTASKS[target];
  if (subs) {
    const existing = db.prepare('SELECT COUNT(*) c FROM tasks WHERE case_id=? AND stage_seq=?').get(id, target).c;
    if (!existing) {
      const insTask = db.prepare('INSERT INTO tasks (case_id,stage_seq,title,owner_id,done,created_at) VALUES (?,?,?,?,0,?)');
      const ownerId = stage.ownerRole === 'CA' ? c.ca_id : c.rm_id;
      for (const t of subs) insTask.run(id, target, t, ownerId, nowISO());
    }
  }
  res.json(fullCase(id));
});

// approve (clears approval_pending)
app.post('/api/cases/:id/approve', (req, res) => {
  if (!can.approve(req.user.roles)) return res.status(403).json({ error: 'Only Credit Manager / Credit Head and above can grant approval.' });
  const id = Number(req.params.id);
  db.prepare('UPDATE cases SET approval_pending=0 WHERE id=?').run(id);
  const c = fullCase(id);
  if (!c) return res.status(404).json({ error: 'Case not found' });
  res.json(c);
});

app.patch('/api/cases/:id', (req, res) => {
  if (!can.edit(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to edit cases.' });
  const id = Number(req.params.id);
  const allowed = [
    'bank', 'rm_id', 'ca_id', 'credit_mgr_id', 'urgency', 'next_action', 'remarks', 'fee_status',
    'risk_grade', 'sanctioned_amount', 'sanction_date', 'disbursed_amount', 'disbursed_date',
    'product', 'amount_sought', 'fund_based', 'non_fund_based', 'purpose', 'source',
    'fee_amount', 'fee_received', 'connector_id',
  ];
  const fields = Object.keys(req.body || {}).filter((k) => allowed.includes(k));
  if (fields.length) {
    const setClause = fields.map((f) => `${f}=?`).join(', ');
    db.prepare(`UPDATE cases SET ${setClause} WHERE id=?`).run(...fields.map((f) => req.body[f]), id);
  }
  const c = fullCase(id);
  if (!c) return res.status(404).json({ error: 'Case not found' });
  res.json(c);
});

// create case (+ client)
app.post('/api/cases', (req, res) => {
  if (!can.create(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to create cases.' });
  const b = req.body || {};
  if (!b.client_name || !b.amount_sought) return res.status(400).json({ error: 'client_name and amount_sought are required' });
  const clientInfo = db.prepare(`INSERT INTO clients (name,constitution,industry,vintage_years,contact_person,mobile,email,gst_status,itr_status,promoter_cibil,commercial_cibil,turnover,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    b.client_name, b.constitution || 'Pvt Ltd', b.industry || 'General', b.vintage_years || null,
    b.contact_person || null, b.mobile || null, b.email || null, b.gst_status || 'Regular', b.itr_status || 'Filed',
    b.promoter_cibil || null, b.commercial_cibil || null, b.turnover || null, nowISO());
  const clientId = Number(clientInfo.lastInsertRowid);

  // next number = highest existing suffix + 1 (COUNT would collide after deletions — code is UNIQUE)
  const maxN = db.prepare('SELECT COALESCE(MAX(CAST(substr(code, -4) AS INTEGER)), 0) n FROM cases').get().n;
  const code = `WC-2026-${String(maxN + 1).padStart(4, '0')}`;
  const stage = stageBySeq[1];
  const enteredAt = new Date();
  const info = db.prepare(`INSERT INTO cases (code,client_id,product,amount_sought,purpose,urgency,source,connector_id,rm_id,ca_id,credit_mgr_id,bank,current_stage_seq,stage_entered_at,sla_due,next_action,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    code, clientId, b.product || 'CC', b.amount_sought, b.purpose || 'Working capital', b.urgency || 'Standard',
    b.source || 'Referral', b.connector_id || null, b.rm_id || null, b.ca_id || null, b.credit_mgr_id || null, b.bank || null,
    1, enteredAt.toISOString(), new Date(enteredAt.getTime() + stage.slaHours * 3600 * 1000).toISOString(),
    'Assign RM', nowISO());
  const id = Number(info.lastInsertRowid);
  db.prepare('INSERT INTO stage_history (case_id,from_seq,to_seq,moved_by,note,created_at) VALUES (?,?,?,?,?,?)')
    .run(id, null, 1, b.rm_id || null, 'Lead received', nowISO());
  res.status(201).json(fullCase(id));
});

// delete a case (and its child records)
app.delete('/api/cases/:id', (req, res) => {
  if (!can.delete(req.user.roles)) return res.status(403).json({ error: 'Only an Admin can delete cases.' });
  const id = Number(req.params.id);
  const c = db.prepare('SELECT id FROM cases WHERE id=?').get(id);
  if (!c) return res.status(404).json({ error: 'Case not found' });
  try {
    db.exec('BEGIN');
    unlinkCaseFiles(id);
    for (const r of db.prepare('SELECT file_path FROM document_staging WHERE case_id=?').all(id)) { try { unlinkSync(join(UPLOAD_DIR, r.file_path)); } catch {} }
    db.prepare('DELETE FROM document_staging WHERE case_id=?').run(id);
    db.prepare('DELETE FROM document_files WHERE case_id=?').run(id);
    db.prepare('DELETE FROM tasks WHERE case_id=?').run(id);
    db.prepare('DELETE FROM queries WHERE case_id=?').run(id);
    // client upload links reference documents — clear them before the checklist rows
    db.prepare('DELETE FROM upload_link_docs WHERE link_id IN (SELECT id FROM upload_links WHERE case_id=?)').run(id);
    db.prepare('DELETE FROM upload_links WHERE case_id=?').run(id);
    db.prepare('DELETE FROM documents WHERE case_id=?').run(id);
    db.prepare('DELETE FROM stage_history WHERE case_id=?').run(id);
    // notifications.case_id is an enforced FK — must clear these or the case
    // delete fails (the automation engine keeps generating alerts for live cases).
    db.prepare('DELETE FROM notifications WHERE case_id=?').run(id);
    deleteCasePartnerData(id);
    db.prepare('DELETE FROM cases WHERE id=?').run(id);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: 'Delete failed' });
  }
  res.json({ ok: true, deleted: id });
});

// ---------- documents ----------
app.patch('/api/documents/:id', (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body || {};
  db.prepare('UPDATE documents SET status=?, received_at=? WHERE id=?').run(status || 'received', status === 'pending' ? null : nowISO(), id);
  const d = db.prepare('SELECT * FROM documents WHERE id=?').get(id);
  res.json(d);
});
app.post('/api/cases/:id/documents', (req, res) => {
  const caseId = Number(req.params.id);
  const { doc_type, mandatory } = req.body || {};
  if (!doc_type) return res.status(400).json({ error: 'doc_type is required' });
  const info = db.prepare('INSERT INTO documents (case_id,doc_type,mandatory,status) VALUES (?,?,?,?)').run(caseId, doc_type, mandatory ? 1 : 0, 'pending');
  res.status(201).json(db.prepare('SELECT * FROM documents WHERE id=?').get(Number(info.lastInsertRowid)));
});

// remove a checklist row entirely (and every file attached to it)
app.delete('/api/documents/:id', (req, res) => {
  const id = Number(req.params.id);
  const d = db.prepare('SELECT id FROM documents WHERE id=?').get(id);
  if (!d) return res.status(404).json({ error: 'Document not found' });
  for (const f of db.prepare('SELECT file_path FROM document_files WHERE document_id=?').all(id)) {
    try { unlinkSync(join(UPLOAD_DIR, f.file_path)); } catch {}
  }
  db.prepare('DELETE FROM document_files WHERE document_id=?').run(id);
  db.prepare('DELETE FROM documents WHERE id=?').run(id);
  res.json({ ok: true, deleted: id });
});

// ---------- client upload links (staff generate a no-login link for a client) ----------
const uploadLinkDTO = (l) => {
  const docs = db.prepare(
    `SELECT d.id, d.doc_type, d.status FROM upload_link_docs ld JOIN documents d ON d.id = ld.document_id WHERE ld.link_id=? ORDER BY d.id`
  ).all(l.id);
  const expired = l.expires_at && new Date(l.expires_at).getTime() < Date.now();
  return {
    id: l.id, token: l.token, note: l.note, created_at: l.created_at, created_by_name: userName(l.created_by),
    expires_at: l.expires_at, revoked_at: l.revoked_at, last_used_at: l.last_used_at, upload_count: l.upload_count,
    active: !l.revoked_at && !expired, expired: !!expired, docs,
    url: (process.env.APP_URL || '') ? `${process.env.APP_URL}/upload/${l.token}` : null,
  };
};

app.post('/api/cases/:id/upload-links', (req, res) => {
  const caseId = Number(req.params.id);
  if (!db.prepare('SELECT id FROM cases WHERE id=?').get(caseId)) return res.status(404).json({ error: 'Case not found' });
  const { document_ids, new_doc_types, note, expires_in_days } = req.body || {};
  const docIds = new Set();
  for (const id of Array.isArray(document_ids) ? document_ids : []) {
    if (db.prepare('SELECT id FROM documents WHERE id=? AND case_id=?').get(Number(id), caseId)) docIds.add(Number(id));
  }
  // auto-create any requested-but-new checklist rows
  for (const raw of Array.isArray(new_doc_types) ? new_doc_types : []) {
    const label = String(raw || '').trim();
    if (!label) continue;
    const info = db.prepare("INSERT INTO documents (case_id,doc_type,mandatory,status) VALUES (?,?,0,'pending')").run(caseId, label);
    docIds.add(Number(info.lastInsertRowid));
  }
  if (!docIds.size) return res.status(400).json({ error: 'Pick at least one document to request from the client.' });

  const days = Math.min(90, Math.max(1, Number(expires_in_days) || 14));
  const expires = new Date(Date.now() + days * 86400000).toISOString();
  const token = randomBytes(24).toString('base64url');
  const info = db.prepare('INSERT INTO upload_links (token,case_id,note,created_by,created_at,expires_at) VALUES (?,?,?,?,?,?)')
    .run(token, caseId, (note || '').trim() || null, req.user.uid, nowISO(), expires);
  const linkId = Number(info.lastInsertRowid);
  const insDoc = db.prepare('INSERT INTO upload_link_docs (link_id,document_id) VALUES (?,?)');
  for (const did of docIds) insDoc.run(linkId, did);
  res.status(201).json(uploadLinkDTO(db.prepare('SELECT * FROM upload_links WHERE id=?').get(linkId)));
});

app.get('/api/cases/:id/upload-links', (req, res) => {
  const caseId = Number(req.params.id);
  const rows = db.prepare('SELECT * FROM upload_links WHERE case_id=? ORDER BY id DESC').all(caseId);
  res.json(rows.map(uploadLinkDTO));
});

app.post('/api/upload-links/:id/revoke', (req, res) => {
  const l = db.prepare('SELECT * FROM upload_links WHERE id=?').get(Number(req.params.id));
  if (!l) return res.status(404).json({ error: 'Link not found' });
  if (!l.revoked_at) db.prepare('UPDATE upload_links SET revoked_at=? WHERE id=?').run(nowISO(), l.id);
  res.json({ ok: true });
});

// ---------- KYC autofill (read a document, suggest field values) ----------
// The uploaded file is held in memory and NOT stored — this is a read-only assist.
const extractUpload = multer({
  storage: multer.memoryStorage(),
});
app.post('/api/extract', (req, res) => {
  extractUpload.single('file')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    try {
      const result = await extractFromFile(req.file.buffer, req.file.mimetype, req.file.originalname);
      res.json(result);
    } catch (e) {
      console.error('extract error', e.message);
      res.status(500).json({ ok: false, error: 'Could not process the document' });
    }
  });
});

// ---------- document files (one checklist row may hold many) ----------
const MAX_FILES_PER_DOC = 30;

// attach ONE OR MORE files to a checklist row
app.post('/api/documents/:id/files', (req, res) => {
  upload.array('files', MAX_FILES_PER_DOC)(req, res, (err) => {
    const cleanup = () => { for (const f of req.files || []) { try { unlinkSync(f.path); } catch {} } };
    if (err) {
      cleanup();
      const msg = err.code === 'LIMIT_UNEXPECTED_FILE' ? `You can attach at most ${MAX_FILES_PER_DOC} files at once.`
        : err.message;   // no per-file size limit on this uploader, so no size message
      return res.status(400).json({ error: msg });
    }
    if (!req.files || !req.files.length) return res.status(400).json({ error: 'No files uploaded' });
    const id = Number(req.params.id);
    const d = db.prepare('SELECT * FROM documents WHERE id=?').get(id);
    if (!d) { cleanup(); return res.status(404).json({ error: 'Document not found' }); }
    const already = db.prepare('SELECT COUNT(*) n FROM document_files WHERE document_id=?').get(id).n;
    if (already + req.files.length > MAX_FILES_PER_DOC) {
      cleanup();
      return res.status(400).json({ error: `A document can hold at most ${MAX_FILES_PER_DOC} files (this row already has ${already}).` });
    }
    const ins = db.prepare(`INSERT INTO document_files (document_id,case_id,file_name,file_path,file_size,mime_type,uploaded_by,uploaded_at)
                            VALUES (?,?,?,?,?,?,?,?)`);
    for (const f of req.files) ins.run(id, d.case_id, basename(f.originalname), f.filename, f.size, f.mimetype, req.user.uid, nowISO());
    // first file flips a pending row to "received"
    if (d.status === 'pending') db.prepare("UPDATE documents SET status='received', received_at=COALESCE(received_at, ?) WHERE id=?").run(nowISO(), id);
    res.status(201).json({ ok: true, added: req.files.length });
  });
});

// download one file (authenticated — never served statically)
app.get('/api/document-files/:fileId', (req, res) => {
  const f = db.prepare('SELECT * FROM document_files WHERE id=?').get(Number(req.params.fileId));
  if (!f) return res.status(404).json({ error: 'File not found' });
  const abs = join(UPLOAD_DIR, f.file_path);
  if (!existsSync(abs)) return res.status(404).json({ error: 'File missing on disk' });
  res.download(abs, f.file_name || 'document');
});

// remove one file from a checklist row
app.delete('/api/document-files/:fileId', (req, res) => {
  const f = db.prepare('SELECT * FROM document_files WHERE id=?').get(Number(req.params.fileId));
  if (!f) return res.status(404).json({ error: 'File not found' });
  try { unlinkSync(join(UPLOAD_DIR, f.file_path)); } catch {}
  db.prepare('DELETE FROM document_files WHERE id=?').run(f.id);
  res.json({ ok: true, deleted: f.id });
});

// ---------- bulk document intake (upload → review → file) ----------
// Upload any files (or a ZIP) and they are staged, unassigned, for review. The user assigns
// each one to a checklist row in a modal, then files them. Nothing is read, guessed or OCR'd
// (auto-classification was removed on request) and nothing is filed without confirmation.
const MAX_CLASSIFY_FILES = 150;   // a whole loan folder can hold many documents
const CLASSIFY_EXT = /\.(pdf|jpe?g|png|webp|tiff?|bmp|gif|docx?|xlsx?|txt|csv|zip)$/i;
const classifyUpload = multer({
  // Stream to disk, never to memory. Buffering a 150-file batch of large scans (plus the
  // inflated ZIP entries) held several GB in one request, and one OOM takes down the single
  // process that serves both the API and the UI. Same UUID naming as the manual uploader.
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => cb(null, `${randomUUID()}${extname(file.originalname || '').slice(0, 10)}`),
  }),
  limits: { files: MAX_CLASSIFY_FILES },   // count cap only; no per-file size limit
  fileFilter: (_req, file, cb) => {
    const ok = ALLOWED_MIME.has(file.mimetype) || /zip|text\/plain|octet-stream/i.test(file.mimetype) || CLASSIFY_EXT.test(file.originalname);
    cb(ok ? null : new Error('Unsupported file type.'), ok);
  },
});
// a single uploaded "document list" (Excel/CSV/PDF/Word/scan) parsed into suggested pendency rows
const PARSELIST_EXT = /\.(xlsx|csv|txt|pdf|docx|jpe?g|png|webp|tiff?|bmp|gif)$/i;
const parseListUpload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1 },
  fileFilter: (_req, file, cb) => {
    const ok = ALLOWED_MIME.has(file.mimetype) || /sheet|excel|csv|text\/plain|officedocument|msword|octet-stream/i.test(file.mimetype) || PARSELIST_EXT.test(file.originalname);
    cb(ok ? null : new Error('Unsupported file type.'), ok);
  },
});
const safeParse = (s) => { try { return JSON.parse(s || '[]'); } catch { return []; } };
const confBand = (c) => (c >= 0.62 ? 'high' : c >= 0.34 ? 'medium' : 'low');
const stagingDTO = (r) => ({
  staging_id: r.id, file_name: r.file_name, source: r.source,
  suggested_canonical: r.suggested_canonical, suggested_doc_type: r.suggested_doc_type,
  confidence: r.confidence, band: confBand(r.confidence || 0),
  signals: safeParse(r.signals), readable: r.readable, reason: r.reason,
});
const stageToDisk = (buffer, originalname) => {
  const name = `${randomUUID()}${extname(originalname || '').slice(0, 10)}`;
  writeFileSync(join(UPLOAD_DIR, name), buffer);
  return name;
};
const caseDocTypesOf = (caseId) => db.prepare('SELECT doc_type FROM documents WHERE case_id=?').all(caseId).map((r) => r.doc_type);

// bulk upload: any files / a ZIP → stage for review (nothing filed yet).
// Auto-classification was removed on request — the user assigns every file to a
// checklist folder in the review modal; the staging/commit pipeline is unchanged.
app.post('/api/cases/:id/documents/classify', (req, res) => {
  classifyUpload.array('files', MAX_CLASSIFY_FILES)(req, res, async (err) => {
    // Files now land on disk as they arrive, so every early exit has to remove what multer
    // (and the ZIP reader) already wrote — otherwise a failed batch leaves orphans behind.
    const staged = [];                       // extra paths written for this batch (ZIP entries)
    const rmAll = () => {
      for (const p of [...(req.files || []).map((f) => f.path), ...staged]) { try { unlinkSync(p); } catch {} }
    };
    if (err) { rmAll(); return res.status(400).json({ error: err.message }); }
    if (!req.files || !req.files.length) return res.status(400).json({ error: 'No files uploaded' });
    const caseId = Number(req.params.id);
    if (!db.prepare('SELECT id FROM cases WHERE id=?').get(caseId)) { rmAll(); return res.status(404).json({ error: 'Case not found' }); }
    const batchId = randomUUID();

    const entries = [];
    for (const f of req.files) {
      if (entries.length >= MAX_CLASSIFY_FILES) break;
      const isZip = /zip/i.test(f.mimetype) || /\.zip$/i.test(f.originalname);
      if (!isZip) {
        // already written by multer — nothing to copy, just record where it landed
        entries.push({ stored: f.filename, size: f.size, name: f.originalname, mime: f.mimetype, source: 'upload' });
        continue;
      }
      // A ZIP still has to be inflated, but only one archive is read at a time and each
      // entry's buffer is written out and released before the next (readZip's own caps bound it).
      try {
        for (const z of readZip(readFileSync(f.path)).files) {
          if (entries.length >= MAX_CLASSIFY_FILES) break;
          const stored = stageToDisk(z.data, z.name);
          staged.push(join(UPLOAD_DIR, stored));
          entries.push({ stored, size: z.data.length, name: z.name, mime: '', source: `zip:${basename(f.originalname)}` });
        }
      } catch { /* unreadable zip — skip; loose files still process */ }
    }
    // The archives themselves are not documents, and neither is anything past the cap: both
    // are on disk by now, so drop whatever no staging row will point at.
    const keep = new Set(entries.map((e) => e.stored));
    for (const f of req.files) if (!keep.has(f.filename)) { try { unlinkSync(f.path); } catch {} }
    if (!entries.length) return res.status(400).json({ error: 'Nothing to upload (an empty or unreadable ZIP?).' });

    const ins = db.prepare(`INSERT INTO document_staging
      (batch_id,case_id,file_name,file_path,file_size,mime_type,source,suggested_canonical,suggested_doc_type,confidence,signals,readable,reason,uploaded_by,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    try {
      for (const e of entries) {
        const displayName = (e.name || 'file').split(/[\\/]/).pop() || 'file';   // strip any folder prefix
        ins.run(batchId, caseId, displayName, e.stored, e.size, e.mime || null, e.source,
                UNCLASSIFIED, null, 0, '[]', 1, null, req.user.uid, nowISO());
      }
    } catch (e) {
      db.prepare('DELETE FROM document_staging WHERE batch_id=?').run(batchId);
      for (const e of entries) { try { unlinkSync(join(UPLOAD_DIR, e.stored)); } catch {} }
      console.error('staging insert failed', e.message);
      return res.status(500).json({ error: 'Could not stage the upload.' });
    }

    const items = db.prepare('SELECT * FROM document_staging WHERE batch_id=? ORDER BY id').all(batchId).map(stagingDTO);
    res.json({ batch_id: batchId, items, ocr: false });
  });
});

// poll a batch while background OCR fills in suggestions
app.get('/api/cases/:id/documents/staging/:batchId', (req, res) => {
  const items = db.prepare('SELECT * FROM document_staging WHERE batch_id=? AND case_id=? ORDER BY id')
    .all(req.params.batchId, Number(req.params.id)).map(stagingDTO);
  res.json({ batch_id: req.params.batchId, items });
});

// cancel a batch — unlink the staged files + drop the rows
app.delete('/api/cases/:id/documents/staging/:batchId', (req, res) => {
  const rows = db.prepare('SELECT id,file_path FROM document_staging WHERE batch_id=? AND case_id=?').all(req.params.batchId, Number(req.params.id));
  for (const r of rows) { try { unlinkSync(join(UPLOAD_DIR, r.file_path)); } catch {} }
  db.prepare('DELETE FROM document_staging WHERE batch_id=? AND case_id=?').run(req.params.batchId, Number(req.params.id));
  res.json({ ok: true, removed: rows.length });
});

// commit the user's confirmed classification: file each staged doc into its checklist row
app.post('/api/cases/:id/documents/file-batch', (req, res) => {
  const caseId = Number(req.params.id);
  const { batch_id, decisions } = req.body || {};
  if (!batch_id || !Array.isArray(decisions)) return res.status(400).json({ error: 'batch_id and decisions are required' });
  const validLabels = new Set([...caseDocTypesOf(caseId), ...Object.values(TYPES).map((t) => t.label), UNCLASSIFIED_LABEL]);
  const findRow = db.prepare('SELECT id FROM documents WHERE case_id=? AND doc_type=? COLLATE NOCASE');
  const addRow = db.prepare("INSERT INTO documents (case_id,doc_type,mandatory,status) VALUES (?,?,0,'pending')");
  const insFile = db.prepare('INSERT INTO document_files (document_id,case_id,file_name,file_path,file_size,mime_type,uploaded_by,uploaded_at) VALUES (?,?,?,?,?,?,?,?)');

  let filed = 0, skipped = 0, created = 0;
  try {
    db.exec('BEGIN');
    for (const d of decisions) {
      const st = db.prepare('SELECT * FROM document_staging WHERE id=? AND batch_id=? AND case_id=?').get(Number(d.staging_id), batch_id, caseId);
      if (!st) continue;
      if (d.doc_type === '__SKIP__') {
        try { unlinkSync(join(UPLOAD_DIR, st.file_path)); } catch {}
        db.prepare('DELETE FROM document_staging WHERE id=?').run(st.id); skipped++; continue;
      }
      const label = (d.doc_type === '__UNCLASSIFIED__' || !d.doc_type) ? UNCLASSIFIED_LABEL : d.doc_type;
      if (!validLabels.has(label)) { skipped++; continue; }           // reject arbitrary labels
      const row = findRow.get(caseId, label);
      const docId = row ? row.id : (created++, Number(addRow.run(caseId, label).lastInsertRowid));
      insFile.run(docId, caseId, st.file_name, st.file_path, st.file_size, st.mime_type, req.user.uid, nowISO());
      db.prepare("UPDATE documents SET status='received', received_at=COALESCE(received_at,?) WHERE id=? AND status='pending'").run(nowISO(), docId);
      db.prepare('DELETE FROM document_staging WHERE id=?').run(st.id); filed++;
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    console.error('file-batch error', e.message);
    return res.status(500).json({ error: 'Could not file the documents.' });
  }
  res.json({ ok: true, filed, skipped, rows_created: created });
});

// GC: clear staged files from batches abandoned (never confirmed/cancelled) for >6h.
setInterval(() => {
  try {
    const cutoff = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
    const old = db.prepare('SELECT id,file_path FROM document_staging WHERE created_at < ?').all(cutoff);
    for (const r of old) { try { unlinkSync(join(UPLOAD_DIR, r.file_path)); } catch {} }
    if (old.length) { db.prepare('DELETE FROM document_staging WHERE created_at < ?').run(cutoff); console.log(`[gc] cleared ${old.length} stale staged file(s)`); }
  } catch (e) { console.error('staging GC error', e.message); }
}, 60 * 60 * 1000).unref?.();

// ============================================================================
//  Partner portal & document pendencies
//  Internal endpoints: share a case, view/upload pendencies.
//  Partner endpoints (/partner/*): raise, review, accept/reject — hard-scoped by partner_id.
// ============================================================================
const MAX_PENDENCY_FILES = 30;
// Resolve the caller's partner_id from the DB — but ONLY if the user is still active
// AND their partner is still active. So deactivating a user or off-boarding a partner
// cuts access on the very next request, not when the 12h token finally expires.
const partnerIdOf = (req) => {
  const u = db.prepare('SELECT partner_id, active FROM users WHERE id=?').get(req.user.uid);
  if (!u || !u.active || !u.partner_id) return null;
  const p = db.prepare('SELECT active FROM partners WHERE id=?').get(u.partner_id);
  return p && p.active ? u.partner_id : null;
};

// The firm's acceptance of the CURRENT Data Sharing Agreement version (null if not yet accepted).
const dsaAcceptance = (partnerId) =>
  db.prepare('SELECT * FROM partner_agreements WHERE partner_id=? AND version=? ORDER BY id DESC LIMIT 1')
    .get(partnerId, DSA_VERSION) || null;

// Gate for partner DATA endpoints: the firm must have accepted the current DSA first.
// Applied AFTER requirePartner. The agreement + acceptance endpoints deliberately skip
// this so a partner can always read and accept the agreement.
const requireAgreement = (req, res, next) => {
  const pid = partnerIdOf(req);
  if (!pid) return res.status(403).json({ error: 'Not available for this account.' });
  if (!dsaAcceptance(pid)) {
    return res.status(451).json({ error: 'dsa_required', message: 'Your firm must accept the Data Sharing Agreement first.' });
  }
  next();
};

// serialize a pendency: current files, superseded (rejected) files, and its event timeline
function fullPendency(p) {
  const all = db.prepare('SELECT id,file_name,file_size,mime_type,superseded,uploaded_by,uploaded_at FROM pendency_files WHERE pendency_id=? ORDER BY id').all(p.id)
    .map((f) => ({ ...f, uploaded_by_name: userName(f.uploaded_by) }));
  const events = db.prepare('SELECT id,type,note,actor,actor_side,created_at FROM pendency_events WHERE pendency_id=? ORDER BY id').all(p.id);
  const light = pendencyLight(p);
  return {
    ...p,
    files: all.filter((f) => !f.superseded),
    old_files: all.filter((f) => f.superseded),
    events,
    sla_light: light,
    sla_meta: PENDENCY_LIGHTS[light],
    raised_by_name: userName(p.raised_by),
  };
}

// append one entry to a pendency's timeline (the reject reason survives here even after a re-upload)
const logPendencyEvent = (pendencyId, caseId, type, note, actor, actorSide) =>
  db.prepare('INSERT INTO pendency_events (pendency_id,case_id,type,note,actor,actor_side,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(pendencyId, caseId, type, note || null, actor || null, actorSide || null, nowISO());

// Bell notification to the FinAxis team handling a case (RM/CA/Credit-Mgr; falls back to Admins).
const notifyStaff = (caseId, { type, severity = 'info', title, body }) => {
  const c = db.prepare('SELECT rm_id, ca_id, credit_mgr_id FROM cases WHERE id=?').get(caseId) || {};
  let targets = [c.rm_id, c.ca_id, c.credit_mgr_id].filter(Boolean);
  if (!targets.length) targets = db.prepare("SELECT id FROM users WHERE active=1 AND roles LIKE '%Admin%'").all().map((u) => u.id);
  const ins = db.prepare('INSERT INTO notifications (user_id,case_id,type,severity,title,body,created_at) VALUES (?,?,?,?,?,?,?)');
  const seen = new Set();
  for (const uid of targets) { if (uid && !seen.has(uid)) { seen.add(uid); ins.run(uid, caseId, type, severity, title, body, nowISO()); } }
};

// Email the partner's users when documents are uploaded for their pendency (#7).
// Gated by EMAIL_ALERTS (off during demo → no mail; flip to 'on' for production),
// consistent with the rest of the app's email behaviour.
const emailPartnerOnSubmit = (pendency) => {
  if ((process.env.EMAIL_ALERTS || 'off').toLowerCase() !== 'on') return;
  try {
    const users = db.prepare('SELECT email, name FROM users WHERE partner_id=? AND active=1 AND email IS NOT NULL AND email <> \'\'').all(pendency.partner_id);
    if (!users.length) return;
    const c = db.prepare('SELECT code FROM cases WHERE id=?').get(pendency.case_id) || {};
    const url = process.env.APP_URL || '';
    for (const u of users) {
      sendMail({
        to: u.email,
        subject: `Documents ready — ${pendency.title} (${c.code})`,
        text: `Hi ${u.name || ''},\n\nFinAxis has uploaded documents for your pendency "${pendency.title}" on case ${c.code}.\nReview and accept/reject them in the partner portal:\n${url}\n\n— FinAxis Wealth & Finance`,
      }).catch(() => {});
    }
  } catch { /* email must never block the upload */ }
};

// ---- connectors (who sourced the case) ----
// Read-only list for the New/Edit Case pickers. Inactive ones are hidden from the
// picker but still resolve on existing cases, so history never loses its credit.
app.get('/api/connectors', (req, res) => {
  res.json(db.prepare('SELECT id,code,name FROM connectors WHERE active=1 ORDER BY code').all());
});

// ---- connectors: Admin management (Administration → Connectors) ----
// Codes are stored trimmed + upper-cased and are unique case-insensitively, so "at024"
// and "AT024" can never both exist.
const cleanConnector = (b) => ({
  code: typeof b.code === 'string' ? b.code.trim().toUpperCase() : undefined,
  name: typeof b.name === 'string' ? b.name.trim() : undefined,
});
const connectorCodeTaken = (code, exceptId = 0) =>
  !!db.prepare('SELECT id FROM connectors WHERE upper(code)=? AND id<>?').get(code, exceptId);
const connectorRow = (id) => db.prepare(`SELECT c.id,c.code,c.name,c.active,c.created_at,
    (SELECT COUNT(*) FROM cases WHERE connector_id=c.id) AS case_count
  FROM connectors c WHERE c.id=?`).get(id);

app.get('/api/connectors/manage', requirePerm(can.manageUsers), (req, res) => {
  res.json(db.prepare(`SELECT c.id,c.code,c.name,c.active,c.created_at,
      (SELECT COUNT(*) FROM cases WHERE connector_id=c.id) AS case_count
    FROM connectors c ORDER BY c.code`).all());
});

app.post('/api/connectors', requirePerm(can.manageUsers), (req, res) => {
  const { code, name } = cleanConnector(req.body || {});
  if (!code || !name) return res.status(400).json({ error: 'Connector code and name are both required.' });
  if (code.length > 20 || name.length > 120) return res.status(400).json({ error: 'Code (max 20) or name (max 120) is too long.' });
  if (connectorCodeTaken(code)) return res.status(409).json({ error: `Connector code ${code} already exists.` });
  const info = db.prepare('INSERT INTO connectors (code,name,active,created_at) VALUES (?,?,1,?)').run(code, name, nowISO());
  res.status(201).json(connectorRow(Number(info.lastInsertRowid)));
});

app.patch('/api/connectors/:id', requirePerm(can.manageUsers), (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT id FROM connectors WHERE id=?').get(id)) return res.status(404).json({ error: 'Connector not found' });
  const b = req.body || {};
  const { code, name } = cleanConnector(b);
  const set = {};
  if (code !== undefined) {
    if (!code || code.length > 20) return res.status(400).json({ error: 'Connector code is required (max 20 characters).' });
    if (connectorCodeTaken(code, id)) return res.status(409).json({ error: `Connector code ${code} already exists.` });
    set.code = code;
  }
  if (name !== undefined) {
    if (!name || name.length > 120) return res.status(400).json({ error: 'Connector name is required (max 120 characters).' });
    set.name = name;
  }
  if (b.active !== undefined) set.active = b.active ? 1 : 0;
  const fields = Object.keys(set);
  if (fields.length) db.prepare(`UPDATE connectors SET ${fields.map((f) => `${f}=?`).join(', ')} WHERE id=?`).run(...fields.map((f) => set[f]), id);
  res.json(connectorRow(id));
});

// Delete is only for a connector no case has ever used (e.g. one added by mistake).
// Anything a case references must be deactivated instead, so the case keeps its credit.
app.delete('/api/connectors/:id', requirePerm(can.manageUsers), (req, res) => {
  const id = Number(req.params.id);
  const row = connectorRow(id);
  if (!row) return res.status(404).json({ error: 'Connector not found' });
  if (row.case_count > 0) {
    return res.status(409).json({ error: `${row.code} is recorded on ${row.case_count} case(s) — deactivate it instead of deleting.` });
  }
  db.prepare('DELETE FROM connectors WHERE id=?').run(id);
  res.json({ ok: true });
});

// ---- internal: partners + sharing ----
app.get('/api/partners', (req, res) => {
  res.json(db.prepare('SELECT id,name,active FROM partners WHERE active=1 ORDER BY name').all());
});

// Shared partner inbox: every pendency across all cases, needs-action first, so any
// employee can pick up open/rejected ones. `needs_action` drives the sidebar badge.
app.get('/api/pendencies/inbox', (req, res) => {
  const rows = db.prepare(
    `SELECT pe.id, pe.case_id, pe.partner_id, pe.title, pe.description, pe.status, pe.reject_reason,
            pe.raised_at, pe.updated_at, pe.due_date, p.name AS partner_name, c.code AS case_code, cl.name AS client_name,
            (SELECT COUNT(*) FROM pendency_files pf WHERE pf.pendency_id = pe.id AND COALESCE(pf.superseded,0) = 0) AS file_count
       FROM pendencies pe JOIN partners p ON p.id = pe.partner_id
       JOIN cases c ON c.id = pe.case_id JOIN clients cl ON cl.id = c.client_id`
  ).all().map((r) => { const l = pendencyLight(r); return { ...r, sla_light: l, sla_meta: PENDENCY_LIGHTS[l] }; });
  // needs-action first, then most-urgent SLA first, then most-recently-updated
  const grp = (s) => (s === 'open' || s === 'rejected') ? 0 : s === 'submitted' ? 1 : 2;
  const lr = { overdue: 0, due_soon: 1, on_time: 2, paused: 3, done: 4 };
  rows.sort((a, b) => grp(a.status) - grp(b.status) || (lr[a.sla_light] - lr[b.sla_light]) || (b.updated_at || '').localeCompare(a.updated_at || ''));
  const needs_action = rows.filter((r) => r.status === 'open' || r.status === 'rejected').length;
  const breached = rows.filter((r) => r.sla_light === 'overdue').length;
  res.json({ pendencies: rows, needs_action, breached });
});

// Admin: manage connector partners — list with status + counts.
app.get('/api/partners/manage', requirePerm(can.manageUsers), (req, res) => {
  const rows = db.prepare(
    `SELECT p.id, p.name, p.active,
        (SELECT COUNT(*) FROM users u WHERE u.partner_id = p.id) AS users,
        (SELECT COUNT(*) FROM users u WHERE u.partner_id = p.id AND u.active = 1) AS active_users,
        (SELECT COUNT(*) FROM case_partners cp WHERE cp.partner_id = p.id) AS shared_cases,
        (SELECT COUNT(*) FROM pendencies pe WHERE pe.partner_id = p.id) AS pendencies
       FROM partners p ORDER BY p.active DESC, p.name`
  ).all();
  // annotate each firm with its acceptance of the CURRENT Data Sharing Agreement version
  for (const r of rows) {
    const acc = dsaAcceptance(r.id);
    r.dsa_current_version = DSA_VERSION;
    r.dsa_accepted = !!acc;
    r.dsa_accepted_version = acc ? acc.version : null;
    r.dsa_accepted_at = acc ? acc.accepted_at : null;
    r.dsa_accepted_by_name = acc ? acc.accepted_by_name : null;
  }
  res.json(rows);
});

// Admin: off-board a partner — deactivate the org + every login + drop its case shares.
// Keeps all pendencies / files / timeline for audit. Reversible via reactivate.
app.post('/api/partners/:id/offboard', requirePerm(can.manageUsers), (req, res) => {
  const id = Number(req.params.id);
  const p = db.prepare('SELECT id, name FROM partners WHERE id=?').get(id);
  if (!p) return res.status(404).json({ error: 'Partner not found' });
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE partners SET active=0 WHERE id=?').run(id);
    const users = db.prepare('UPDATE users SET active=0 WHERE partner_id=?').run(id).changes;
    const shares = db.prepare('DELETE FROM case_partners WHERE partner_id=?').run(id).changes;
    db.exec('COMMIT');
    res.json({ ok: true, deactivated_users: users, revoked_shares: shares });
  } catch (e) { db.exec('ROLLBACK'); return res.status(500).json({ error: 'Off-board failed' }); }
});

// Admin: reactivate a partner + its logins (case shares are NOT auto-restored — re-share as needed).
app.post('/api/partners/:id/reactivate', requirePerm(can.manageUsers), (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT id FROM partners WHERE id=?').get(id)) return res.status(404).json({ error: 'Partner not found' });
  db.prepare('UPDATE partners SET active=1 WHERE id=?').run(id);
  db.prepare('UPDATE users SET active=1 WHERE partner_id=?').run(id);
  res.json({ ok: true });
});

// Admin: PERMANENTLY delete a partner firm and ALL its data (irreversible — unlike off-board,
// which keeps pendencies/files for audit). Purges pendency files from disk + their rows, events,
// pendencies, case shares, DSA acceptances, and every login. A deliberate, Admin-only data purge.
app.delete('/api/partners/:id', requirePerm(can.manageUsers), (req, res) => {
  const id = Number(req.params.id);
  const p = db.prepare('SELECT id, name FROM partners WHERE id=?').get(id);
  if (!p) return res.status(404).json({ error: 'Partner not found' });
  db.exec('BEGIN');
  try {
    // 1. unlink this firm's pendency files from disk, then drop its pendency rows
    for (const f of db.prepare('SELECT file_path FROM pendency_files WHERE pendency_id IN (SELECT id FROM pendencies WHERE partner_id=?)').all(id)) {
      try { unlinkSync(join(UPLOAD_DIR, f.file_path)); } catch {}
    }
    db.prepare('DELETE FROM pendency_events WHERE pendency_id IN (SELECT id FROM pendencies WHERE partner_id=?)').run(id);
    db.prepare('DELETE FROM pendency_files WHERE pendency_id IN (SELECT id FROM pendencies WHERE partner_id=?)').run(id);
    db.prepare('DELETE FROM pendencies WHERE partner_id=?').run(id);
    db.prepare('DELETE FROM case_partners WHERE partner_id=?').run(id);
    db.prepare('DELETE FROM partner_agreements WHERE partner_id=?').run(id);
    // 2. remove the firm's logins (null their references + drop notifications first, to satisfy FKs)
    for (const { id: uid } of db.prepare('SELECT id FROM users WHERE partner_id=?').all(id)) {
      db.prepare('UPDATE stage_history SET moved_by=NULL WHERE moved_by=?').run(uid);
      db.prepare('UPDATE tasks SET owner_id=NULL WHERE owner_id=?').run(uid);
      db.prepare('UPDATE queries SET responsible_id=NULL WHERE responsible_id=?').run(uid);
      db.prepare('UPDATE documents SET uploaded_by=NULL WHERE uploaded_by=?').run(uid);
      db.prepare('UPDATE pendency_files SET uploaded_by=NULL WHERE uploaded_by=?').run(uid);
      db.prepare('DELETE FROM notifications WHERE user_id=?').run(uid);
    }
    db.prepare('DELETE FROM users WHERE partner_id=?').run(id);
    db.prepare('DELETE FROM partners WHERE id=?').run(id);
    db.exec('COMMIT');
    res.json({ ok: true, deleted: id });
  } catch (e) { db.exec('ROLLBACK'); return res.status(500).json({ error: 'Delete failed' }); }
});

// ---- Admin: partner onboarding (create firm + logins) ----
app.post('/api/partners', requirePerm(can.manageUsers), (req, res) => {
  const name = ((req.body || {}).name || '').trim();
  if (!name) return res.status(400).json({ error: 'A partner name is required.' });
  if (db.prepare('SELECT id FROM partners WHERE lower(name)=lower(?)').get(name)) return res.status(400).json({ error: 'A partner with that name already exists.' });
  const info = db.prepare('INSERT INTO partners (name, active, created_at) VALUES (?,1,?)').run(name, nowISO());
  res.status(201).json({ id: Number(info.lastInsertRowid), name, active: 1 });
});

app.get('/api/partners/:id/users', requirePerm(can.manageUsers), (req, res) => {
  res.json(db.prepare('SELECT id,name,email,active,must_change_password FROM users WHERE partner_id=? ORDER BY id').all(Number(req.params.id)));
});

// create a partner-portal login: Partner role, forced password change on first login
app.post('/api/partners/:id/users', requirePerm(can.manageUsers), (req, res) => {
  const id = Number(req.params.id);
  const p = db.prepare('SELECT id, name FROM partners WHERE id=?').get(id);
  if (!p) return res.status(404).json({ error: 'Partner not found' });
  const { name, email, password } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and a temporary password are required.' });
  if (String(password).length < 6) return res.status(400).json({ error: 'Temporary password must be at least 6 characters.' });
  if (db.prepare('SELECT id FROM users WHERE lower(email)=lower(?)').get(String(email).trim())) return res.status(400).json({ error: 'That email is already in use.' });
  const info = db.prepare("INSERT INTO users (name, role, roles, department, email, partner_id, password_hash, must_change_password, active) VALUES (?, 'Partner', 'Partner', ?, ?, ?, ?, 1, 1)")
    .run(name.trim(), p.name, String(email).trim(), id, hashPassword(password));
  res.status(201).json(db.prepare('SELECT id,name,email,active,must_change_password FROM users WHERE id=?').get(Number(info.lastInsertRowid)));
});

const partnerUser = (id) => db.prepare('SELECT id FROM users WHERE id=? AND partner_id IS NOT NULL').get(Number(id));
app.post('/api/partner-users/:id/reset', requirePerm(can.manageUsers), (req, res) => {
  if (!partnerUser(req.params.id)) return res.status(404).json({ error: 'Partner user not found' });
  const pw = (req.body || {}).password;
  if (!pw || String(pw).length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  db.prepare('UPDATE users SET password_hash=?, must_change_password=1 WHERE id=?').run(hashPassword(pw), Number(req.params.id));
  res.json({ ok: true });
});
app.post('/api/partner-users/:id/active', requirePerm(can.manageUsers), (req, res) => {
  if (!partnerUser(req.params.id)) return res.status(404).json({ error: 'Partner user not found' });
  db.prepare('UPDATE users SET active=? WHERE id=?').run((req.body || {}).active ? 1 : 0, Number(req.params.id));
  res.json({ ok: true });
});

// which partners a case is shared with + its pendencies (drives the case tab)
app.get('/api/cases/:id/pendencies', (req, res) => {
  const caseId = Number(req.params.id);
  const shared = db.prepare(`SELECT cp.id, cp.partner_id, p.name AS partner_name, cp.shared_at,
                                    (SELECT name FROM users WHERE id=cp.shared_by) shared_by_name
                             FROM case_partners cp JOIN partners p ON p.id=cp.partner_id
                             WHERE cp.case_id=? ORDER BY p.name`).all(caseId);
  const pendencies = db.prepare(`SELECT pe.*, p.name AS partner_name FROM pendencies pe
                                 JOIN partners p ON p.id=pe.partner_id
                                 WHERE pe.case_id=? ORDER BY pe.id DESC`).all(caseId).map(fullPendency);
  res.json({ shared, pendencies });
});

// share a case with a partner
app.post('/api/cases/:id/partners', (req, res) => {
  const caseId = Number(req.params.id);
  const partnerId = Number((req.body || {}).partner_id);
  if (!db.prepare('SELECT id FROM cases WHERE id=?').get(caseId)) return res.status(404).json({ error: 'Case not found' });
  if (!db.prepare('SELECT id FROM partners WHERE id=? AND active=1').get(partnerId)) return res.status(400).json({ error: 'Unknown partner' });
  const exists = db.prepare('SELECT id FROM case_partners WHERE case_id=? AND partner_id=?').get(caseId, partnerId);
  if (!exists) db.prepare('INSERT INTO case_partners (case_id,partner_id,shared_by,shared_at) VALUES (?,?,?,?)').run(caseId, partnerId, req.user.uid, nowISO());
  res.status(201).json({ ok: true });
});

// revoke a share (partner loses access; existing pendencies stay in our records)
app.delete('/api/case-partners/:id', (req, res) => {
  db.prepare('DELETE FROM case_partners WHERE id=?').run(Number(req.params.id));
  res.json({ ok: true });
});

// staff upload files to fulfil a pendency -> status 'submitted'
app.post('/api/pendencies/:id/files', (req, res) => {
  upload.array('files', MAX_PENDENCY_FILES)(req, res, (err) => {
    const cleanup = () => { for (const f of req.files || []) { try { unlinkSync(f.path); } catch {} } };
    if (err) {
      cleanup();
      const msg = err.code === 'LIMIT_UNEXPECTED_FILE' ? `You can attach at most ${MAX_PENDENCY_FILES} files at once.`
        : err.message;   // no per-file size limit on this uploader, so no size message
      return res.status(400).json({ error: msg });
    }
    if (!req.files || !req.files.length) return res.status(400).json({ error: 'No files uploaded' });
    const id = Number(req.params.id);
    const pe = db.prepare('SELECT * FROM pendencies WHERE id=?').get(id);
    if (!pe) { cleanup(); return res.status(404).json({ error: 'Pendency not found' }); }
    // Re-upload after a rejection: keep the rejected file for audit but flag it superseded.
    if (pe.status === 'rejected') db.prepare('UPDATE pendency_files SET superseded=1 WHERE pendency_id=? AND COALESCE(superseded,0)=0').run(id);
    const ins = db.prepare(`INSERT INTO pendency_files (pendency_id,case_id,file_name,file_path,file_size,mime_type,superseded,uploaded_by,uploaded_at)
                            VALUES (?,?,?,?,?,?,0,?,?)`);
    for (const f of req.files) ins.run(id, pe.case_id, basename(f.originalname), f.filename, f.size, f.mimetype, req.user.uid, nowISO());
    // uploading (or re-uploading after a reject) moves it to 'submitted' for partner review
    db.prepare("UPDATE pendencies SET status='submitted', reject_reason=NULL, updated_at=? WHERE id=?").run(nowISO(), id);
    logPendencyEvent(id, pe.case_id, 'uploaded', `${req.files.length} file${req.files.length === 1 ? '' : 's'} uploaded`, req.user.name, 'staff');
    emailPartnerOnSubmit(pe);
    res.status(201).json({ ok: true, added: req.files.length });
  });
});

app.get('/api/pendency-files/:fileId', (req, res) => {
  const f = db.prepare('SELECT * FROM pendency_files WHERE id=?').get(Number(req.params.fileId));
  if (!f) return res.status(404).json({ error: 'File not found' });
  const abs = join(UPLOAD_DIR, f.file_path);
  if (!existsSync(abs)) return res.status(404).json({ error: 'File missing on disk' });
  res.download(abs, f.file_name || 'document');
});
app.delete('/api/pendency-files/:fileId', (req, res) => {
  const f = db.prepare('SELECT * FROM pendency_files WHERE id=?').get(Number(req.params.fileId));
  if (!f) return res.status(404).json({ error: 'File not found' });
  try { unlinkSync(join(UPLOAD_DIR, f.file_path)); } catch {}
  db.prepare('DELETE FROM pendency_files WHERE id=?').run(f.id);
  res.json({ ok: true, deleted: f.id });
});

// ---- partner portal (external, hard-scoped by partner_id from the DB) ----
app.get('/api/partner/me', requirePartner, (req, res) => {
  const pid = partnerIdOf(req);
  const p = pid ? db.prepare('SELECT id,name FROM partners WHERE id=?').get(pid) : null;
  res.json({ partner: p, user: { name: req.user.name } });
});

// The Data Sharing Agreement + whether this firm has accepted the current version.
// NOT behind requireAgreement (that would be a chicken-and-egg lock).
app.get('/api/partner/agreement', requirePartner, (req, res) => {
  const pid = partnerIdOf(req);
  if (!pid) return res.status(403).json({ error: 'Not available for this account.' });
  const acc = dsaAcceptance(pid);
  res.json({
    ...DSA,
    accepted: !!acc,
    accepted_at: acc?.accepted_at || null,
    accepted_by_name: acc?.accepted_by_name || null,
  });
});

// Record the firm's acceptance of the current DSA version (first user accepts for the firm).
// Idempotent: accepting again while already on the current version is a no-op success.
app.post('/api/partner/agreement/accept', requirePartner, (req, res) => {
  const pid = partnerIdOf(req);
  if (!pid) return res.status(403).json({ error: 'Not available for this account.' });
  const existing = dsaAcceptance(pid);
  if (!existing) {
    db.prepare(`INSERT INTO partner_agreements (partner_id,version,accepted_by,accepted_by_name,accepted_ip,accepted_at)
                VALUES (?,?,?,?,?,?)`)
      .run(pid, DSA_VERSION, req.user.uid, req.user.name || null, req.ip || null, nowISO());
  }
  const acc = dsaAcceptance(pid);
  res.json({ ok: true, version: DSA_VERSION, accepted_at: acc?.accepted_at, accepted_by_name: acc?.accepted_by_name });
});

// cases shared with this partner — minimal identifiers only
app.get('/api/partner/cases', requirePartner, requireAgreement, (req, res) => {
  const pid = partnerIdOf(req);
  if (!pid) return res.json([]);
  res.json(db.prepare(`SELECT c.id, c.code, cl.name AS client_name, c.product, c.bank
                       FROM case_partners cp JOIN cases c ON c.id=cp.case_id JOIN clients cl ON cl.id=c.client_id
                       WHERE cp.partner_id=? ORDER BY c.id DESC`).all(pid));
});

app.get('/api/partner/pendencies', requirePartner, requireAgreement, (req, res) => {
  const pid = partnerIdOf(req);
  if (!pid) return res.json([]);
  res.json(db.prepare(`SELECT pe.*, c.code AS case_code, cl.name AS client_name
                       FROM pendencies pe JOIN cases c ON c.id=pe.case_id JOIN clients cl ON cl.id=c.client_id
                       WHERE pe.partner_id=?
                         AND EXISTS (SELECT 1 FROM case_partners cp WHERE cp.case_id=pe.case_id AND cp.partner_id=pe.partner_id)
                       ORDER BY pe.id DESC`).all(pid).map(fullPendency));
});

// raise a pendency (case must be shared with this partner)
app.post('/api/partner/pendencies', requirePartner, requireAgreement, (req, res) => {
  const pid = partnerIdOf(req);
  const { case_id, title, description, due_date } = req.body || {};
  const caseId = Number(case_id);
  if (!title || !title.trim()) return res.status(400).json({ error: 'A short title is required.' });
  if (!db.prepare('SELECT id FROM case_partners WHERE case_id=? AND partner_id=?').get(caseId, pid)) {
    return res.status(403).json({ error: 'This case is not shared with you.' });
  }
  // optional "needed by" date → stored as end of that day (a soft bank deadline)
  let dueIso = null;
  if (due_date) {
    const d = new Date(String(due_date).length <= 10 ? `${due_date}T23:59:59` : due_date);
    if (!isNaN(d.getTime())) dueIso = d.toISOString();
  }
  const info = db.prepare(`INSERT INTO pendencies (case_id,partner_id,title,description,due_date,status,raised_by,raised_at,updated_at)
                           VALUES (?,?,?,?,?,'open',?,?,?)`).run(caseId, pid, title.trim(), (description || '').trim() || null, dueIso, req.user.uid, nowISO(), nowISO());
  const newId = Number(info.lastInsertRowid);
  const partnerName = (db.prepare('SELECT name FROM partners WHERE id=?').get(pid) || {}).name || 'A partner';
  const code = (db.prepare('SELECT code FROM cases WHERE id=?').get(caseId) || {}).code || '';
  logPendencyEvent(newId, caseId, 'raised', null, req.user.name, 'partner');
  notifyStaff(caseId, { type: 'pendency_raised', severity: 'warning', title: `🤝 New pendency: ${title.trim()}`, body: `${partnerName} requested "${title.trim()}" on ${code}. Upload the documents in the case Pendencies tab.` });
  res.status(201).json(fullPendency(db.prepare('SELECT * FROM pendencies WHERE id=?').get(newId)));
});

// raise MANY pendencies on one shared case in a single submission (bulk raise from the portal)
app.post('/api/partner/pendencies/bulk', requirePartner, requireAgreement, (req, res) => {
  const pid = partnerIdOf(req);
  const { case_id, items } = req.body || {};
  const caseId = Number(case_id);
  if (!db.prepare('SELECT id FROM case_partners WHERE case_id=? AND partner_id=?').get(caseId, pid)) {
    return res.status(403).json({ error: 'This case is not shared with you.' });
  }
  // keep only rows with a real title; cap the batch
  const clean = (Array.isArray(items) ? items : [])
    .map((it) => ({ title: String((it || {}).title || '').trim(), description: String((it || {}).description || '').trim(), due_date: (it || {}).due_date }))
    .filter((it) => it.title)
    .slice(0, 25);
  if (!clean.length) return res.status(400).json({ error: 'Add at least one document request.' });

  const toDue = (due) => {
    if (!due) return null;
    const d = new Date(String(due).length <= 10 ? `${due}T23:59:59` : due);
    return isNaN(d.getTime()) ? null : d.toISOString();
  };
  const ins = db.prepare(`INSERT INTO pendencies (case_id,partner_id,title,description,due_date,status,raised_by,raised_at,updated_at)
                          VALUES (?,?,?,?,?,'open',?,?,?)`);
  const createdIds = [];
  try {
    db.exec('BEGIN');
    for (const it of clean) {
      const info = ins.run(caseId, pid, it.title, it.description || null, toDue(it.due_date), req.user.uid, nowISO(), nowISO());
      const newId = Number(info.lastInsertRowid);
      createdIds.push(newId);
      logPendencyEvent(newId, caseId, 'raised', null, req.user.name, 'partner');
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); return res.status(500).json({ error: 'Could not raise the pendencies.' }); }

  // one consolidated notification for staff, rather than one per document
  const partnerName = (db.prepare('SELECT name FROM partners WHERE id=?').get(pid) || {}).name || 'A partner';
  const code = (db.prepare('SELECT code FROM cases WHERE id=?').get(caseId) || {}).code || '';
  const n = createdIds.length;
  let titleList = clean.map((it) => it.title).join(', ');
  if (titleList.length > 180) titleList = titleList.slice(0, 177) + '…';
  notifyStaff(caseId, { type: 'pendency_raised', severity: 'warning', title: `🤝 ${n} new pendenc${n === 1 ? 'y' : 'ies'} on ${code}`, body: `${partnerName} requested ${n} document${n === 1 ? '' : 's'} on ${code}: ${titleList}. Upload them in the case Pendencies tab.` });

  const created = createdIds.map((id) => fullPendency(db.prepare('SELECT * FROM pendencies WHERE id=?').get(id)));
  res.status(201).json({ created, count: n });
});

// parse an uploaded document-list file (Excel/CSV/PDF/Word/scan) into SUGGESTED rows for the
// Raise modal. Read-only: it never raises anything — the partner reviews + confirms, then /bulk.
app.post('/api/partner/pendencies/parse-list', requirePartner, requireAgreement, (req, res) => {
  parseListUpload.array('files', 1)(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Could not read the file.' });
    const f = (req.files || [])[0];
    if (!f) return res.status(400).json({ error: 'No file uploaded.' });
    const name = f.originalname || 'list';
    const ext = (name.match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
    const mime = f.mimetype || '';
    try {
      let items = [];
      if (ext === 'xlsx' || /sheet/i.test(mime)) {
        items = xlsxRows(f.buffer);
      } else if (ext === 'docx' || /wordprocessingml/i.test(mime)) {
        items = docxText(f.buffer);
      } else if (ext === 'csv') {
        items = csvToItems(f.buffer.toString('utf8'));
      } else if (ext === 'xls' || ext === 'doc') {
        return res.status(400).json({ error: 'Old .xls/.doc isn’t supported — save the list as .xlsx, CSV or PDF.' });
      } else {
        // pdf / txt / image → text (with OCR for scans), then line-parse
        const rt = await readText(f.buffer, mime, name);
        if (rt.ok && rt.text) {
          items = textToItems(rt.text);
        } else if (rt.needsOcr) {
          if (!ocrAvailable()) return res.status(422).json({ error: 'That looks scanned and on-device OCR isn’t set up — type the list, or upload Excel/CSV/a text PDF.', needsOcr: true });
          const text = await ocrBuffer(f.buffer, mime, name);
          items = textToItems(text || '');
        } else {
          return res.status(422).json({ error: 'Couldn’t read that file — try Excel, CSV, a text PDF, or Word.' });
        }
      }
      const note = items.length ? undefined : 'Couldn’t find a document list in that file — add the rows manually.';
      res.json({ items, count: items.length, source: name, note });
    } catch (e) {
      res.status(500).json({ error: 'Could not parse the list.' });
    }
  });
});

// fetch a pendency ONLY if it belongs to this partner AND its case is still shared with them
const partnerPendency = (req, id) => {
  const pid = partnerIdOf(req);
  if (!pid) return undefined;
  return db.prepare(
    `SELECT pe.* FROM pendencies pe
      WHERE pe.id = ? AND pe.partner_id = ?
        AND EXISTS (SELECT 1 FROM case_partners cp WHERE cp.case_id = pe.case_id AND cp.partner_id = pe.partner_id)`
  ).get(Number(id), pid);
};

app.get('/api/partner/pendencies/:id', requirePartner, requireAgreement, (req, res) => {
  const pe = partnerPendency(req, req.params.id);
  if (!pe) return res.status(404).json({ error: 'Pendency not found' });
  res.json(fullPendency(pe));
});

app.get('/api/partner/pendency-files/:fileId', requirePartner, requireAgreement, (req, res) => {
  const f = db.prepare('SELECT * FROM pendency_files WHERE id=?').get(Number(req.params.fileId));
  if (!f || !partnerPendency(req, f.pendency_id)) return res.status(404).json({ error: 'File not found' });
  const abs = join(UPLOAD_DIR, f.file_path);
  if (!existsSync(abs)) return res.status(404).json({ error: 'File missing on disk' });
  res.download(abs, f.file_name || 'document');
});

app.post('/api/partner/pendencies/:id/accept', requirePartner, requireAgreement, (req, res) => {
  const pe = partnerPendency(req, req.params.id);
  if (!pe) return res.status(404).json({ error: 'Pendency not found' });
  if (pe.status !== 'submitted') return res.status(400).json({ error: 'Only submitted documents can be accepted.' });
  db.prepare("UPDATE pendencies SET status='accepted', resolved_at=?, updated_at=? WHERE id=?").run(nowISO(), nowISO(), pe.id);
  logPendencyEvent(pe.id, pe.case_id, 'accepted', null, req.user.name, 'partner');
  notifyStaff(pe.case_id, { type: 'pendency_accepted', severity: 'info', title: `✅ Pendency accepted: ${pe.title}`, body: `The partner accepted the documents for "${pe.title}".` });
  res.json({ ok: true });
});

app.post('/api/partner/pendencies/:id/reject', requirePartner, requireAgreement, (req, res) => {
  const pe = partnerPendency(req, req.params.id);
  if (!pe) return res.status(404).json({ error: 'Pendency not found' });
  if (pe.status !== 'submitted') return res.status(400).json({ error: 'Only submitted documents can be rejected.' });
  const reason = ((req.body || {}).reason || '').trim();
  if (!reason) return res.status(400).json({ error: 'Please give a reason so the team can fix it.' });
  db.prepare("UPDATE pendencies SET status='rejected', reject_reason=?, updated_at=? WHERE id=?").run(reason, nowISO(), pe.id);
  logPendencyEvent(pe.id, pe.case_id, 'rejected', reason, req.user.name, 'partner');
  notifyStaff(pe.case_id, { type: 'pendency_rejected', severity: 'warning', title: `↩️ Pendency rejected: ${pe.title}`, body: `Reason: ${reason}. Please re-upload.` });
  res.json({ ok: true });
});

// delete a pendency the partner raised — only while it's on FinAxis's side (open/rejected), so
// nothing awaiting the partner's review (submitted) or already completed (accepted) is discarded.
app.delete('/api/partner/pendencies/:id', requirePartner, requireAgreement, (req, res) => {
  const pe = partnerPendency(req, req.params.id);
  if (!pe) return res.status(404).json({ error: 'Pendency not found' });
  if (pe.status !== 'open' && pe.status !== 'rejected') {
    return res.status(400).json({ error: 'You can only delete open or rejected requests — accept or reject a submitted one first.' });
  }
  try {
    db.exec('BEGIN');
    for (const f of db.prepare('SELECT file_path FROM pendency_files WHERE pendency_id=?').all(pe.id)) {
      try { unlinkSync(join(UPLOAD_DIR, f.file_path)); } catch {}
    }
    db.prepare('DELETE FROM pendency_files WHERE pendency_id=?').run(pe.id);
    db.prepare('DELETE FROM pendency_events WHERE pendency_id=?').run(pe.id);
    db.prepare('DELETE FROM pendencies WHERE id=?').run(pe.id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); return res.status(500).json({ error: 'Could not delete the request.' }); }
  const partnerName = (db.prepare('SELECT name FROM partners WHERE id=?').get(pe.partner_id) || {}).name || 'A partner';
  const code = (db.prepare('SELECT code FROM cases WHERE id=?').get(pe.case_id) || {}).code || '';
  notifyStaff(pe.case_id, { type: 'pendency_withdrawn', severity: 'info', title: `🗑 Partner withdrew: ${pe.title}`, body: `${partnerName} deleted the request "${pe.title}" on ${code}.` });
  res.json({ ok: true, deleted: pe.id });
});

// Pack pendency_files rows into a zip buffer (current files only — callers pre-filter
// superseded). `nestByCase` folders as case/pendency/file for a multi-case bundle; when
// false, files sit under pendency/file only (a single-case download names the zip by case).
// Returns the Buffer, or null if nothing on disk could be read.
function zipPendencyFiles(files, nestByCase) {
  const clean = (s) => (s || '').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 50);
  const used = new Map();
  const entries = [];
  for (const f of files) {
    let data;
    try { data = readFileSync(join(UPLOAD_DIR, f.file_path)); } catch { continue; }
    const folder = nestByCase
      ? `${clean(f.case_code) || 'case'}/${clean(f.pendency_title) || 'pendency'}`
      : `${clean(f.pendency_title) || 'pendency'}`;
    let name = `${folder}/${f.file_name}`;
    const seen = used.get(name) || 0;
    if (seen) {
      const dot = f.file_name.lastIndexOf('.');
      name = `${folder}/${dot > 0 ? f.file_name.slice(0, dot) : f.file_name} (${seen})${dot > 0 ? f.file_name.slice(dot) : ''}`;
    }
    used.set(`${folder}/${f.file_name}`, seen + 1);
    entries.push({ name, data, date: f.uploaded_at ? new Date(f.uploaded_at) : new Date() });
  }
  return entries.length ? buildZip(entries) : null;
}

const sendZip = (res, zip, filename) => {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${(filename || 'documents').replace(/[^\w-]+/g, '-')}.zip"`);
  res.setHeader('Content-Length', zip.length);
  res.end(zip);
};

// bulk download: every current file across ALL this partner's pendencies, as one zip,
// grouped into folders by case code + pendency title. Hard-scoped by partner_id.
app.get('/api/partner/documents.zip', requirePartner, requireAgreement, (req, res) => {
  const pid = partnerIdOf(req);
  if (!pid) return res.status(404).json({ error: 'No documents.' });
  const files = db.prepare(
    `SELECT pf.file_name, pf.file_path, pf.uploaded_at, pe.title AS pendency_title, c.code AS case_code
       FROM pendency_files pf JOIN pendencies pe ON pe.id = pf.pendency_id JOIN cases c ON c.id = pe.case_id
      WHERE pe.partner_id = ? AND COALESCE(pf.superseded,0) = 0
        AND EXISTS (SELECT 1 FROM case_partners cp WHERE cp.case_id = pe.case_id AND cp.partner_id = pe.partner_id)
      ORDER BY c.id, pe.id, pf.id`
  ).all(pid);
  if (!files.length) return res.status(404).json({ error: 'No documents have been uploaded to your pendencies yet.' });
  const zip = zipPendencyFiles(files, true);
  if (!zip) return res.status(404).json({ error: 'The uploaded files could not be found on disk.' });
  const partner = db.prepare('SELECT name FROM partners WHERE id=?').get(pid) || {};
  sendZip(res, zip, `${partner.name || 'partner'}-documents`);
});

// case-wise download: every current file for ONE shared case, foldered by pendency title.
// The case must be shared with this partner (else 404, same as an unknown case).
app.get('/api/partner/cases/:caseId/documents.zip', requirePartner, requireAgreement, (req, res) => {
  const pid = partnerIdOf(req);
  if (!pid) return res.status(404).json({ error: 'No documents.' });
  const caseId = Number(req.params.caseId);
  const c = db.prepare(
    `SELECT c.id, c.code FROM cases c
      WHERE c.id = ? AND EXISTS (SELECT 1 FROM case_partners cp WHERE cp.case_id = c.id AND cp.partner_id = ?)`
  ).get(caseId, pid);
  if (!c) return res.status(404).json({ error: 'Case not found.' });
  const files = db.prepare(
    `SELECT pf.file_name, pf.file_path, pf.uploaded_at, pe.title AS pendency_title, c.code AS case_code
       FROM pendency_files pf JOIN pendencies pe ON pe.id = pf.pendency_id JOIN cases c ON c.id = pe.case_id
      WHERE pe.partner_id = ? AND pe.case_id = ? AND COALESCE(pf.superseded,0) = 0
      ORDER BY pe.id, pf.id`
  ).all(pid, caseId);
  if (!files.length) return res.status(404).json({ error: 'No documents have been uploaded for this case yet.' });
  const zip = zipPendencyFiles(files, false);
  if (!zip) return res.status(404).json({ error: 'The uploaded files could not be found on disk.' });
  sendZip(res, zip, `${c.code || 'case'}-documents`);
});

// ---------- tasks ----------
app.patch('/api/tasks/:id', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE tasks SET done=? WHERE id=?').run(req.body?.done ? 1 : 0, id);
  res.json(db.prepare('SELECT * FROM tasks WHERE id=?').get(id));
});

// ---------- queries ----------
app.get('/api/queries', (req, res) => {
  let rows = db.prepare('SELECT * FROM queries ORDER BY status, id DESC').all().map((qr) => {
    const c = db.prepare('SELECT code, client_id FROM cases WHERE id=?').get(qr.case_id);
    const client = c ? db.prepare('SELECT name FROM clients WHERE id=?').get(c.client_id) : null;
    const pendingDays = qr.created_at ? Math.floor((Date.now() - new Date(qr.created_at)) / 86400000) : 0;
    const overdue = qr.status !== 'resolved' && qr.expected_resolution && new Date() > new Date(qr.expected_resolution);
    return { ...qr, case_code: c?.code, client_name: client?.name, responsible_name: userName(qr.responsible_id), pending_days: pendingDays, overdue };
  });
  if (req.query.status) rows = rows.filter((r) => r.status === req.query.status);
  if (req.query.type) rows = rows.filter((r) => r.type === req.query.type);
  res.json(rows);
});
app.post('/api/cases/:id/queries', (req, res) => {
  const caseId = Number(req.params.id);
  const b = req.body || {};
  const count = db.prepare('SELECT COUNT(*) c FROM queries').get().c;
  const code = `Q-2026-${String(count + 1).padStart(4, '0')}`;
  const info = db.prepare(`INSERT INTO queries (code,case_id,type,category,description,raised_by,responsible_id,priority,expected_resolution,status,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(code, caseId, b.type || 'Internal', b.category || 'Clarification', b.description || '', b.raised_by || 'Internal', b.responsible_id || null, b.priority || 'Medium', b.expected_resolution || null, 'open', nowISO());
  res.status(201).json(db.prepare('SELECT * FROM queries WHERE id=?').get(Number(info.lastInsertRowid)));
});
app.patch('/api/queries/:id', (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  const cur = db.prepare('SELECT * FROM queries WHERE id=?').get(id);
  if (!cur) return res.status(404).json({ error: 'Not found' });
  const status = b.status || cur.status;
  db.prepare('UPDATE queries SET status=?, resolution_notes=?, resolved_at=? WHERE id=?')
    .run(status, b.resolution_notes ?? cur.resolution_notes, status === 'resolved' ? nowISO() : cur.resolved_at, id);
  res.json(db.prepare('SELECT * FROM queries WHERE id=?').get(id));
});

// ---------- clients ----------
app.get('/api/clients', (_req, res) => {
  const rows = db.prepare('SELECT * FROM clients ORDER BY id DESC').all().map((cl) => {
    const cases = db.prepare('SELECT COUNT(*) c, COALESCE(SUM(amount_sought),0) amt FROM cases WHERE client_id=?').get(cl.id);
    return { ...cl, case_count: cases.c, pipeline_amount: cases.amt };
  });
  res.json(rows);
});
app.get('/api/clients/:id', (req, res) => {
  const cl = db.prepare('SELECT * FROM clients WHERE id=?').get(Number(req.params.id));
  if (!cl) return res.status(404).json({ error: 'Not found' });
  const promoters = db.prepare('SELECT * FROM promoters WHERE client_id=?').all(cl.id);
  const cases = db.prepare('SELECT * FROM cases WHERE client_id=?').all(cl.id).map(enrichCase);
  res.json({ ...cl, promoters, cases });
});

// update a client profile / financials / banking
const CLIENT_FIELDS = [
  'name', 'constitution', 'industry', 'vintage_years', 'pan', 'gstin', 'udyam', 'address',
  'incorp_date', 'contact_person', 'email', 'mobile',
  'turnover', 'ebitda', 'ebitda_margin', 'net_worth', 'current_ratio', 'tol_tnw', 'dscr',
  'wc_gap', 'mpbf', 'drawing_power',
  'gst_status', 'itr_status', 'credit_rating', 'commercial_cibil', 'promoter_cibil',
  'banking_vintage', 'existing_cc_od', 'cc_od_utilization', 'current_banker', 'existing_exposure',
  'security_available', 'collateral_details',
  'business_nature', 'operating_account', 'loan_requirement', // One Pager profile additions
];

// create a client WITHOUT a case — used by the standalone One Pager tool (prospects
// that haven't become a case yet). Mirrors the client-create inside POST /api/cases.
app.post('/api/clients', (req, res) => {
  if (!can.create(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to create clients.' });
  const b = req.body || {};
  if (!b.name?.trim()) return res.status(400).json({ error: 'Client name is required' });
  const info = db.prepare(`INSERT INTO clients (name,constitution,industry,vintage_years,contact_person,mobile,email,gst_status,itr_status,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    b.name.trim(), b.constitution || 'Pvt Ltd', b.industry || 'General', b.vintage_years || null,
    b.contact_person || null, b.mobile || null, b.email || null, b.gst_status || 'Regular', b.itr_status || 'Filed', nowISO());
  res.status(201).json(db.prepare('SELECT * FROM clients WHERE id=?').get(Number(info.lastInsertRowid)));
});
app.patch('/api/clients/:id', (req, res) => {
  if (!can.edit(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to edit clients.' });
  const id = Number(req.params.id);
  const cl = db.prepare('SELECT id FROM clients WHERE id=?').get(id);
  if (!cl) return res.status(404).json({ error: 'Client not found' });
  const fields = Object.keys(req.body || {}).filter((k) => CLIENT_FIELDS.includes(k));
  if (fields.length) {
    const setClause = fields.map((f) => `${f}=?`).join(', ');
    db.prepare(`UPDATE clients SET ${setClause} WHERE id=?`).run(...fields.map((f) => req.body[f]), id);
  }
  res.json(db.prepare('SELECT * FROM clients WHERE id=?').get(id));
});

// ---------- financials (multi-year, drives the CMA) ----------
const FIN_FIELDS = [
  'fy', 'kind', 'net_sales', 'other_income', 'cogs', 'operating_expenses',
  'depreciation', 'interest', 'pbt', 'tax', 'pat',
  'inventory', 'receivables', 'cash_bank', 'other_current_assets',
  'creditors', 'bank_borrowings', 'other_current_liabilities',
  'net_worth', 'term_liabilities', 'fixed_assets', 'other_non_current_assets',
  'capital',
];

app.get('/api/clients/:id/financials', (req, res) => {
  const rows = db.prepare('SELECT * FROM financials WHERE client_id=? ORDER BY fy').all(Number(req.params.id));
  res.json({ rows, cma: buildCma(rows) });
});

app.post('/api/clients/:id/financials', (req, res) => {
  if (!can.edit(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to edit financials.' });
  const clientId = Number(req.params.id);
  if (!db.prepare('SELECT id FROM clients WHERE id=?').get(clientId)) return res.status(404).json({ error: 'Client not found' });
  const b = req.body || {};
  if (!b.fy?.trim()) return res.status(400).json({ error: 'Financial year (e.g. 2024-25) is required' });
  const dupe = db.prepare('SELECT id FROM financials WHERE client_id=? AND fy=?').get(clientId, b.fy.trim());
  if (dupe) return res.status(409).json({ error: `${b.fy} already exists for this client` });
  const cols = FIN_FIELDS.filter((f) => b[f] !== undefined);
  const info = db.prepare(
    `INSERT INTO financials (client_id, created_at, ${cols.join(',')}) VALUES (?,?,${cols.map(() => '?').join(',')})`
  ).run(clientId, nowISO(), ...cols.map((c) => (c === 'fy' || c === 'kind' ? b[c] : (b[c] === '' ? null : b[c]))));
  res.status(201).json(db.prepare('SELECT * FROM financials WHERE id=?').get(Number(info.lastInsertRowid)));
});

app.patch('/api/financials/:id', (req, res) => {
  if (!can.edit(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to edit financials.' });
  const id = Number(req.params.id);
  if (!db.prepare('SELECT id FROM financials WHERE id=?').get(id)) return res.status(404).json({ error: 'Not found' });
  const fields = Object.keys(req.body || {}).filter((k) => FIN_FIELDS.includes(k));
  if (fields.length) {
    const setClause = fields.map((f) => `${f}=?`).join(', ');
    const values = fields.map((f) => (f === 'fy' || f === 'kind' ? req.body[f] : (req.body[f] === '' ? null : req.body[f])));
    db.prepare(`UPDATE financials SET ${setClause} WHERE id=?`).run(...values, id);
  }
  res.json(db.prepare('SELECT * FROM financials WHERE id=?').get(id));
});

app.delete('/api/financials/:id', (req, res) => {
  if (!can.edit(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to edit financials.' });
  const id = Number(req.params.id);
  db.prepare('DELETE FROM financials WHERE id=?').run(id);
  res.json({ ok: true, deleted: id });
});

// ---------- One Pager datasets (client-scoped, staff-entered) ----------
// Five small CRUD sets, all following the financials pattern: GET/POST under the client,
// PATCH/DELETE on the row, each with a strict field allowlist.
const ONE_PAGER_SETS = [
  { route: 'gst-turnover', table: 'gst_turnover', fields: ['fy', 'fiscal_month', 'amount'], order: 'fy, fiscal_month' },
  { route: 'collaterals', table: 'collaterals', fields: ['property_details', 'status', 'value_low', 'value_high'], order: 'id' },
  { route: 'trade-parties', table: 'trade_parties', fields: ['kind', 'name', 'outstanding', 'as_on'], order: 'kind, outstanding DESC' },
  { route: 'loan-obligations', table: 'loan_obligations', fields: ['bank', 'loan_type', 'amount', 'outstanding_amount', 'emi', 'start_date', 'collateral_value'], order: 'id' },
  { route: 'bureau-reports', table: 'bureau_reports', fields: ['promoter_id', 'bureau', 'score', 'dpd_lt_90', 'dpd_gt_90', 'remarks', 'report_date'], order: 'id' },
];
const TEXT_FIELDS = new Set(['fy', 'kind', 'name', 'as_on', 'property_details', 'status', 'bank', 'loan_type',
  'start_date', 'bureau', 'score', 'dpd_lt_90', 'dpd_gt_90', 'remarks', 'report_date']);
// Real date columns store NULL, never '', so "no date" is one value everywhere. (The older
// free-text date-ish fields — as_on, start_date — keep their legacy text behaviour.)
const DATE_FIELDS = new Set(['report_date']);
const opValue = (field, v) => {
  if (DATE_FIELDS.has(field)) return v == null || String(v).trim() === '' ? null : v;
  return TEXT_FIELDS.has(field) ? (v ?? null) : (v === '' || v === undefined ? null : v);
};

for (const set of ONE_PAGER_SETS) {
  app.get(`/api/clients/:id/${set.route}`, (req, res) => {
    res.json(db.prepare(`SELECT * FROM ${set.table} WHERE client_id=? ORDER BY ${set.order}`).all(Number(req.params.id)));
  });

  app.post(`/api/clients/:id/${set.route}`, (req, res) => {
    if (!can.edit(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to edit this data.' });
    const clientId = Number(req.params.id);
    if (!db.prepare('SELECT id FROM clients WHERE id=?').get(clientId)) return res.status(404).json({ error: 'Client not found' });
    const b = req.body || {};
    if (set.table === 'gst_turnover') {
      if (!b.fy?.trim()) return res.status(400).json({ error: 'Financial year (e.g. 2024-25) is required' });
      const m = Number(b.fiscal_month);
      if (!(m >= 1 && m <= 12)) return res.status(400).json({ error: 'fiscal_month must be 1 (Apr) to 12 (Mar)' });
      const dupe = db.prepare('SELECT id FROM gst_turnover WHERE client_id=? AND fy=? AND fiscal_month=?').get(clientId, b.fy.trim(), m);
      if (dupe) { // month already captured for this FY: update in place so re-entry just works
        db.prepare('UPDATE gst_turnover SET amount=? WHERE id=?').run(opValue('amount', b.amount), dupe.id);
        return res.json(db.prepare('SELECT * FROM gst_turnover WHERE id=?').get(dupe.id));
      }
    }
    if (set.table === 'trade_parties') {
      if (!['buyer', 'supplier'].includes(b.kind)) return res.status(400).json({ error: 'kind must be buyer or supplier' });
      if (!b.name?.trim()) return res.status(400).json({ error: 'Party name is required' });
    }
    if (set.table === 'bureau_reports' && !b.bureau?.trim()) return res.status(400).json({ error: 'Bureau name is required' });
    const cols = set.fields.filter((f) => b[f] !== undefined);
    const info = db.prepare(
      `INSERT INTO ${set.table} (client_id, created_at${cols.length ? ', ' + cols.join(', ') : ''})
       VALUES (?, ?${cols.map(() => ', ?').join('')})`
    ).run(clientId, nowISO(), ...cols.map((f) => opValue(f, b[f])));
    res.status(201).json(db.prepare(`SELECT * FROM ${set.table} WHERE id=?`).get(Number(info.lastInsertRowid)));
  });

  app.patch(`/api/${set.route}/:id`, (req, res) => {
    if (!can.edit(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to edit this data.' });
    const id = Number(req.params.id);
    if (!db.prepare(`SELECT id FROM ${set.table} WHERE id=?`).get(id)) return res.status(404).json({ error: 'Not found' });
    const fields = Object.keys(req.body || {}).filter((k) => set.fields.includes(k));
    if (fields.length) {
      db.prepare(`UPDATE ${set.table} SET ${fields.map((f) => `${f}=?`).join(', ')} WHERE id=?`)
        .run(...fields.map((f) => opValue(f, req.body[f])), id);
    }
    res.json(db.prepare(`SELECT * FROM ${set.table} WHERE id=?`).get(id));
  });

  app.delete(`/api/${set.route}/:id`, (req, res) => {
    if (!can.edit(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to edit this data.' });
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM ${set.table} WHERE id=?`).run(id);
    res.json({ ok: true, deleted: id });
  });
}

// One Pagers in progress: every client with any One Pager data, with per-section counts +
// when it was last touched — feeds the list on the One Pager Generator page.
app.get('/api/one-pagers', (_req, res) => {
  const rows = db.prepare(`
    SELECT c.id, c.name, c.industry, c.constitution,
           (c.business_nature IS NOT NULL AND c.business_nature != '') +
           (c.operating_account IS NOT NULL AND c.operating_account != '') +
           (c.loan_requirement IS NOT NULL AND c.loan_requirement != '') AS profile_bits,
           (SELECT COUNT(*) FROM financials f WHERE f.client_id = c.id) AS fin_years,
           (SELECT COUNT(DISTINCT fy) FROM gst_turnover g WHERE g.client_id = c.id) AS gst_fys,
           (SELECT COUNT(*) FROM collaterals x WHERE x.client_id = c.id) AS collaterals,
           (SELECT COUNT(*) FROM trade_parties t WHERE t.client_id = c.id AND t.kind = 'buyer') AS buyers,
           (SELECT COUNT(*) FROM trade_parties t WHERE t.client_id = c.id AND t.kind = 'supplier') AS suppliers,
           (SELECT COUNT(*) FROM loan_obligations l WHERE l.client_id = c.id) AS loans,
           (SELECT COUNT(*) FROM bureau_reports b WHERE b.client_id = c.id) AS bureaus,
           (SELECT MAX(created_at) FROM (
              SELECT created_at FROM gst_turnover WHERE client_id = c.id
              UNION ALL SELECT created_at FROM collaterals WHERE client_id = c.id
              UNION ALL SELECT created_at FROM trade_parties WHERE client_id = c.id
              UNION ALL SELECT created_at FROM loan_obligations WHERE client_id = c.id
              UNION ALL SELECT created_at FROM bureau_reports WHERE client_id = c.id
           )) AS last_entry_at
    FROM clients c ORDER BY c.id DESC`).all();
  res.json(rows.filter((r) =>
    r.profile_bits || r.fin_years || r.gst_fys || r.collaterals || r.buyers || r.suppliers || r.loans || r.bureaus));
});

// ---------- One Pager import (.docx in the firm's template) ----------
// Upload → parse into SUGGESTIONS (nothing written to the datasets) + keep the source file so
// staff can re-open the original document later. Apply is a separate, explicit call carrying
// the user-confirmed values — the same suggest-then-confirm rule as KYC autofill. Derived
// figures (growth %, % of Top 5, totals) are never imported; the app recomputes them.
const onePagerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const isDocx = file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      || /\.docx$/i.test(file.originalname || '');
    if (!isDocx) return cb(new Error('Upload the Word (.docx) One Pager — PDFs and scans are not supported.'));
    cb(null, true);
  },
});

app.post('/api/clients/:id/one-pager/import', (req, res) => {
  onePagerUpload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The file must be 15 MB or less.' : err.message });
    if (!can.edit(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to edit this data.' });
    const clientId = Number(req.params.id);
    if (!db.prepare('SELECT id FROM clients WHERE id=?').get(clientId)) return res.status(404).json({ error: 'Client not found' });
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    let parsed;
    try { parsed = parseOnePagerDocx(req.file.buffer); }
    catch (e) { return res.status(400).json({ error: e.message }); }
    // keep the source document — UUID name on disk, served only via the authed endpoint below
    const stored = `${randomUUID()}.docx`;
    writeFileSync(join(UPLOAD_DIR, stored), req.file.buffer);
    const info = db.prepare(`INSERT INTO one_pager_files (client_id, file_name, file_path, size, uploaded_by, uploaded_at)
      VALUES (?,?,?,?,?,?)`).run(clientId, req.file.originalname, stored, req.file.size, req.user.uid, nowISO());
    res.json({
      file: db.prepare('SELECT * FROM one_pager_files WHERE id=?').get(Number(info.lastInsertRowid)),
      parsed,
    });
  });
});

// The user-confirmed values from the review screen, written in one transaction.
// profile/promoter merge into what exists; financials replace only the FYs present in the
// import; gst upserts month-by-month; the list sections REPLACE the client's section outright
// (the UI warns before applying over existing rows).
const OP_PROFILE_FIELDS = ['name', 'constitution', 'address', 'incorp_date', 'business_nature',
  'current_banker', 'operating_account', 'loan_requirement'];
const OP_FIN_FIELDS = ['kind', 'net_sales', 'pbt', 'pat', 'depreciation', 'interest',
  'inventory', 'receivables', 'creditors', 'capital'];
const OP_LISTS = [
  { key: 'collaterals', table: 'collaterals', fields: ['property_details', 'status', 'value_low', 'value_high'], requires: 'property_details' },
  { key: 'buyers', table: 'trade_parties', fields: ['name', 'outstanding', 'as_on'], requires: 'name', kind: 'buyer' },
  { key: 'suppliers', table: 'trade_parties', fields: ['name', 'outstanding', 'as_on'], requires: 'name', kind: 'supplier' },
  { key: 'loans', table: 'loan_obligations', fields: ['bank', 'loan_type', 'amount', 'outstanding_amount', 'emi', 'start_date', 'collateral_value'], requires: 'bank' },
];
// bureaus are applied separately (below) — each imported row may name a person, which is
// matched to a promoter (created if new) and stored as bureau_reports.promoter_id.
const OP_BUREAU_FIELDS = ['bureau', 'score', 'dpd_lt_90', 'dpd_gt_90', 'remarks', 'report_date'];

app.post('/api/clients/:id/one-pager/apply', (req, res) => {
  if (!can.edit(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to edit this data.' });
  const clientId = Number(req.params.id);
  if (!db.prepare('SELECT id FROM clients WHERE id=?').get(clientId)) return res.status(404).json({ error: 'Client not found' });
  const b = req.body || {};
  const applied = {};
  const isFy = (s) => /^\d{4}-\d{2}$/.test(s);
  try {
    db.exec('BEGIN');

    if (b.profile && typeof b.profile === 'object') {
      // only non-empty values, allowlisted — a blank in the review screen never wipes a field
      const fields = OP_PROFILE_FIELDS.filter((k) => b.profile[k] != null && String(b.profile[k]).trim() !== '');
      if (fields.length) {
        db.prepare(`UPDATE clients SET ${fields.map((f) => `${f}=?`).join(', ')} WHERE id=?`)
          .run(...fields.map((f) => String(b.profile[f]).trim()), clientId);
        applied.profile = fields.length;
      }
    }

    if (b.promoter && typeof b.promoter === 'object' && String(b.promoter.name || '').trim()) {
      const name = String(b.promoter.name).trim();
      const pct = b.promoter.shareholding_pct ?? null;
      const age = b.promoter.age ?? null;
      const existing = db.prepare('SELECT id FROM promoters WHERE client_id=? AND lower(name)=lower(?)').get(clientId, name);
      if (existing) db.prepare('UPDATE promoters SET shareholding_pct=COALESCE(?, shareholding_pct), age=COALESCE(?, age) WHERE id=?').run(pct, age, existing.id);
      else db.prepare('INSERT INTO promoters (client_id, name, shareholding_pct, age) VALUES (?,?,?,?)').run(clientId, name, pct, age);
      applied.promoter = 1;
    }

    if (Array.isArray(b.financials)) {
      let n = 0;
      for (const row of b.financials) {
        const fy = String(row?.fy || '').trim();
        if (!isFy(fy)) continue;
        const cols = OP_FIN_FIELDS.filter((f) => row[f] !== undefined && row[f] !== null && row[f] !== '');
        if (!cols.length) continue;
        db.prepare('DELETE FROM financials WHERE client_id=? AND fy=?').run(clientId, fy);
        db.prepare(`INSERT INTO financials (client_id, fy, created_at, ${cols.join(', ')})
                    VALUES (?,?,?${cols.map(() => ',?').join('')})`)
          .run(clientId, fy, nowISO(), ...cols.map((f) => (f === 'kind' ? String(row[f]) : Number(row[f]))));
        n++;
      }
      if (n) applied.financials = n;
    }

    if (Array.isArray(b.gst)) {
      let n = 0;
      const up = db.prepare(`INSERT INTO gst_turnover (client_id, fy, fiscal_month, amount, created_at) VALUES (?,?,?,?,?)
        ON CONFLICT(client_id, fy, fiscal_month) DO UPDATE SET amount=excluded.amount`);
      for (const r of b.gst) {
        const fy = String(r?.fy || '').trim();
        const m = Number(r?.fiscal_month);
        const amount = r?.amount === '' || r?.amount == null ? null : Number(r.amount);
        if (!isFy(fy) || !(m >= 1 && m <= 12) || amount == null || !Number.isFinite(amount)) continue;
        up.run(clientId, fy, m, amount, nowISO());
        n++;
      }
      if (n) applied.gst = n;
    }

    for (const { key, table, fields, requires, kind } of OP_LISTS) {
      if (!Array.isArray(b[key])) continue;
      const valid = b[key].filter((r) => r && typeof r === 'object' && String(r[requires] || '').trim());
      if (!valid.length) continue; // never wipe a section without replacement rows
      if (kind) db.prepare(`DELETE FROM ${table} WHERE client_id=? AND kind=?`).run(clientId, kind);
      else db.prepare(`DELETE FROM ${table} WHERE client_id=?`).run(clientId);
      for (const row of valid) {
        const cols = fields.filter((f) => row[f] !== undefined);
        db.prepare(`INSERT INTO ${table} (client_id, created_at${kind ? ', kind' : ''}${cols.length ? ', ' + cols.join(', ') : ''})
                    VALUES (?,?${kind ? ',?' : ''}${cols.map(() => ',?').join('')})`)
          .run(clientId, nowISO(), ...(kind ? [kind] : []), ...cols.map((f) => opValue(f, row[f])));
      }
      applied[key] = valid.length;
    }

    // Bureaus: rows may name a person ("Deepak Mitra" heading above each table in the
    // firm's template) — matched to a promoter by name, created if new, linked via promoter_id.
    if (Array.isArray(b.bureaus)) {
      const valid = b.bureaus.filter((r) => r && typeof r === 'object' && String(r.bureau || '').trim());
      if (valid.length) {
        db.prepare('DELETE FROM bureau_reports WHERE client_id=?').run(clientId);
        for (const row of valid) {
          let promoterId = null;
          const person = String(row.person || '').trim();
          if (person) {
            const ex = db.prepare('SELECT id FROM promoters WHERE client_id=? AND lower(name)=lower(?)').get(clientId, person);
            promoterId = ex ? ex.id
              : Number(db.prepare('INSERT INTO promoters (client_id, name) VALUES (?,?)').run(clientId, person).lastInsertRowid);
          }
          const cols = OP_BUREAU_FIELDS.filter((f) => row[f] !== undefined);
          db.prepare(`INSERT INTO bureau_reports (client_id, promoter_id, created_at${cols.length ? ', ' + cols.join(', ') : ''})
                      VALUES (?,?,?${cols.map(() => ',?').join('')})`)
            .run(clientId, promoterId, nowISO(), ...cols.map((f) => opValue(f, row[f])));
        }
        applied.bureaus = valid.length;
      }
    }

    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: `Import failed — nothing was saved. ${e.message}` });
  }
  res.json({ ok: true, applied, client: db.prepare('SELECT * FROM clients WHERE id=?').get(clientId) });
});

// Source documents kept by the importer: list / download / remove.
app.get('/api/clients/:id/one-pager/files', (req, res) => {
  res.json(db.prepare(`SELECT f.id, f.file_name, f.size, f.uploaded_at, u.name AS uploaded_by_name
    FROM one_pager_files f LEFT JOIN users u ON u.id = f.uploaded_by
    WHERE f.client_id=? ORDER BY f.id DESC`).all(Number(req.params.id)));
});

app.get('/api/one-pager-files/:id', (req, res) => {
  const f = db.prepare('SELECT * FROM one_pager_files WHERE id=?').get(Number(req.params.id));
  if (!f) return res.status(404).json({ error: 'File not found' });
  const abs = join(UPLOAD_DIR, f.file_path);
  if (!existsSync(abs)) return res.status(404).json({ error: 'File missing on disk' });
  res.download(abs, f.file_name || 'one-pager.docx');
});

app.delete('/api/one-pager-files/:id', (req, res) => {
  if (!can.edit(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to edit this data.' });
  const f = db.prepare('SELECT * FROM one_pager_files WHERE id=?').get(Number(req.params.id));
  if (!f) return res.status(404).json({ error: 'File not found' });
  try { unlinkSync(join(UPLOAD_DIR, f.file_path)); } catch { /* already gone */ }
  db.prepare('DELETE FROM one_pager_files WHERE id=?').run(f.id);
  res.json({ ok: true, deleted: f.id });
});

// ---------- generated documents ----------
// The five staff-entered One Pager datasets (growth %, top-5 % and totals are derived client-side).
function onePagerData(clientId, finRows) {
  return {
    gst_turnover: db.prepare('SELECT * FROM gst_turnover WHERE client_id=? ORDER BY fy, fiscal_month').all(clientId),
    collaterals: db.prepare('SELECT * FROM collaterals WHERE client_id=? ORDER BY id').all(clientId),
    trade_parties: db.prepare('SELECT * FROM trade_parties WHERE client_id=? ORDER BY kind, outstanding DESC').all(clientId),
    loan_obligations: db.prepare('SELECT * FROM loan_obligations WHERE client_id=? ORDER BY id').all(clientId),
    bureau_reports: db.prepare('SELECT * FROM bureau_reports WHERE client_id=? ORDER BY id').all(clientId),
    financial_rows: finRows,
  };
}

// Standalone One Pager (no case): same payload shape as the case document, with a
// case-shaped shell so the renderer is shared. Loan requirement comes from the client field.
app.get('/api/clients/:id/document/one-pager', (req, res) => {
  const cl = db.prepare('SELECT * FROM clients WHERE id=?').get(Number(req.params.id));
  if (!cl) return res.status(404).json({ error: 'Client not found' });
  const promoters = db.prepare('SELECT * FROM promoters WHERE client_id=?').all(cl.id);
  const finRows = db.prepare('SELECT * FROM financials WHERE client_id=? ORDER BY fy').all(cl.id);
  res.json({
    type: 'one-pager',
    standalone: true,
    generated_at: nowISO(),
    generated_by: req.user.name,
    case: { id: null, code: null, client_id: cl.id, client: cl, promoters, amount_sought: null, product: null, bank: null, purpose: null },
    cma: buildCma(finRows),
    has_financials: finRows.length > 0,
    ...onePagerData(cl.id, finRows),
  });
});

// Word (.docx) export of the One Pager — so a manually-filled One Pager yields a real,
// editable Word file (imported ones already keep their source under Source documents).
// ?case=ID composes the loan-requirement line from that case, like the case document does.
app.get('/api/clients/:id/one-pager.docx', (req, res) => {
  const cl = db.prepare('SELECT * FROM clients WHERE id=?').get(Number(req.params.id));
  if (!cl) return res.status(404).json({ error: 'Client not found' });
  const promoters = db.prepare('SELECT * FROM promoters WHERE client_id=?').all(cl.id);
  const finRows = db.prepare('SELECT * FROM financials WHERE client_id=? ORDER BY fy').all(cl.id);
  const d = onePagerData(cl.id, finRows);
  let loanReq = cl.loan_requirement || null;
  const caseId = Number(req.query.case) || 0;
  if (caseId) {
    const c = db.prepare('SELECT * FROM cases WHERE id=? AND client_id=?').get(caseId, cl.id);
    if (c && (c.amount_sought != null || c.product)) {
      loanReq = [inrText(c.amount_sought), c.product, c.bank ? `proposed with ${c.bank}` : '', c.purpose ? `for ${String(c.purpose).toLowerCase()}` : '']
        .filter(Boolean).join(' · ');
    }
  }
  const buf = buildOnePagerDocx({
    client: cl, promoters, years: buildCma(finRows).years, loanReq,
    gst: d.gst_turnover, collaterals: d.collaterals, parties: d.trade_parties,
    loans: d.loan_obligations, bureaus: d.bureau_reports,
  });
  const safe = String(cl.name).replace(/[^\x20-\x7E]+/g, ' ').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'client';
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.setHeader('Content-Disposition', `attachment; filename="One Pager - ${safe}.docx"`);
  res.send(buf);
});

// Returns the structured data a document needs; the client renders + prints it.
app.get('/api/cases/:id/document/:type', (req, res) => {
  const c = fullCase(Number(req.params.id));
  if (!c) return res.status(404).json({ error: 'Case not found' });
  const finRows = db.prepare('SELECT * FROM financials WHERE client_id=? ORDER BY fy').all(c.client_id);
  const cma = buildCma(finRows);
  const type = req.params.type;
  if (!['credit-note', 'cma', 'project-report', 'document-register', 'pendency-register', 'one-pager'].includes(type)) {
    return res.status(404).json({ error: 'Unknown document type' });
  }
  const pendencies = db.prepare(`SELECT pe.*, p.name AS partner_name FROM pendencies pe
                                 JOIN partners p ON p.id=pe.partner_id WHERE pe.case_id=? ORDER BY pe.id`).all(c.id).map(fullPendency);
  // One Pager: the five staff-entered datasets (growth %, top-5 % and totals are derived client-side)
  const onePager = type !== 'one-pager' ? {} : onePagerData(c.client_id, finRows);
  res.json({
    type,
    generated_at: nowISO(),
    generated_by: req.user.name,
    case: c,
    cma,
    pendencies,
    has_financials: finRows.length > 0,
    ...onePager,
  });
});

// download every uploaded file for a case as a single .zip (built in-process, no dep).
// Files are grouped into a folder per checklist item and duplicate names are de-duped.
app.get('/api/cases/:id/documents.zip', (req, res) => {
  const c = db.prepare('SELECT id, code FROM cases WHERE id=?').get(Number(req.params.id));
  if (!c) return res.status(404).json({ error: 'Case not found' });
  const files = db.prepare(
    `SELECT df.file_name, df.file_path, df.uploaded_at, d.doc_type
       FROM document_files df JOIN documents d ON d.id = df.document_id
      WHERE df.case_id = ? ORDER BY d.id, df.id`
  ).all(c.id);
  if (!files.length) return res.status(404).json({ error: 'No documents have been uploaded for this case yet.' });

  const used = new Map();
  const entries = [];
  for (const f of files) {
    let data;
    try { data = readFileSync(join(UPLOAD_DIR, f.file_path)); } catch { continue; } // skip files missing on disk
    const folder = (f.doc_type || 'Documents').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 60) || 'Documents';
    let name = `${folder}/${f.file_name}`;
    const seen = used.get(name) || 0;
    if (seen) {
      const dot = f.file_name.lastIndexOf('.');
      const stem = dot > 0 ? f.file_name.slice(0, dot) : f.file_name;
      const ext = dot > 0 ? f.file_name.slice(dot) : '';
      name = `${folder}/${stem} (${seen})${ext}`;
    }
    used.set(`${folder}/${f.file_name}`, seen + 1);
    entries.push({ name, data, date: f.uploaded_at ? new Date(f.uploaded_at) : new Date() });
  }
  if (!entries.length) return res.status(404).json({ error: 'The uploaded files could not be found on disk.' });

  const zip = buildZip(entries);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${c.code}-documents.zip"`);
  res.setHeader('Content-Length', zip.length);
  res.end(zip);
});

// Storage indicator: size of the uploads folder + database + free disk space.
app.get('/api/storage', (req, res) => res.json(storageStats()));

// ---------- promoters ----------
const PROMOTER_FIELDS = ['name', 'pan', 'din', 'shareholding_pct', 'net_worth', 'cibil', 'guarantor', 'age'];

app.get('/api/clients/:id/promoters', (req, res) => {
  res.json(db.prepare('SELECT * FROM promoters WHERE client_id=? ORDER BY id').all(Number(req.params.id)));
});

app.post('/api/clients/:id/promoters', (req, res) => {
  if (!can.edit(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to edit promoters.' });
  const clientId = Number(req.params.id);
  if (!db.prepare('SELECT id FROM clients WHERE id=?').get(clientId)) return res.status(404).json({ error: 'Client not found' });
  const b = req.body || {};
  if (!b.name?.trim()) return res.status(400).json({ error: 'Promoter name is required' });
  const info = db.prepare(`INSERT INTO promoters (client_id,name,pan,din,shareholding_pct,net_worth,cibil,guarantor,age)
                           VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(clientId, b.name.trim(), b.pan || null, b.din || null,
         b.shareholding_pct ?? null, b.net_worth ?? null, b.cibil ?? null, b.guarantor ? 1 : 0, b.age ?? null);
  res.status(201).json(db.prepare('SELECT * FROM promoters WHERE id=?').get(Number(info.lastInsertRowid)));
});

app.patch('/api/promoters/:id', (req, res) => {
  if (!can.edit(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to edit promoters.' });
  const id = Number(req.params.id);
  if (!db.prepare('SELECT id FROM promoters WHERE id=?').get(id)) return res.status(404).json({ error: 'Promoter not found' });
  const fields = Object.keys(req.body || {}).filter((k) => PROMOTER_FIELDS.includes(k));
  if (fields.length) {
    const setClause = fields.map((f) => `${f}=?`).join(', ');
    const values = fields.map((f) => (f === 'guarantor' ? (req.body[f] ? 1 : 0) : req.body[f]));
    db.prepare(`UPDATE promoters SET ${setClause} WHERE id=?`).run(...values, id);
  }
  res.json(db.prepare('SELECT * FROM promoters WHERE id=?').get(id));
});

app.delete('/api/promoters/:id', (req, res) => {
  if (!can.edit(req.user.roles)) return res.status(403).json({ error: 'You do not have permission to edit promoters.' });
  const id = Number(req.params.id);
  if (!db.prepare('SELECT id FROM promoters WHERE id=?').get(id)) return res.status(404).json({ error: 'Promoter not found' });
  // their bureau reports stay, just no longer linked to a person
  db.prepare('UPDATE bureau_reports SET promoter_id=NULL WHERE promoter_id=?').run(id);
  db.prepare('DELETE FROM promoters WHERE id=?').run(id);
  res.json({ ok: true, deleted: id });
});

// delete a client (and all of its cases + child records)
app.delete('/api/clients/:id', (req, res) => {
  if (!can.delete(req.user.roles)) return res.status(403).json({ error: 'Only an Admin can delete clients.' });
  const id = Number(req.params.id);
  const cl = db.prepare('SELECT id FROM clients WHERE id=?').get(id);
  if (!cl) return res.status(404).json({ error: 'Client not found' });
  const caseIds = db.prepare('SELECT id FROM cases WHERE client_id=?').all(id).map((r) => r.id);
  try {
    db.exec('BEGIN');
    for (const cid of caseIds) {
      unlinkCaseFiles(cid);
      db.prepare('DELETE FROM document_files WHERE case_id=?').run(cid);
      db.prepare('DELETE FROM tasks WHERE case_id=?').run(cid);
      db.prepare('DELETE FROM queries WHERE case_id=?').run(cid);
      db.prepare('DELETE FROM upload_link_docs WHERE link_id IN (SELECT id FROM upload_links WHERE case_id=?)').run(cid);
      db.prepare('DELETE FROM upload_links WHERE case_id=?').run(cid);
      db.prepare('DELETE FROM documents WHERE case_id=?').run(cid);
      db.prepare('DELETE FROM stage_history WHERE case_id=?').run(cid);
      db.prepare('DELETE FROM notifications WHERE case_id=?').run(cid);
      deleteCasePartnerData(cid);
    }
    db.prepare('DELETE FROM cases WHERE client_id=?').run(id);
    db.prepare('DELETE FROM promoters WHERE client_id=?').run(id);
    // financials.client_id is a NOT NULL FK — clear before deleting the client.
    db.prepare('DELETE FROM financials WHERE client_id=?').run(id);
    // the five client-scoped One Pager tables are FKs too
    for (const t of ['gst_turnover', 'collaterals', 'trade_parties', 'loan_obligations', 'bureau_reports']) {
      db.prepare(`DELETE FROM ${t} WHERE client_id=?`).run(id);
    }
    // imported One Pager source .docx files: remove from disk, then the rows
    for (const f of db.prepare('SELECT file_path FROM one_pager_files WHERE client_id=?').all(id)) {
      try { unlinkSync(join(UPLOAD_DIR, f.file_path)); } catch { /* already gone */ }
    }
    db.prepare('DELETE FROM one_pager_files WHERE client_id=?').run(id);
    db.prepare('DELETE FROM clients WHERE id=?').run(id);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: 'Delete failed' });
  }
  res.json({ ok: true, deleted: id, cases_removed: caseIds.length });
});

// ---------- notifications ----------
app.get('/api/notifications', (req, res) => {
  const rows = db.prepare(`SELECT n.*, c.code AS case_code FROM notifications n
                           LEFT JOIN cases c ON c.id = n.case_id
                           WHERE n.user_id=? ORDER BY n.id DESC LIMIT 100`).all(req.user.uid);
  const unread = db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read=0').get(req.user.uid).n;
  res.json({ unread, items: rows });
});

app.patch('/api/notifications/:id', (req, res) => {
  const id = Number(req.params.id);
  const n = db.prepare('SELECT * FROM notifications WHERE id=? AND user_id=?').get(id, req.user.uid);
  if (!n) return res.status(404).json({ error: 'Not found' });
  db.prepare('UPDATE notifications SET read=? WHERE id=?').run(req.body?.read === false ? 0 : 1, id);
  res.json({ ok: true });
});

app.post('/api/notifications/read-all', (req, res) => {
  db.prepare('UPDATE notifications SET read=1 WHERE user_id=? AND read=0').run(req.user.uid);
  res.json({ ok: true });
});

// admin: trigger the engine on demand (useful for testing / after config changes)
app.post('/api/automation/run', requirePerm(can.manageUsers), (_req, res) => res.json(runAutomation()));
app.post('/api/automation/digest', requirePerm(can.manageUsers), (_req, res) => res.json(runDailyDigest()));
app.post('/api/automation/weekly', requirePerm(can.manageUsers), (_req, res) => res.json(runWeeklyDigest()));
app.get('/api/automation/status', (_req, res) => res.json({
  mail: mailMode === 'log' ? 'logged' : mailMode, // 'graph' | 'smtp' | 'logged'
  sender: mailMode === 'graph' ? process.env.GRAPH_SENDER : mailMode === 'smtp' ? process.env.SMTP_USER : null,
  app_url: process.env.APP_URL || null,
  interval_min: Number(process.env.AUTOMATION_INTERVAL_MIN || 10),
  digest_hour: Number(process.env.DIGEST_HOUR || 9),
}));

// admin: verify email delivery end-to-end (useful whenever SMTP settings change)
app.post('/api/automation/test-email', requirePerm(can.manageUsers), async (req, res) => {
  const to = req.body?.to || db.prepare('SELECT email FROM users WHERE id=?').get(req.user.uid)?.email;
  if (!to) return res.status(400).json({ error: 'No recipient address' });
  const r = await sendMail({
    to,
    subject: 'FinAxis LOS — test email ✅',
    text: `This is a test message from your FinAxis Loan Origination System.\n\nIf you're reading this in your inbox, SMTP is working and case alerts will be delivered.\n\nSent: ${nowISO()}\nApp: ${process.env.APP_URL || 'http://localhost:4000'}`,
  });
  if (!r.ok) return res.status(502).json({ error: r.reason || 'Send failed', to });
  res.json({ ok: true, to, mode: r.sent ? `sent via ${r.via === 'graph' ? 'Microsoft Graph' : 'SMTP'}` : 'written to mail.log (no email credentials configured)' });
});

// ---------- kanban ----------
app.get('/api/kanban', (_req, res) => {
  const cases = db.prepare('SELECT * FROM cases WHERE outcome IS NULL ORDER BY id DESC').all().map((c) => {
    const client = db.prepare('SELECT name FROM clients WHERE id=?').get(c.client_id);
    return { ...enrichCase(c), client_name: client?.name, rm_name: userName(c.rm_id) };
  });
  const columns = KANBAN_COLUMNS.map((col) => ({
    ...col,
    cases: cases.filter((c) => col.phases.includes(c.phase)),
  }));
  res.json(columns);
});

// ---------- dashboard ----------
app.get('/api/dashboard', (_req, res) => {
  const all = db.prepare('SELECT * FROM cases').all().map(enrichCase);
  const active = all.filter((c) => !c.outcome);
  const inSeq = (lo, hi) => active.filter((c) => c.current_stage_seq >= lo && c.current_stage_seq <= hi).length;

  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const disbursedThisMonth = all.filter((c) => c.disbursed_date && new Date(c.disbursed_date) >= monthStart);
  const disbursedAll = all.filter((c) => c.outcome === 'disbursed');

  // avg TAT for closed/disbursed
  const closed = all.filter((c) => c.closed_at);
  const avgTat = closed.length ? Math.round(closed.reduce((a, c) => a + (new Date(c.closed_at) - new Date(c.created_at)) / 86400000, 0) / closed.length) : 0;

  const leads = all.length;
  const conversion = leads ? Math.round((disbursedAll.length / leads) * 100) : 0;

  // pipeline funnel by phase (value)
  const funnel = [
    { key: 'Lead / Intake', phases: ['Intake'] },
    { key: 'Documentation', phases: ['Documentation'] },
    { key: 'Underwriting', phases: ['Underwriting', 'QC & Approval'] },
    { key: 'With Bank', phases: ['Bank Interaction'] },
    { key: 'Sanction & Docs', phases: ['Sanction & Docs'] },
    { key: 'Disbursement', phases: ['Disbursement', 'Post-Disbursement'] },
  ].map((f) => {
    const cs = active.filter((c) => f.phases.includes(c.phase));
    return { label: f.key, count: cs.length, value: cs.reduce((a, c) => a + (c.amount_sought || 0), 0) };
  });

  const groupCount = (rows, keyFn) => {
    const m = {};
    for (const r of rows) { const k = keyFn(r) || 'Unassigned'; m[k] = (m[k] || 0) + 1; }
    return Object.entries(m).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
  };
  const groupValue = (rows, keyFn) => {
    const m = {};
    for (const r of rows) { const k = keyFn(r) || 'Unassigned'; m[k] = (m[k] || 0) + (r.amount_sought || 0); }
    return Object.entries(m).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  };

  const rmName = (c) => userName(c.rm_id);
  const caName = (c) => userName(c.ca_id);
  const clientIndustry = (c) => db.prepare('SELECT industry FROM clients WHERE id=?').get(c.client_id)?.industry;

  // bank approval %
  const bankStats = {};
  for (const c of all) {
    if (!c.bank) continue;
    bankStats[c.bank] = bankStats[c.bank] || { bank: c.bank, submitted: 0, sanctioned: 0 };
    if (c.current_stage_seq >= 21) bankStats[c.bank].submitted++;
    if (c.sanction_date || c.current_stage_seq >= 28) bankStats[c.bank].sanctioned++;
  }
  const bankPerf = Object.values(bankStats).map((b) => ({ ...b, approval_pct: b.submitted ? Math.round((b.sanctioned / b.submitted) * 100) : 0 })).sort((a, b) => b.submitted - a.submitted);

  // escalations (red / delayed / approval)
  const escalations = active
    .filter((c) => ['critical', 'delayed', 'approval'].includes(c.light))
    .map((c) => ({ id: c.id, code: c.code, client_name: db.prepare('SELECT name FROM clients WHERE id=?').get(c.client_id)?.name, light: c.light, light_meta: c.light_meta, stage_name: c.stage_name, days_in_stage: c.days_in_stage, owner: rmName(c) }))
    .sort((a, b) => ({ critical: 3, approval: 2, delayed: 1 }[b.light] - { critical: 3, approval: 2, delayed: 1 }[a.light]));

  const lightCounts = {};
  for (const c of active) lightCounts[c.light] = (lightCounts[c.light] || 0) + 1;

  res.json({
    kpis: {
      total_leads: leads,
      active_cases: active.length,
      documents_pending: active.filter((c) => c.current_stage_seq >= 6 && c.current_stage_seq <= 7).length,
      cases_with_ca: inSeq(9, 17),
      cases_submitted: active.filter((c) => c.current_stage_seq >= 21).length,
      bank_query_cases: active.filter((c) => c.stage_name === 'Bank Query Received').length,
      sanction_pending: inSeq(26, 27),
      documentation_pending: inSeq(30, 33),
      disbursement_pending: inSeq(34, 35),
      disbursed_this_month: disbursedThisMonth.reduce((a, c) => a + (c.disbursed_amount || 0), 0),
      disbursed_this_month_count: disbursedThisMonth.length,
      avg_tat_days: avgTat,
      conversion_pct: conversion,
    },
    funnel,
    rm_wise: groupCount(active, rmName),
    ca_wise: groupCount(active.filter((c) => c.current_stage_seq >= 9 && c.current_stage_seq <= 17), caName),
    bank_wise: bankPerf,
    industry_wise: groupCount(active, clientIndustry),
    pipeline_value: groupValue(active, rmName),
    light_counts: lightCounts,
    escalations,
    total_pipeline_value: active.reduce((a, c) => a + (c.amount_sought || 0), 0),
  });
});

// ---------- MIS (daily / weekly / monthly) ----------
// One shape, three windows: "what happened in this period".
app.get('/api/mis/:period', (req, res) => {
  const period = req.params.period;
  const now = new Date();
  let from = new Date(now);
  if (period === 'daily') from.setHours(0, 0, 0, 0);
  else if (period === 'weekly') from = new Date(now.getTime() - 7 * 86400000);
  else if (period === 'monthly') from = new Date(now.getFullYear(), now.getMonth(), 1);
  else return res.status(400).json({ error: 'period must be daily, weekly or monthly' });
  const fromISO = from.toISOString();
  const since = (d) => !!d && d >= fromISO;

  const clientOf = (id) => db.prepare('SELECT name, industry FROM clients WHERE id=?').get(id);
  const all = db.prepare('SELECT * FROM cases').all().map((c) => {
    const e = enrichCase(c);
    const cl = clientOf(c.client_id);
    return { ...e, client_name: cl?.name, industry: cl?.industry, rm_name: userName(c.rm_id) };
  });
  const active = all.filter((c) => !c.outcome);

  const newLeads = all.filter((c) => since(c.created_at));
  const sanctioned = all.filter((c) => since(c.sanction_date));
  const disbursed = all.filter((c) => since(c.disbursed_date));
  const closed = all.filter((c) => since(c.closed_at));

  const moves = db.prepare(`SELECT sh.*, c.code, c.client_id FROM stage_history sh
                            JOIN cases c ON c.id = sh.case_id
                            WHERE sh.created_at >= ? ORDER BY sh.id DESC`).all(fromISO)
    .map((m) => ({
      when: m.created_at, code: m.code, client_name: clientOf(m.client_id)?.name,
      from_stage: m.from_seq ? stageBySeq[m.from_seq]?.name : 'Lead',
      to_stage: stageBySeq[m.to_seq]?.name, by: userName(m.moved_by) || 'System',
      to_seq: m.to_seq,
    }));

  const breached = active.filter((c) => c.light === 'critical' || c.light === 'delayed');
  const openQueries = db.prepare("SELECT COUNT(*) n FROM queries WHERE status != 'resolved'").get().n;

  res.json({
    period,
    from: fromISO,
    to: now.toISOString(),
    kpis: {
      new_leads: newLeads.length,
      stage_moves: moves.length,
      submitted: moves.filter((m) => m.to_seq === 21).length,
      sanctioned: sanctioned.length,
      sanctioned_value: sanctioned.reduce((a, c) => a + (c.sanctioned_amount || 0), 0),
      disbursed: disbursed.length,
      disbursed_value: disbursed.reduce((a, c) => a + (c.disbursed_amount || 0), 0),
      fees_received: all.reduce((a, c) => a + (c.fee_received || 0), 0),
      closed: closed.length,
      active_cases: active.length,
      breached: breached.length,
      open_queries: openQueries,
    },
    new_leads: newLeads.map((c) => ({ id: c.id, code: c.code, client_name: c.client_name, amount: c.amount_sought, rm: c.rm_name, created: c.created_at })),
    disbursed: disbursed.map((c) => ({ id: c.id, code: c.code, client_name: c.client_name, amount: c.disbursed_amount, bank: c.bank, rm: c.rm_name, on: c.disbursed_date })),
    breached: breached.map((c) => ({ id: c.id, code: c.code, client_name: c.client_name, stage: c.stage_name, days: c.days_in_stage, light: c.light, rm: c.rm_name })),
    moves: moves.slice(0, 60),
  });
});

// ---------- reports ----------
app.get('/api/reports/:type', (req, res) => {
  const all = db.prepare('SELECT * FROM cases').all().map(enrichCase);
  const withNames = all.map((c) => ({ ...c, client_name: db.prepare('SELECT name, industry FROM clients WHERE id=?').get(c.client_id)?.name, industry: db.prepare('SELECT industry FROM clients WHERE id=?').get(c.client_id)?.industry, rm_name: userName(c.rm_id), ca_name: userName(c.ca_id) }));

  switch (req.params.type) {
    case 'rm-performance': {
      const map = {};
      for (const c of withNames) {
        const k = c.rm_name || 'Unassigned';
        map[k] = map[k] || { rm: k, cases: 0, disbursed: 0, value: 0, active: 0 };
        map[k].cases++; map[k].value += c.amount_sought || 0;
        if (c.outcome === 'disbursed') map[k].disbursed++;
        if (!c.outcome) map[k].active++;
      }
      return res.json(Object.values(map).map((r) => ({ ...r, conversion_pct: r.cases ? Math.round((r.disbursed / r.cases) * 100) : 0 })).sort((a, b) => b.value - a.value));
    }
    case 'ca-productivity': {
      const map = {};
      for (const c of withNames) {
        if (!c.ca_name) continue;
        map[c.ca_name] = map[c.ca_name] || { ca: c.ca_name, cases: 0, in_underwriting: 0, completed: 0 };
        map[c.ca_name].cases++;
        if (c.current_stage_seq >= 9 && c.current_stage_seq <= 17) map[c.ca_name].in_underwriting++;
        if (c.current_stage_seq > 17) map[c.ca_name].completed++;
      }
      return res.json(Object.values(map).sort((a, b) => b.cases - a.cases));
    }
    case 'bank-performance': {
      const map = {};
      for (const c of withNames) {
        if (!c.bank) continue;
        map[c.bank] = map[c.bank] || { bank: c.bank, submitted: 0, sanctioned: 0, disbursed: 0, value: 0 };
        if (c.current_stage_seq >= 21) map[c.bank].submitted++;
        if (c.sanction_date || c.current_stage_seq >= 28) map[c.bank].sanctioned++;
        if (c.outcome === 'disbursed') map[c.bank].disbursed++;
        map[c.bank].value += c.amount_sought || 0;
      }
      return res.json(Object.values(map).map((b) => ({ ...b, approval_pct: b.submitted ? Math.round((b.sanctioned / b.submitted) * 100) : 0 })).sort((a, b) => b.submitted - a.submitted));
    }
    case 'aging': {
      return res.json(withNames.filter((c) => !c.outcome).map((c) => ({ code: c.code, client_name: c.client_name, stage_name: c.stage_name, days_in_stage: c.days_in_stage, age_days: c.age_days, light: c.light, rm_name: c.rm_name })).sort((a, b) => b.days_in_stage - a.days_in_stage));
    }
    case 'pending-documents': {
      const rows = [];
      for (const c of withNames.filter((c) => !c.outcome)) {
        const pending = db.prepare("SELECT doc_type FROM documents WHERE case_id=? AND status='pending'").all(c.id);
        if (pending.length) rows.push({ code: c.code, client_name: c.client_name, rm_name: c.rm_name, pending_count: pending.length, missing: pending.map((d) => d.doc_type).join(', '), stage_name: c.stage_name });
      }
      return res.json(rows.sort((a, b) => b.pending_count - a.pending_count));
    }
    case 'revenue': {
      // Professional fees billed vs collected. Rejected cases are excluded —
      // they generate no revenue and would only pad the report.
      return res.json(withNames
        .filter((c) => c.outcome !== 'rejected')
        .map((c) => ({
          code: c.code,
          client_name: c.client_name,
          rm_name: c.rm_name,
          bank: c.bank || '—',
          stage_name: c.stage_name,
          disbursed_amount: c.disbursed_amount || 0,
          fee_amount: c.fee_amount || 0,
          fee_received: c.fee_received || 0,
          outstanding: Math.max(0, (c.fee_amount || 0) - (c.fee_received || 0)),
          fee_status: c.fee_status || 'Pending',
          disbursed_date: c.disbursed_date ? c.disbursed_date.slice(0, 10) : '—',
        }))
        .sort((a, b) => b.outstanding - a.outstanding || b.fee_amount - a.fee_amount));
    }
    case 'conversion-funnel': {
      const total = all.length;
      const stageCount = (min) => all.filter((c) => c.current_stage_seq >= min || c.outcome === 'disbursed').length;
      return res.json([
        { stage: 'Leads', count: total },
        { stage: 'Eligibility Passed', count: all.filter((c) => c.current_stage_seq >= 6 || c.outcome === 'disbursed').length },
        { stage: 'Underwriting', count: all.filter((c) => c.current_stage_seq >= 9 || c.outcome === 'disbursed').length },
        { stage: 'Submitted', count: all.filter((c) => c.current_stage_seq >= 21 || c.outcome === 'disbursed').length },
        { stage: 'Sanctioned', count: all.filter((c) => c.sanction_date || c.current_stage_seq >= 28 || c.outcome === 'disbursed').length },
        { stage: 'Disbursed', count: all.filter((c) => c.outcome === 'disbursed').length },
      ]);
    }
    case 'tat': {
      // avg days per phase from stage_history
      const phaseDays = {};
      const phaseCount = {};
      for (const c of all) {
        const hist = db.prepare('SELECT * FROM stage_history WHERE case_id=? ORDER BY id').all(c.id);
        for (let i = 1; i < hist.length; i++) {
          const st = stageBySeq[hist[i].to_seq];
          if (!st) continue;
          const d = (new Date(hist[i].created_at) - new Date(hist[i - 1].created_at)) / 86400000;
          if (d < 0 || d > 60) continue;
          phaseDays[st.phase] = (phaseDays[st.phase] || 0) + d;
          phaseCount[st.phase] = (phaseCount[st.phase] || 0) + 1;
        }
      }
      return res.json(PHASES.map((p) => ({ phase: p, avg_days: phaseCount[p] ? +(phaseDays[p] / phaseCount[p]).toFixed(1) : 0 })));
    }
    default:
      return res.status(404).json({ error: 'Unknown report' });
  }
});

// SPA fallback: any non-API route serves index.html so client-side routing works.
if (SERVE_CLIENT) {
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(join(CLIENT_DIST, 'index.html')));
}

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`WC Loan server running on http://localhost:${PORT}`);
  console.log(SERVE_CLIENT ? '→ Serving built frontend (production mode)' : '→ API only (run the client with Vite in dev)');
  console.log('→ ' + rateLimitSummary());
  startAutomation();
});

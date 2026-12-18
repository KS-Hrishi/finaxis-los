import './config.js';   // load server/.env here, so the CLI scripts resolve DATA_DIR the same way the server does
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdirSync, accessSync, constants, readdirSync, statSync, statfsSync } from 'node:fs';
import { STAGES } from './stages.js';   // pure data module — the source of truth for the 39 stages

const __dirname = dirname(fileURLToPath(import.meta.url));

// Everything persistent (the database AND the uploaded files) lives under one root, so it can
// be moved out of the code folder by setting DATA_DIR in server/.env — deployment then copies
// code only. Keep it on a LOCAL disk: SQLite over SMB or inside a synced folder (OneDrive)
// corrupts WAL databases. A NAS is a backup target, never this path.
export const DATA_DIR = (process.env.DATA_DIR || '').trim() || join(__dirname, '..', 'data');
export const UPLOAD_DIR = join(DATA_DIR, 'uploads');

// Fail loudly rather than half-work: a server that starts with an unwritable data folder
// looks fine until the first upload, and an empty one looks like the documents are gone.
try {
  mkdirSync(UPLOAD_DIR, { recursive: true });   // also creates DATA_DIR
  accessSync(UPLOAD_DIR, constants.W_OK);
} catch (e) {
  console.error(`FATAL: the data folder is not writable: ${DATA_DIR}`);
  console.error(`  ${e.message}`);
  console.error('  Fix DATA_DIR in server/.env (or remove it to use server/data) and start again.');
  process.exit(1);
}

export const DB_PATH = join(DATA_DIR, 'app.db');

// How much space the data is using, and how much is left on its volume. Shared by
// GET /api/storage and the automation low-disk alert so both report the same numbers.
export const storageStats = () => {
  let files = 0, uploadBytes = 0;
  try {
    for (const f of readdirSync(UPLOAD_DIR)) {
      try { const st = statSync(join(UPLOAD_DIR, f)); if (st.isFile()) { files++; uploadBytes += st.size; } } catch { /* skip */ }
    }
  } catch { /* uploads dir missing */ }

  let dbBytes = 0;
  for (const suffix of ['', '-wal', '-shm']) {   // include WAL sidecar files
    try { dbBytes += statSync(DB_PATH + suffix).size; } catch { /* not present */ }
  }

  let disk = null;
  try { const s = statfsSync(UPLOAD_DIR); disk = { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { /* statfs unsupported */ }

  return { uploads: { files, bytes: uploadBytes }, database: { bytes: dbBytes }, disk };
};
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,          -- Ops, RM, CA, CreditAnalyst, CreditManager, CreditHead, Legal, RelationshipManager, SalesHead, BusinessHead, CEO
  department TEXT,
  email TEXT,
  password_hash TEXT,
  active INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS stages (
  seq INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  phase TEXT NOT NULL,
  owner_role TEXT NOT NULL,
  sla_hours INTEGER NOT NULL,
  wait TEXT NOT NULL DEFAULT 'none',
  approval INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  constitution TEXT,
  industry TEXT,
  incorp_date TEXT,
  vintage_years REAL,
  pan TEXT,
  gstin TEXT,
  udyam TEXT,
  address TEXT,
  contact_person TEXT,
  email TEXT,
  mobile TEXT,
  -- financials snapshot
  turnover REAL,
  ebitda REAL,
  ebitda_margin REAL,
  net_worth REAL,
  current_ratio REAL,
  tol_tnw REAL,
  dscr REAL,
  wc_gap REAL,
  mpbf REAL,
  drawing_power REAL,
  -- banking
  gst_status TEXT,
  itr_status TEXT,
  credit_rating TEXT,
  commercial_cibil TEXT,
  promoter_cibil INTEGER,
  banking_vintage REAL,
  existing_cc_od REAL,
  cc_od_utilization REAL,
  current_banker TEXT,
  existing_exposure REAL,
  security_available TEXT,
  collateral_details TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS promoters (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  name TEXT,
  pan TEXT,
  din TEXT,
  shareholding_pct REAL,
  net_worth REAL,
  cibil INTEGER,
  guarantor INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS cases (
  id INTEGER PRIMARY KEY,
  code TEXT UNIQUE,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  product TEXT,               -- CC / OD / WCDL / LC / BG
  amount_sought REAL,
  fund_based REAL,
  non_fund_based REAL,
  purpose TEXT,
  urgency TEXT,               -- Standard / Priority / Critical
  source TEXT,
  rm_id INTEGER REFERENCES users(id),
  ca_id INTEGER REFERENCES users(id),
  credit_mgr_id INTEGER REFERENCES users(id),
  bank TEXT,
  current_stage_seq INTEGER NOT NULL DEFAULT 1 REFERENCES stages(seq),
  stage_entered_at TEXT,
  sla_due TEXT,
  approval_pending INTEGER DEFAULT 0,
  risk_grade TEXT,
  sanctioned_amount REAL,
  sanction_date TEXT,
  disbursed_amount REAL,
  disbursed_date TEXT,
  fee_status TEXT,
  outcome TEXT,              -- NULL (active) / 'disbursed' / 'rejected'
  next_action TEXT,
  remarks TEXT,
  created_at TEXT,
  closed_at TEXT
);

CREATE TABLE IF NOT EXISTS stage_history (
  id INTEGER PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  from_seq INTEGER,
  to_seq INTEGER,
  moved_by INTEGER REFERENCES users(id),
  note TEXT,
  sla_met INTEGER,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  doc_type TEXT NOT NULL,
  mandatory INTEGER DEFAULT 1,
  status TEXT DEFAULT 'pending',   -- pending / received / verified / waived
  received_at TEXT,
  -- legacy single-file columns (kept for migration; new files live in document_files)
  file_name TEXT,
  file_path TEXT,
  file_size INTEGER,
  mime_type TEXT,
  uploaded_by INTEGER REFERENCES users(id),
  uploaded_at TEXT
);

-- One checklist row (documents) can now hold MANY files (e.g. 12 months of bank
-- statements). Each uploaded file is one row here, linked to its checklist item.
CREATE TABLE IF NOT EXISTS document_files (
  id INTEGER PRIMARY KEY,
  document_id INTEGER NOT NULL REFERENCES documents(id),
  case_id INTEGER NOT NULL REFERENCES cases(id),
  file_name TEXT NOT NULL,       -- original filename as uploaded
  file_path TEXT NOT NULL,       -- stored name on disk (relative to uploads/)
  file_size INTEGER,
  mime_type TEXT,
  uploaded_by INTEGER REFERENCES users(id),
  uploaded_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_docfiles_document ON document_files(document_id);

CREATE TABLE IF NOT EXISTS queries (
  id INTEGER PRIMARY KEY,
  code TEXT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  type TEXT,               -- Client / Internal / Bank
  category TEXT,
  description TEXT,
  raised_by TEXT,
  responsible_id INTEGER REFERENCES users(id),
  priority TEXT,
  expected_resolution TEXT,
  status TEXT DEFAULT 'open',   -- open / in_progress / resolved
  resolution_notes TEXT,
  created_at TEXT,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  stage_seq INTEGER,
  title TEXT NOT NULL,
  owner_id INTEGER REFERENCES users(id),
  done INTEGER DEFAULT 0,
  created_at TEXT
);

-- Multi-year financials, one row per financial year per client.
-- This is what a real CMA is built from: 2 years actual + current estimate + projections.
-- kind = actual | estimate | projection.
CREATE TABLE IF NOT EXISTS financials (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  fy TEXT NOT NULL,               -- e.g. "2024-25"
  kind TEXT NOT NULL DEFAULT 'actual',
  -- P&L
  net_sales REAL, other_income REAL, cogs REAL, operating_expenses REAL,
  depreciation REAL, interest REAL, pbt REAL, tax REAL, pat REAL,
  -- Current assets
  inventory REAL, receivables REAL, cash_bank REAL, other_current_assets REAL,
  -- Current liabilities
  creditors REAL, bank_borrowings REAL, other_current_liabilities REAL,
  -- Balance sheet
  net_worth REAL, term_liabilities REAL, fixed_assets REAL, other_non_current_assets REAL,
  created_at TEXT,
  UNIQUE(client_id, fy)
);
CREATE INDEX IF NOT EXISTS idx_financials_client ON financials(client_id);

-- In-app alerts raised by the automation engine.
-- dedupe_key + created_at are used to avoid re-raising the same alert every run.
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  case_id INTEGER REFERENCES cases(id),
  type TEXT NOT NULL,          -- sla_breach / escalation / approval_pending / docs_missing / query_overdue / idle_case / digest
  severity TEXT DEFAULT 'info',-- info / warning / critical
  title TEXT NOT NULL,
  body TEXT,
  dedupe_key TEXT,
  emailed INTEGER DEFAULT 0,
  read INTEGER DEFAULT 0,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read);
CREATE INDEX IF NOT EXISTS idx_notif_dedupe ON notifications(dedupe_key, created_at);

-- ===== Connectors (who sourced the case) =====
-- The individual agent or channel a case came in through, identified by the firm's
-- own code (AT001..., FIN01 = sourced in-house). Recorded on the case for reporting.
--
-- NOT the same thing as the partners table below: a connector is a sourcing credit,
-- carries no login, and grants no visibility of anything. Keep them separate - giving
-- a connector portal access has to stay a deliberate, separate act.
CREATE TABLE IF NOT EXISTS connectors (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  active INTEGER DEFAULT 1,
  created_at TEXT
);

-- ===== Connector partners (e.g. Growth Financial Services) =====
-- External firms that route cases to banks. They log in with a Partner role and
-- can ONLY see pendencies for cases explicitly shared with them.
CREATE TABLE IF NOT EXISTS partners (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  active INTEGER DEFAULT 1,
  created_at TEXT
);

-- A case shared with a partner. This link is the visibility gate: a partner user
-- can only reach cases (and raise pendencies) that appear here.
CREATE TABLE IF NOT EXISTS case_partners (
  id INTEGER PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  partner_id INTEGER NOT NULL REFERENCES partners(id),
  shared_by INTEGER REFERENCES users(id),
  shared_at TEXT,
  UNIQUE(case_id, partner_id)
);

-- A document pendency: a partner asks FinAxis for specific documents on a case.
CREATE TABLE IF NOT EXISTS pendencies (
  id INTEGER PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  partner_id INTEGER NOT NULL REFERENCES partners(id),
  title TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'open',   -- open / submitted / accepted / rejected
  raised_by INTEGER REFERENCES users(id),
  reject_reason TEXT,
  raised_at TEXT,
  updated_at TEXT,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_pendencies_case ON pendencies(case_id);
CREATE INDEX IF NOT EXISTS idx_pendencies_partner ON pendencies(partner_id);

-- Files FinAxis staff upload to fulfil a pendency (same on-disk storage as document_files).
CREATE TABLE IF NOT EXISTS pendency_files (
  id INTEGER PRIMARY KEY,
  pendency_id INTEGER NOT NULL REFERENCES pendencies(id),
  case_id INTEGER NOT NULL REFERENCES cases(id),
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  file_size INTEGER,
  mime_type TEXT,
  superseded INTEGER DEFAULT 0,   -- 1 once a later re-upload replaces it (kept for audit)
  uploaded_by INTEGER REFERENCES users(id),
  uploaded_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_pendfiles_pendency ON pendency_files(pendency_id);

-- Timeline of what happened to each pendency (raised / uploaded / rejected / accepted).
-- The reject reason lives here so the "why" survives even after a re-upload.
CREATE TABLE IF NOT EXISTS pendency_events (
  id INTEGER PRIMARY KEY,
  pendency_id INTEGER NOT NULL REFERENCES pendencies(id),
  case_id INTEGER,
  type TEXT NOT NULL,           -- raised / uploaded / rejected / accepted
  note TEXT,                    -- reject reason, or a short detail
  actor TEXT,                   -- display name of who did it
  actor_side TEXT,              -- 'partner' | 'staff'
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_pendevents_pendency ON pendency_events(pendency_id);

-- Data Sharing Agreement acceptances. One firm accepts once per DSA version (the first
-- user to log in accepts on the firm's behalf). Rows are kept forever for audit — a new
-- row is written each time the firm accepts a (new) version.
CREATE TABLE IF NOT EXISTS partner_agreements (
  id INTEGER PRIMARY KEY,
  partner_id INTEGER NOT NULL REFERENCES partners(id),
  version TEXT NOT NULL,
  accepted_by INTEGER REFERENCES users(id),
  accepted_by_name TEXT,
  accepted_ip TEXT,
  accepted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_partner_agreements ON partner_agreements(partner_id, version);

-- Auto-sort document intake: files staged on disk (UUID name in uploads/) while the user
-- reviews the suggested document type, before being committed into documents/document_files.
-- A row is deleted when its file is filed (moved to a document) or the batch is cancelled.
CREATE TABLE IF NOT EXISTS document_staging (
  id INTEGER PRIMARY KEY,
  batch_id TEXT NOT NULL,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  file_name TEXT NOT NULL,          -- original filename as uploaded
  file_path TEXT NOT NULL,          -- stored UUID name on disk (relative to uploads/)
  file_size INTEGER,
  mime_type TEXT,
  source TEXT,                      -- 'upload' | 'zip:<archive name>'
  suggested_canonical TEXT,         -- classifier type key, e.g. GST_RETURNS
  suggested_doc_type TEXT,          -- the checklist folder it maps to
  confidence REAL,
  signals TEXT,                     -- JSON array of matched signals (explainability)
  readable INTEGER DEFAULT 1,       -- 0 = could not be read (OCR failed / office doc)
  reason TEXT,                      -- 'ocr_pending' | 'image' | 'office' | 'unreadable' | NULL
  uploaded_by INTEGER REFERENCES users(id),
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_doc_staging_batch ON document_staging(batch_id);

-- A no-login upload link a staff member generates for a client. The random token is the
-- credential; the client opens it and uploads documents straight into the case checklist.
-- Re-validated against the DB on every request, so revoke/expiry bite immediately.
CREATE TABLE IF NOT EXISTS upload_links (
  id INTEGER PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  note TEXT,                        -- optional label (e.g. who it was sent to)
  created_by INTEGER REFERENCES users(id),
  created_at TEXT,
  expires_at TEXT,
  revoked_at TEXT,                  -- set when a staff member revokes it
  last_used_at TEXT,
  upload_count INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_upload_links_case ON upload_links(case_id);

-- Which checklist rows a given link requests from the client (the "pendencies").
CREATE TABLE IF NOT EXISTS upload_link_docs (
  id INTEGER PRIMARY KEY,
  link_id INTEGER NOT NULL REFERENCES upload_links(id),
  document_id INTEGER NOT NULL REFERENCES documents(id)
);
CREATE INDEX IF NOT EXISTS idx_upload_link_docs ON upload_link_docs(link_id);

-- ===== One Pager (lender-facing borrower brief) =====
-- All client-scoped, staff-entered datasets that the generated One Pager document
-- renders. Everything else the One Pager needs comes from clients/promoters/cases/financials.

-- Month-wise GSTR-3B turnover. fiscal_month: 1 = April ... 12 = March.
CREATE TABLE IF NOT EXISTS gst_turnover (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  fy TEXT NOT NULL,                 -- e.g. "2024-25"
  fiscal_month INTEGER NOT NULL,    -- 1=Apr ... 12=Mar
  amount REAL,
  created_at TEXT,
  UNIQUE(client_id, fy, fiscal_month)
);
CREATE INDEX IF NOT EXISTS idx_gst_turnover_client ON gst_turnover(client_id);

-- Collateral offered. A market-value range renders "low - high"; a single value when only low is set.
CREATE TABLE IF NOT EXISTS collaterals (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  property_details TEXT,
  status TEXT,                      -- e.g. Self-occupied / Rented / Vacant
  value_low REAL,
  value_high REAL,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_collaterals_client ON collaterals(client_id);

-- Top buyers and suppliers. kind = buyer | supplier; the document shows the top 5 by outstanding.
CREATE TABLE IF NOT EXISTS trade_parties (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  kind TEXT NOT NULL,               -- buyer | supplier
  name TEXT NOT NULL,
  outstanding REAL,
  as_on TEXT,                       -- the "as on" date for the outstanding figure
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_trade_parties_client ON trade_parties(client_id);

-- Existing loan obligations across banks/NBFCs.
CREATE TABLE IF NOT EXISTS loan_obligations (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  bank TEXT,
  loan_type TEXT,                   -- e.g. CC / Term Loan / LAP
  amount REAL,                      -- sanctioned loan amount
  outstanding_amount REAL,          -- current outstanding
  emi REAL,
  start_date TEXT,
  collateral_value REAL,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_loan_obligations_client ON loan_obligations(client_id);

-- Credit bureau summary. bureau = CIBIL | CRIF | Experian | Equifax.
-- One row per bureau PER PERSON: promoter_id links the report to a promoter/proprietor
-- (plain INTEGER, nulled when the promoter is deleted; NULL = not linked to a person).
CREATE TABLE IF NOT EXISTS bureau_reports (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  promoter_id INTEGER,
  bureau TEXT NOT NULL,
  score TEXT,
  dpd_lt_90 TEXT,                   -- accounts/remarks with DPD under 90 days
  dpd_gt_90 TEXT,                   -- accounts/remarks with DPD 90+ days
  remarks TEXT,
  report_date TEXT,                 -- when the report was pulled from the bureau (the "as on"
                                    -- date the bank reads); created_at is when it was keyed in
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_bureau_reports_client ON bureau_reports(client_id);

-- Source .docx files uploaded to the One Pager importer. Kept (UUID name in uploads/) so
-- staff can re-open the original document the data was imported from.
CREATE TABLE IF NOT EXISTS one_pager_files (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  file_name TEXT NOT NULL,            -- original name, for display/download
  file_path TEXT NOT NULL,            -- generated name on disk under uploads/
  size INTEGER,
  uploaded_by INTEGER REFERENCES users(id),
  uploaded_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_one_pager_files_client ON one_pager_files(client_id);
`;

export function initSchema() {
  db.exec(SCHEMA);
  // --- migrations: add columns to databases created before they existed ---
  const addColumn = (table, column, ddl) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl};`);
  };
  addColumn('users', 'password_hash', 'password_hash TEXT');
  // People wear several hats in a small firm, so a user holds MANY roles.
  // Stored as a CSV (e.g. "CEO,CreditHead,RM"); `role` keeps the primary one for display.
  addColumn('users', 'roles', 'roles TEXT');
  db.exec("UPDATE users SET roles = role WHERE roles IS NULL OR roles = '';");
  // Set when an admin issues/resets a password: the user must choose their own
  // before they can use the app. Cleared once they change it themselves.
  addColumn('users', 'must_change_password', 'must_change_password INTEGER DEFAULT 0');
  // how far up the escalation ladder a breached case has already been pushed (0-3)
  addColumn('cases', 'escalation_level', 'escalation_level INTEGER DEFAULT 0');
  // professional fees — `fee_status` already existed but carried no money
  addColumn('cases', 'fee_amount', 'fee_amount REAL');     // total fee agreed with the client
  addColumn('cases', 'fee_received', 'fee_received REAL'); // how much has actually been collected
  addColumn('documents', 'file_name', 'file_name TEXT');
  addColumn('documents', 'file_path', 'file_path TEXT');
  addColumn('documents', 'file_size', 'file_size INTEGER');
  addColumn('documents', 'mime_type', 'mime_type TEXT');
  addColumn('documents', 'uploaded_by', 'uploaded_by INTEGER');
  addColumn('documents', 'uploaded_at', 'uploaded_at TEXT');

  // A Partner-role user (external connector) belongs to exactly one partner org.
  addColumn('users', 'partner_id', 'partner_id INTEGER');
  // A rejected file is kept but flagged once a corrected version is re-uploaded.
  addColumn('pendency_files', 'superseded', 'superseded INTEGER DEFAULT 0');
  // Optional partner-set "needed by" deadline that drives the pendency SLA light.
  addColumn('pendencies', 'due_date', 'due_date TEXT');
  // Marks a file uploaded by a client through a no-login upload link (NULL = staff upload).
  // Lets the client portal show only the client's own files, scoped to their link.
  addColumn('document_files', 'upload_link_id', 'upload_link_id INTEGER');
  // One Pager: the long nature-of-business paragraph (industry stays the short tag)
  // and the operating bank account particulars line.
  addColumn('clients', 'business_nature', 'business_nature TEXT');
  addColumn('clients', 'operating_account', 'operating_account TEXT');
  // Standalone One Pager (no case yet): the loan-requirement line the case would normally provide.
  addColumn('clients', 'loan_requirement', 'loan_requirement TEXT');
  // One Pager Brief Profile prints the proprietor/promoter line with age, per the sample
  // ("Mrs. ... (100% ownership), aged 56 years").
  addColumn('promoters', 'age', 'age INTEGER');
  // One Pager loan obligations: current outstanding, alongside the sanctioned amount.
  addColumn('loan_obligations', 'outstanding_amount', 'outstanding_amount REAL');
  // One Pager credit bureau: a report belongs to a promoter/proprietor — the document
  // prints one bureau table per person, like the firm's template.
  addColumn('bureau_reports', 'promoter_id', 'promoter_id INTEGER');
  // The date the report was pulled from the bureau. Distinct from created_at (when staff
  // keyed it in): the bank judges a bureau report by how recent the PULL is.
  addColumn('bureau_reports', 'report_date', 'report_date TEXT');
  // Mirror the 39 stage definitions from stages.js into the stages table.
  //
  // Nothing READS this table — the app takes stage definitions from stages.js at runtime.
  // It exists only so `cases.current_stage_seq REFERENCES stages(seq)` can be satisfied.
  // Until now only seed.js filled it, which meant a brand-new database had zero stage rows
  // and every "create case" failed with `FOREIGN KEY constraint failed` (HTTP 500). The only
  // way to get a working app was `npm run seed`, which wipes everything — useless on a
  // database with real cases in it. Doing it here makes a fresh clone work straight away.
  //
  // Upsert, never INSERT OR REPLACE: replace would DELETE the row first, and live cases
  // reference it. ON CONFLICT ... DO UPDATE touches no foreign key.
  const insStage = db.prepare(`INSERT INTO stages (seq,name,phase,owner_role,sla_hours,wait,approval)
                               VALUES (?,?,?,?,?,?,?)
                               ON CONFLICT(seq) DO UPDATE SET
                                 name=excluded.name, phase=excluded.phase, owner_role=excluded.owner_role,
                                 sla_hours=excluded.sla_hours, wait=excluded.wait, approval=excluded.approval`);
  for (const s of STAGES) insStage.run(s.seq, s.name, s.phase, s.ownerRole, s.slaHours, s.wait, s.approval ? 1 : 0);

  // One Pager Key Financial Profile: the proprietor's / partners' / share capital for the year.
  // Its own column rather than net_worth - for a company the two differ (reserves), and the
  // CMA's TOL/TNW ratio must not change because someone filled in a One Pager figure.
  addColumn('financials', 'capital', 'capital REAL');

  // Which connector sourced the case. Plain INTEGER (like bureau_reports.promoter_id):
  // optional, and deleting a connector must never take a case with it.
  addColumn('cases', 'connector_id', 'connector_id INTEGER');

  // The firm's connector codes, as supplied Dec 2026 - a ONE-TIME starting list. It seeds
  // only while the table is empty: the list is managed in the app now (Administration →
  // Connectors), so re-seeding on every boot would resurrect a connector an Admin deleted
  // or re-coded. Add new connectors in the app, not here.
  const CONNECTORS = [
    ['AT001', 'OM/Siddhesh'], ['AT002', 'Rajiv Tiwari'], ['AT003', 'JagdishSingh Bhati'],
    ['AT004', 'Manish Pandey'], ['AT005', 'OM'], ['AT006', 'OM/Ashish'],
    ['AT007', 'Sidhu Yadav'], ['AT008', 'Dhaval'], ['AT009', 'Satyaprakash D'],
    ['AT010', 'Sambhu'], ['AT011', 'Amit Mishra'], ['AT012', 'Mayank'],
    ['AT013', 'Shrijit Debnath'], ['AT014', 'Deepak Choudhary'], ['AT015', 'Abhijeet Deshpande'],
    ['AT016', 'Ulas'], ['AT017', 'Shetty'], ['AT018', 'Shrikant'],
    ['AT019', 'Shefali'], ['AT020', 'Sabresh/Vibrant'], ['AT021', 'Dharmendra Mourya'],
    ['AT022', 'sandip/ulas'], ['AT023', 'Rahul Tiwari'], ['FIN01', 'FinAxis'],
  ];
  const insConnector = db.prepare(`INSERT INTO connectors (code,name,active,created_at) VALUES (?,?,1,?)
                                   ON CONFLICT(code) DO NOTHING`);
  if (db.prepare('SELECT COUNT(*) n FROM connectors').get().n === 0) {
    for (const [code, name] of CONNECTORS) insConnector.run(code, name, new Date().toISOString());
  }

  // Seed the first connector partner so the "Share with partner" picker has something.
  const hasGrowth = db.prepare('SELECT id FROM partners WHERE name = ?').get('Growth Financial Services');
  if (!hasGrowth) db.prepare('INSERT INTO partners (name, active, created_at) VALUES (?, 1, ?)').run('Growth Financial Services', new Date().toISOString());

  // Migrate any existing single attachment into the new one-to-many table.
  // Idempotent: only copies a legacy file that isn't already represented.
  const legacy = db.prepare("SELECT * FROM documents WHERE file_path IS NOT NULL AND file_path <> ''").all();
  const insLegacy = db.prepare(`INSERT INTO document_files (document_id,case_id,file_name,file_path,file_size,mime_type,uploaded_by,uploaded_at)
                                VALUES (?,?,?,?,?,?,?,?)`);
  for (const d of legacy) {
    const exists = db.prepare('SELECT id FROM document_files WHERE document_id=? AND file_path=?').get(d.id, d.file_path);
    if (!exists) insLegacy.run(d.id, d.case_id, d.file_name || 'document', d.file_path, d.file_size, d.mime_type, d.uploaded_by, d.uploaded_at);
  }

  // Email is the login identifier, so it must be unique (case-insensitive).
  // If legacy duplicates exist the index can't be built — warn loudly rather than
  // refusing to boot, and name the offenders so they can be fixed in the UI.
  try {
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users(lower(email));');
  } catch {
    const dupes = db.prepare(`SELECT lower(email) email, COUNT(*) n, GROUP_CONCAT(name, ' | ') who
                              FROM users GROUP BY lower(email) HAVING n > 1`).all();
    console.warn('⚠  users.email is NOT unique yet — duplicate logins will be ambiguous. Fix these in Admin → User Management:');
    for (const d of dupes) console.warn(`   ${d.email} → used by ${d.n} users: ${d.who}`);
  }
}

initSchema();

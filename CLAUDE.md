# CLAUDE.md — FinAxis Working Capital LOS

Context for AI assistants working on this repo. Read this first.

**What this is:** an internal Loan Origination System for **FinAxis Wealth & Finance**, a financial
consultancy that prepares Working Capital loan proposals for banks on behalf of SME clients.
It tracks every case across a **39-stage workflow** from lead to disbursement, with SLA
traffic-lights, role-based ownership, and automated escalation.

**Scale it's built for:** <20 users, <10 cases/month, internal use only. Optimise for
simplicity and zero-maintenance, *not* for scale. Do not add infrastructure this size
doesn't need.

---

## Commands

```bash
npm run install:all   # root + server + client
npm run dev           # DEV: Vite :5173 (HMR) + API :4000 (node --watch)  ← use :5173
                      #      FAILS while the FinaxisLOS service holds :4000 — use dev:safe
npm run dev:safe      # DEV alongside the live app: API :4001 + UI :5173, OWN dev-data/ DB
                      #      (--live-data = real DB · --port N = another port)
npm run build         # build client into client/dist
npm start             # PROD: single Node process serves API + UI on :4000
npm run backup        # DB snapshot + mirror uploads (see Backups)
npm run seed          # ⚠️ DEMO ONLY — wipes ALL data. Never run in production.
```

**Gotcha that bites everyone:** in production (`npm start`) the server serves the *pre-built*
`client/dist`. Editing `client/src` changes nothing until `npm run build`. Ctrl+F5 won't help —
it's not a cache issue. Use `npm run dev` + **:5173** while developing.

**Port 4000 belongs to the `FinaxisLOS` service now**, so `npm start` *and* `npm run dev` both die
with `EADDRINUSE` (it's the dev script's SERVER half that clashes — Vite is fine). Either
`Stop-Service finaxislos.exe` (admin) first, or use **`npm run dev:safe`**
(`scripts/dev-safe.mjs`): API on :4001, UI on :5173, its own throwaway `dev-data/` database, and
the live app keeps serving staff on :4000 throughout. First run on an empty dev DB auto-creates
`dev@finaxis.co.in` / `dev1234` (dev database only — never the live one).

⚠️ **`VITE_API_BASE` is baked into the bundle at build time.** `client/.env.local` held an
ASP.NET override (`http://localhost:5175/api`) that would have shipped into production — it was
**deleted on 18 Dec 2026**, so `api.ts` now falls back to `/api` (Vite proxy in dev, same origin in
prod) and a plain `npm run build` is safe again. If anyone re-adds that file, remember it feeds the
build too: use `VITE_API_BASE= npm run build`. `dev:safe` is immune either way — it sets the
variable in the environment, which Vite gives priority over `.env.local` (verified via `loadEnv`).

**Node 24+ is a hard floor** (`node:sqlite`). `engines` only makes npm warn, and the real failure
happens while Node *resolves* the module graph — before any app code could print a hint — so
`dev`/`start`/`seed`/`backup`/`set-user` each run `src/scripts/check-node.js` first via npm `pre*`
hooks and exit 1 with a plain-English message instead of `Cannot find module 'node:sqlite'`.

Server-side scripts (`cd server`):
```bash
npm run set-user -- <email> "<Name>" <Role> <password>   # create/update a user
npm run service:install                                   # install Windows service (admin)
node src/scripts/load-employees.js [--apply]              # load real team; dry-run by default
```

---

## Stack — and why it's deliberately tiny

**10 runtime dependencies total.** Frontend (3): React 18 + TypeScript + Vite + React Router.
Backend (7): Node 24 + Express 4 + `cors` + `multer` (uploads) + `nodemailer` (SMTP fallback) +
`node-windows` (service) + `pdfjs-dist` (PDF text) + **`tesseract.js`** (offline OCR — the one
deliberate heavyweight dep, see *Smart document intake*; OCR genuinely can't be hand-rolled). Root
dev-only: `concurrently`. Everything else is Node built-ins.

The unusual choices are intentional — **don't "modernise" these without a reason**:

| Instead of | We use | Why |
|---|---|---|
| `better-sqlite3` | **`node:sqlite`** (built-in) | No C++ compiler needed — `npm install` just works on Windows |
| `dotenv` | `process.loadEnvFile()` | Built into Node |
| `bcrypt` | `crypto.scrypt` | Avoids another native build |
| `jsonwebtoken` | `crypto.createHmac` | ~40 lines, no dependency |
| Prisma/ORM | raw SQL + prepared statements | Full control, no migration tooling |
| Tailwind/MUI | hand-written CSS + variables | Exact brand control, no build plugins |
| Chart.js | CSS/SVG bars & funnels | Saved ~200 KB for simple charts |
| Redis/Bull/cron | `setInterval` in-process | Nothing external to install |

Deployment is therefore just: copy folder → `npm install` → `npm start`. No compiler, no DB
server, no Docker, no cloud account. **The entire system is a folder + `app.db`.**

---

## Architecture

```
server/src/
  index.js        Express app + ALL routes (single file, ~900 lines)
  db.js           SQLite schema + idempotent migrations (runs on every boot) + the stage mirror
  stages.js       The 39 stages + per-stage subtask checklists (185 items)
  status.js       Traffic-light computation
  permissions.js  Role matrix (multi-role aware)
  auth.js         scrypt hashing + HMAC tokens + requireAuth
  ratelimit.js    in-memory login throttle: per-account lockout + per-source cap
  automation.js   Rules engine, escalation ladder, digests, scheduler
  mailer.js       Graph → SMTP → log-file fallback chain
  config.js       Loads .env — MUST be imported first in index.js
client/src/
  App.tsx         Routing, sidebar, topbar, auth gate
  auth.tsx        Auth context (user + permissions)
  api.ts          fetch wrapper, token handling, CSV/file download helpers
  pages/          One file per screen
```

**Data:** `app.db` (SQLite, WAL) + `uploads/` (attachments), both under one root. `db.js` owns
that root and exports it: `DATA_DIR` (env `DATA_DIR`, default `server/data`), `UPLOAD_DIR` and
`DB_PATH`. **On this machine the data was moved out of the code folder on 18 Dec 2026 —
`DATA_DIR=C:/FinAxisLOS/data` in `server/.env`, and `server/data/` no longer exists.** Deployment
now copies code only. ⚠️ Do **not** point `DATA_DIR` at `C:\FinAxisData` — that is the team's own
manual document folder and already contains an `Uploads/` directory that would collide with the
app's (Windows paths are case-insensitive). **Never re-derive these paths** — `index.js` and `scripts/backup.js` import them, which
is why `db.js` imports `./config.js` itself (the CLI scripts don't load `.env` otherwise, and would
silently read a different folder from the server). Boot **exits 1** if the folder is unwritable.
⚠️ `DATA_DIR` must be a local disk: SQLite over SMB or inside a synced folder (OneDrive) corrupts
WAL. A NAS is `BACKUP_DIR`, never this.
Tables: `users, stages, connectors, clients, promoters, cases, stage_history, documents, queries, tasks,
notifications, financials, document_files`.

**Documents hold MANY files.** A checklist row (`documents`) is one required item; each uploaded
file is a `document_files` row (one-to-many). Upload is `POST /api/documents/:id/files`
(multer `.array`, ≤30 files/row; **no per-file size limit** — removed on request; the uploaders stream
to disk / hold in memory for the read paths); per-file download/delete via `/api/document-files/:id`.
A row counts as "collected" when it has ≥1 file OR a non-pending status. The old single-file
columns on `documents` are legacy — the boot migration copies any into `document_files`.

**Also in `server/src/`:** `cma.js` — Tandon-framework computations (working capital gap,
MPBF Method I/II, drawing power, ratios). `extract.js` — KYC autofill: reads a PDF text
layer (via `pdfjs-dist`, no OCR/canvas) and regex-detects PAN/GSTIN/Udyam/CIN/DIN + a
best-effort name/constitution/address. **Also in `client/src/`:** `Toast.tsx` (toasts +
promise-based confirm), `Notifications.tsx` (🔔 bell), `ChangePassword.tsx` (self-service +
forced), `Financials.tsx`, `Promoters.tsx`, `EditModals.tsx`, `Mis.tsx`, `Autofill.tsx`
(upload-and-suggest panel). `vite-env.d.ts` declares Vite asset/CSS types — without it the
editor flags `.css` imports (ts2882), though the build is unaffected.

---

## Core domain concepts

**39-stage workflow** (`stages.js`) — each stage has a `phase`, an `ownerRole`, `slaHours`,
a `wait` type (`none`/`client`/`bank`), and an `approval` flag. Stage order *is* the process.
⚠️ **`stages.js` is the single source of truth; the `stages` TABLE is only a mirror** that exists so
`cases.current_stage_seq REFERENCES stages(seq)` can be satisfied — nothing reads it (no `FROM
stages` anywhere). `db.js` upserts all 39 rows on **every boot** (`ON CONFLICT(seq) DO UPDATE`, never
`INSERT OR REPLACE` — replace would delete a row that live cases reference). Before 18 Dec 2026 only
`seed.js` filled it, so a brand-new database had **zero** stage rows and every case creation died
with `FOREIGN KEY constraint failed` (HTTP 500) — the only cure was `seed`, which wipes everything.
A fresh clone now works immediately; add a stage to `stages.js` and the mirror follows on restart.

**Connectors** (`connectors` table, `cases.connector_id`) — who *sourced* the case, by the firm's
own code: `AT001`–`AT023` for individual agents, `FIN01` = in-house. Picked in the New Case and Edit
Case modals via **two linked dropdowns** — Connector Code and Connector Name are two views of the
same `connector_id`, so either select sets both; `enrichCase()` adds `connector_code`/`connector_name`
to every case payload. Optional, since older cases have none.
**Managed in the app: Administration → Connectors** (`pages/Connectors.tsx`, route
`/admin/connectors`, Admin only — `manageUsers` on the nav item, the route AND the API): add, edit
code/name, deactivate/reactivate, delete. Endpoints: `GET /api/connectors` (active only — the
picker, any staff), `GET /api/connectors/manage`, `POST /api/connectors`,
`PATCH`/`DELETE /api/connectors/:id`. Codes are stored trimmed + upper-cased and unique
case-insensitively. **Delete is refused (409) while any case references the connector** —
deactivate instead; an inactive connector leaves the pickers but still resolves on its cases, and
Edit Case re-adds it to the dropdown marked "(inactive)" so the form never shows a blank.
⚠️ The 24-row list in `db.js` is a **first-run seed only** (runs while the table is empty). It used
to re-insert missing codes on every boot, which would have resurrected anything an Admin deleted or
re-coded — don't make it unconditional again, and add new connectors in the app, not in that array.
⚠️ **A connector is NOT a `partners` row.** Partners are firms with portal logins and case shares;
a connector is a sourcing credit with no login and no visibility of anything. Selecting a connector
deliberately does **not** share the case — keep those separate.

**Traffic lights** — computed, never stored. Precedence:
`🟣 approval > 🔴 critical (>72h over) > 🟠 delayed > 🟡 due today > 🔵/⚫ waiting > 🟢 on time`.
External waits (client/bank) pause the internal SLA clock.

**Multi-role users** ⚠️ — in a small firm one person wears many hats (Anurag is CEO +
BusinessHead + CreditHead + CreditManager + RM + RelationshipManager). `users.roles` is a
**CSV**; `users.role` is just the primary for display. **Every permission check must consider
the whole set** — use `req.user.roles`, never `req.user.role`.

**Stage-advance rule:** you may advance a stage only if you hold that stage's `ownerRole`,
or a supervisor role (Admin/CEO/BusinessHead/CreditHead/CreditManager). This is what makes
multi-role essential — a CA-only user couldn't touch Ops stages.

**Permissions** (`permissions.js`): approve/reject → supervisors; delete + manage users →
**Admin only**; create → most operational roles; edit → any authenticated user.

---

## Generated documents & CMA

`/cases/:id/document/:type` renders **Credit Note**, **CMA Data** and **Project Report** as
print-ready HTML → "Print / Save as PDF". Data comes from `GET /api/cases/:id/document/:type`.

**Every figure is derived from stored data — nothing is estimated.** A real CMA needs
multi-year numbers, so the `financials` table holds one row per FY tagged
`actual | estimate | projection` (edit via *Financials by Year* on the case Overview).
With no years captured, the financial sections render empty and the UI says so — that is
deliberate. **Never fabricate projections to fill a CMA**; an official-looking document with
invented numbers is worse than an empty one.

`cma.js` implements Tandon II: `WC gap = TCA − OCL`, `MPBF I = 0.75 × gap`,
`MPBF II = 0.75 × TCA − OCL`, where OCL **excludes** existing bank borrowings.
Drawing power = (stock + receivables − creditors) × 0.75.

## UI conventions

- **Dark mode** — token-only: the whole light palette is CSS variables on `:root`, and a
  `:root[data-theme="dark"]` block redefines just those tokens (base neutrals, brand, shadows, and
  darkened traffic-light chip bg/fg), so every component follows automatically. **Style through the
  variables — never hardcode a light color** (the three that existed —`btn-danger`, `notif unread`,
  `pp-case:hover` — were tokenised). The active theme is a `data-theme` attribute on `documentElement`,
  set **before first paint** by an inline script in `client/index.html` (from `localStorage['wc-theme']`,
  else the OS `prefers-color-scheme`) to avoid a flash. Toggle: `ThemeToggle` in the staff top bar
  (`App.tsx`) + a `.pp-theme` button in the Partner Portal header — both flip the attribute and persist.
  `@media print` **forces the light palette back** so generated documents never print light-on-white.
- **No `alert()` / `confirm()`.** Use `useToast()` → `success()`, `error()`, and the
  promise-based `confirm({ message, confirmLabel, danger })`. It shadows `window.confirm`
  on purpose, so `await confirm(...)` is the idiom.
- **Numeric table columns:** put class `num` on **both** the `<th>` and its `<td>`s (one CSS
  rule in `styles.css` sets alignment + tabular figures). Aligning the header and cells
  separately let them drift apart — that was a real bug. Change alignment for the whole app
  in that single `table.data .num` rule.
- Print pages reuse the `.print-page` / `.pr-*` classes; `@media print` hides sidebar,
  topbar, toasts and anything marked `.no-print`.
- **Mobile (≤900px):** the sidebar becomes a slide-in **drawer** (☰ hamburger in the topbar →
  `Shell` `navOpen` state → `.sidebar.open` + `.nav-backdrop`; closes on backdrop tap and on
  route change). Below 900px the desktop grid collapses to one column and the name/role
  (`.user-meta`) is hidden. Two responsive traps, both fixed in `styles.css`: (1) a flex/grid
  child won't shrink below its content unless `min-width: 0` — the 11-tab Reports strip and
  wide tables inside a `.grid` column overflowed the page until `.tabs` and `.grid > *` got
  `min-width: 0`, so their own `overflow-x: auto` engages instead. (2) an **inline**
  `gridTemplateColumns` beats the media-query stack — the `.grid[style*="1fr 1fr"]` override
  uses `!important` for exactly this reason. When adding a screen, sanity-check
  `document.documentElement.scrollWidth <= clientWidth` at ~390px: the body must never scroll
  sideways.
- **KYC autofill** (`Autofill.tsx` + `POST /api/extract`) reads a document's text layer and
  *suggests* field values — it never auto-saves. The file is held in memory, not stored (this
  is separate from document attachments). Text PDFs only; scanned images return a clear
  "OCR is a later phase" message, never a silent failure.

## Testing against a running app

Screenshot/verification scripts must **not** toggle flags or roles on live user rows — doing
that once wrongly re-applied a forced password change on a real account. Create a disposable
admin (e.g. `qa.bot@finaxis.co.in`), use it, then delete it. Deleting a user hits FK
constraints, so first null out `stage_history.moved_by`, `tasks.owner_id`,
`queries.responsible_id`, `documents.uploaded_by` and delete their `notifications`.

## Conventions & traps

- **Migrations:** add columns via the `addColumn()` helper in `db.js` — it's idempotent and
  runs on boot. **Never** change the schema in a way that drops data; production data is live.
- **SQLite returns 0/1, not booleans.** `{flag && <X/>}` renders a literal **"0"** in React.
  Always coerce: `{!!flag && <X/>}`. This shipped as a visible bug once.
- **Backticks inside the `SCHEMA` template literal in `db.js` will silently break the server.**
  Don't quote identifiers with backticks in SQL comments — it terminates the JS string.
- **Field allowlists** on PATCH endpoints are a security boundary — they stop workflow fields
  (`current_stage_seq`, `outcome`) being changed via the edit API. Keep them.
- **Hiding a nav item is not a permission.** Guard the route *and* the API. (Also shipped once.)
- **Uploads** are stored under generated UUID names, MIME-whitelisted, and served only via an
  authenticated endpoint — never statically. Keep it that way.
- **DB Browser for SQLite locks `app.db`** and blocks the server from starting
  (`database is locked`). Close it before running the app.
- **`npm run build` does NOT type-check** (it's just `vite build`). Run `tsc --noEmit` in
  `client/` for a real type check — the codebase currently passes clean.
- **`cases` fee columns:** `fee_amount` (agreed) + `fee_received` (collected) drive the
  Revenue & Fees report; both are in the case PATCH allowlist and the Edit Case modal.

---

## Email — Microsoft Graph (not SMTP)

`mailer.js` auto-selects: **Graph → SMTP → log file**. All app code just calls `sendMail()`.
The log fallback writes **`mail.log` inside `DATA_DIR`** (imported from `db.js`, not re-derived) —
it was a hardcoded `server/data/mail.log`, so the data move on 18 Dec left it pointing at a folder
that no longer exists and, because the write is best-effort, the whole fallback failed **silently**.
It now reports a broken log path once instead of swallowing the error.
⚠️ **Scripts that import `mailer.js` pick up the live `server/.env` and really send.** Clear
`GRAPH_*` in-process before importing it in any test, or you will email a live mailbox.

We use **Microsoft Graph OAuth2** because the M365 tenant has **Security Defaults enabled**,
which blocks SMTP AUTH outright (`535 5.7.139 ... locked by your organization's security
defaults policy`). Don't try to "fix" SMTP — it cannot work without weakening tenant security,
and Microsoft is retiring Basic Auth anyway.

Config lives in `server/.env`: `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET`,
`GRAPH_SENDER`, plus `AUTH_SECRET`, `APP_URL`, `PORT`, `EMAIL_ALERTS`.

**Login protection** (`ratelimit.js`): guards `/api/auth/login` with an in-memory per-account
lockout (keyed by submitted email, so it never reveals which accounts exist) + a coarse
per-source cap. All knobs are `.env`-tunable with no code change — `LOGIN_RATELIMIT` (on/off),
`LOGIN_MAX_ATTEMPTS` (5), `LOGIN_LOCKOUT_MINUTES` (15), `LOGIN_WINDOW_MINUTES` (15),
`LOGIN_IP_MAX` (30) — then restart. Counters are in-memory (reset on restart, fine at this
scale). Behind a reverse proxy (Tailscale Serve / Cloudflare) `req.ip` is the proxy address,
so the per-source cap is coarse/global — the per-account lockout is the real defense. This is
the prerequisite hardening before any public exposure (Funnel/Tunnel).
⚠️ The Graph **client secret expires** — email dies silently when it does.

**`EMAIL_ALERTS=off` right now** — alerts show in the 🔔 bell but aren't emailed, so demo
cases don't spam real staff. **Flip to `on` once demo data is deleted.**

---

## Automation (`automation.js`)

Runs in-process every 10 min. Rules: SLA breach · escalation ladder (L1→L2→L3 by day) ·
approval pending >4h · missing documents · client/bank follow-up · overdue queries ·
**pendency SLA breach** (a partner doc request overdue on FinAxis's side → notify the case
RM/CA/Credit-Mgr, or Admin if none; de-duped by `pend:<id>`).
Daily digest 09:00; weekly management report Mondays.

Every alert is **de-duplicated** by `dedupe_key` + cooldown, so a 10-minute loop never spams.
Escalations fire once per level and reset when the case moves. If nobody holds the target role,
the ladder walks up and ultimately falls back to Admin — alerts are never silently dropped.

---

## Current state (as of last session)

**Live users** — demo accounts are deactivated, not deleted (cases reference them):

| Name | Email | Roles |
|---|---|---|
| Anurag Tripathi | anurag@finaxis.co.in | CEO, BusinessHead, CreditHead, CreditManager, RM, RelationshipManager |
| Ashish Yadav | ashish.yadav@finaxis.co.in | CA, CreditAnalyst, Ops, RM |
| Tejasvi Kelgane | tejasvi.kelgane@finaxis.co.in | Ops, RM, Legal, SalesHead |
| Hrishikesh | it@finaxis.co.in | Admin |

Users with an admin-issued password get `must_change_password=1` and hit an **undismissable**
change-password gate. Hrishikesh has set his own; the others may still be on generated ones.

**Demo data trimmed to 4 example cases/clients** (Shivam Textiles, ABC Traders, Vardhman
Spinning, Sagar Marine) — a spread from in-progress to disbursed, kept as living examples.
Vardhman (₹12L) + Sagar (₹8L) + Shivam (₹6.5L) carry sample fees for the revenue report;
Shivam also has multi-year CMA financials. Delete these too before real go-live
(🗑 on cases/clients — Admin only).

---

## Built so far

Auth (scrypt + HMAC tokens) · multi-role RBAC · Admin user management · self-service +
forced password change · 39-stage workflow with checklists · SLA traffic-lights · Kanban ·
client & case editing · promoter CRUD · document upload/download · query management ·
CEO dashboard · Daily/Weekly/Monthly MIS · revenue & fees report · CSV export ·
printable case summary · automation engine + notification bell · Graph email ·
backup script · Windows-service scripts · multi-year financials + CMA engine ·
generated Credit Note / CMA / Project Report · toast + confirm system ·
KYC autofill from PDF text layer (Phase 1 — text PDFs only, no OCR yet) ·
per-case Document Register (printable) · download-all-documents ZIP (hand-rolled `zip.js`) ·
storage indicator on Reports · **Partner Portal & document pendencies** (see below) ·
**Bulk document upload** — files/folder/ZIP staged for one-screen filing into checklist folders (see below) ·
**Client upload links** — no-login tokenized link for clients to upload into the checklist (see below) ·
**One Pager** — lender-facing borrower brief: a 4th generated document + a "📄 One Pager" case tab for data entry + a standalone sidebar **One Pager Generator** that needs no case + an **importer** that parses the firm's existing One Pager .docx into the datasets, suggest-then-confirm, keeping the Word file viewable (see below).

## Partner Portal & document pendencies

External **connector firms** (e.g. Growth Financial Services) log in and raise **document
pendencies** on cases FinAxis has shared with them; any FinAxis employee uploads the docs; the
partner reviews and **accepts/rejects (with reason)**. Replaces WhatsApp/email doc exchange.

- **Tables** (`db.js`): `partners`, `case_partners` (the share = visibility gate), `pendencies`
  (status `open→submitted→accepted|rejected`), `pendency_files` (own disk files, same uploads dir),
  `pendency_events` (the timeline), `partner_agreements` (DSA acceptances, kept for audit).
  `users.partner_id` links a Partner user to their firm.
- **Reject → re-upload versioning:** a rejected file is **never deleted** — on re-upload it's flagged
  `pendency_files.superseded=1` (kept for audit, shown as a struck-through "Previous (rejected)" link,
  excluded from the bulk ZIP). The reject **reason survives** in `pendency_events` even after re-upload;
  `PendencyTimeline` (`components.tsx`) renders the raise→upload→reject→…→accept history in both UIs.
- **Registers & bulk download:** internal per-case **Pendency Register** (a `pendency-register` document
  type in `CaseDocument.tsx`, printable + CSV); partner **`GET /api/partner/documents.zip`** (all cases,
  current files only, grouped `case/pendency/file`) **plus per-case
  `GET /api/partner/cases/:caseId/documents.zip`** (one shared case, foldered `pendency/file`, named by
  case code) — a "⬇ ZIP (n)" button on each portal case header. Both share `zipPendencyFiles()` +
  hand-rolled `zip.js`; the per-case one 404s unless the case is shared with the partner.
- **Role `Partner`** (`permissions.js`) — deliberately **NOT in `ROLES`**, so it can never satisfy
  an internal check. Two guards: a fail-closed `app.use('/api', …)` gate blocks partner accounts
  from every non-`/partner`, non-`/auth` endpoint; `requirePartner` gates the portal API. **Every
  partner query is scoped by `partner_id` resolved from the DB (never the token).**
- **Endpoints:** internal — `GET /api/partners`, `POST /api/cases/:id/partners` (share),
  `DELETE /api/case-partners/:id`, `GET /api/cases/:id/pendencies`, `POST /api/pendencies/:id/files`.
  Partner — `/api/partner/{me,cases,pendencies,pendency-files/:id}` + `/pendencies/:id/{accept,reject}`.
- **Raising pendencies (partner side):** three ways, all via the portal Raise modal — single
  (`POST /api/partner/pendencies`), **bulk** (`POST /api/partner/pendencies/bulk` — one case + an array
  of `{title,description,due_date}` rows, ≤25, inserted in one transaction with **one consolidated**
  staff notification), and **upload-a-list** (`POST /api/partner/pendencies/parse-list` — a single
  Excel/CSV/PDF/Word/scan file is parsed into suggested rows that **pre-fill** the modal; read-only,
  suggest-then-confirm, nothing auto-raised). Parsing lives in **`pendencylist.js`** (pure, reuses
  `extract.js readText`, `unzip.js readZip` to crack `.xlsx`/`.docx` with no new dep, and `ocr.js` for
  scans; auto-detects the title / remarks→details / date→needed-by columns). Admin/firm delete:
  `DELETE /api/partners/:id` (hard purge) alongside off-board/reactivate.
- **UI:** internal = a "🤝 Pendencies" tab on the case (`CaseDetail.tsx`, `PartnerPendenciesTab`) **plus a
  shared, firm-wide "Partner Inbox"** (`pages/PartnerInbox.tsx`, `GET /api/pendencies/inbox`) — a work
  queue of all pendencies, needs-action first, with a sidebar badge (`needs_action` = open + rejected)
  any employee can watch; external = `pages/PartnerPortal.tsx`, rendered by a role gate in `App.tsx`
  **outside** StoreProvider (so it never fetches internal data). The portal **groups pendencies by
  case** (collapsible card-rows, collapsed by default, with a "N to review" badge + a per-case
  ⬇ ZIP button) and each pendency is a **collapsible row** — `submitted` (needs the partner's review)
  auto-expands and sorts to the top of its case; the rest collapse to one line. A **search box**
  filters by case code / client / document title (matching cases auto-expand). A top **status bar**
  of clickable stat tiles (All · To review · Awaiting · Overdue · Rejected · Accepted) doubles as the
  filter — "Overdue" is a cross-status filter on `sla_light==='overdue'`. Case rows show a red
  "⚠ N overdue" chip + accent when a pendency has breached SLA on FinAxis's side; a friendly
  first-run panel shows when the firm has no pendencies. Built for many cases and many pendencies per
  case (avoids an endless scroll), responsive to mobile.
- **Notifications:** bell to the case's RM/CA/Credit-Mgr on raise/accept/reject; partner emailed on
  upload (`emailPartnerOnSubmit`, **gated by `EMAIL_ALERTS`**).
- **Responsiveness SLA** (`status.js` `pendencyLight` + `PENDENCY_LIGHTS`): the clock runs only
  while it's FinAxis's turn (`open`/`rejected`) and **pauses** while it's the partner's
  (`submitted` → ⏸️ "With partner"). Deadline = a partner-set `due_date` (optional "Needed by"
  field on the raise form) else start + `PENDENCY_SLA_HOURS` (48h). Lights: 🟢 on time →
  🟡 due soon (≤`PENDENCY_SLA_WARN_HOURS`, 12h, left) → 🔴 overdue; ✅ done when accepted.
  Computed, never stored. Shown as a chip (`SlaLight` in `components.tsx`, `.sla-*` CSS) in all
  three surfaces: Partner Inbox column, case 🤝 Pendencies tab, and the partner portal card. The
  inbox endpoint sorts needs-action → SLA-urgency → recency and returns a `breached` count.
- **Onboard (in-app, Admin):** the **Connector Partners** panel (Partner Inbox) does it all —
  **+ Add partner** (create a firm), **Users** modal (create logins with an auto-generated temp
  password + regenerate, list users, **Reset PW**, **Disable/Enable**). New logins get
  `must_change_password=1`. Endpoints: `POST /api/partners`, `POST /api/partners/:id/users`,
  `GET /api/partners/:id/users`, `POST /api/partner-users/:id/{reset,active}` — all `manageUsers`-gated.
  CLI fallback still exists: `cd server && npm run set-partner-user -- <email> "<Name>" "<Partner>" <pw>`.
- **Revoke / off-board:** partner visibility is gated on an **active share** — every partner query
  requires an `EXISTS(case_partners …)` match, so un-sharing a case fully cuts access to its existing
  pendencies + files (not just new ones). `partnerIdOf()` re-checks user.active AND partner.active on
  **every request**, so deactivation bites immediately (not after the 12h token). Admin "Off-board"
  (`POST /api/partners/:id/offboard`, panel on the Partner Inbox) deactivates the org + all logins +
  drops case shares but **keeps** pendencies/files/timeline for audit; `reactivate` reverses it
  (shares are re-added manually). A true data purge would be a separate, deliberate Admin action.
- **Data Sharing Agreement (DSA) gate** — a firm must accept a click-through DSA **before it can
  see any shared case**. Accepted **once per firm** (the first user to log in accepts on the firm's
  behalf). Enforced on **both** layers: server middleware `requireAgreement` (after `requirePartner`)
  returns **HTTP 451 `{error:'dsa_required'}`** on every partner *data* endpoint until accepted; the
  portal (`PartnerPortal.tsx` `AgreementGate`) shows only the agreement until then. The agreement
  text + `DSA_VERSION` live in **`server/src/agreement.js`** (single source of truth — bump the
  version to force re-acceptance; old rows are kept). Acceptance is recorded in **`partner_agreements`**
  (firm, version, user, name, IP, timestamp) for audit. Endpoints (both **not** gated, to avoid a
  lock-out): `GET /api/partner/agreement` (text + `accepted` flag), `POST /api/partner/agreement/accept`
  (idempotent). Staff see per-firm acceptance in the **Connector Partners** admin panel (an *Agreement*
  column, fed by `dsa_*` fields on `/api/partners/manage`); partners can re-view it from a footer link.
- **2FA deferred** (Phase 2, per product call) — external logins currently rely on scoping +
  rate-limiting. Audit-log + 2FA are the recommended next hardening.

## Bulk document upload (ex "Smart document intake")

Staff open a case → **Documents tab → "⬆ Bulk upload"** → drop any files (PDF/image/Word/
Excel/txt), a **ZIP**, or **a whole folder** (drag a folder, or "choose a whole folder" →
`webkitdirectory` input; dropped folders are walked recursively via `webkitGetAsEntry`) → every file
is staged and listed in a review modal where the user **assigns each one to a checklist "folder"**
(`doc_type` row) — a "put all unassigned files into…" select does it in bulk — then files them.
**Nothing is filed until confirmed** and **no file is ever dropped**. Client-side, non-document files
(videos, hidden/junk) are filtered out before upload and a batch is capped at `MAX_CLASSIFY_FILES` (150).

⚠️ **Auto-classification was REMOVED on user request** (Dec 2026, "not 100% accurate") — the endpoint
no longer reads/classifies content, queues no OCR, and stages everything unassigned. `classify.js`
remains only for its `TYPES` canonical labels + `UNCLASSIFIED_LABEL` (used by the file-batch label
allowlist); `classify()`/`mapToChecklist()` are no longer called. Don't re-add guessing without asking.

- **`unzip.js`** — hand-rolled ZIP reader (`node:zlib` `inflateRawSync`; STORE + DEFLATE) with
  zip-bomb caps (≤60 entries, ≤15 MB/entry, ≤150 MB total, no nested zips). Counterpart to `zip.js`.
- **`ocr.js`** (tesseract.js, offline) + `extract.js readText()` now serve only the **partner
  pendency list parser** (`pendencylist.js`) and KYC autofill — no longer part of document intake.
- **Staging model:** `document_staging` table — each uploaded/zip file is written to `uploads/` (UUID
  name) immediately, so **"confirm" is a pure DB move** (insert `document_files` + flip
  `pending→received` + delete the staging row — no byte copy, no re-upload; ZIP entries work the same).
  The suggestion columns (`suggested_*`, `confidence`, `signals`) are now written as empty defaults.
  ⚠️ **`classifyUpload` must stay `diskStorage`.** It was `memoryStorage` with a 150-file cap and no
  size limit: a measured 150 × 10 MB batch peaked at **3.1 GB RSS** (vs **139 MB** streaming), and an
  OOM kills the one process serving both API and UI. Only ZIP entries are buffered — one archive at a
  time, bounded by `readZip`'s caps. The archive itself, and anything past the cap, is unlinked after
  staging (`keep` set), and any early exit unlinks what multer already wrote — a failed batch must
  leave **no** orphan on disk. There is deliberately still **no per-file size limit** (removed on
  request; the largest genuine document on disk is ~79 MB), so don't "restore" one.
- **Endpoints** (staff-only, under the case, all `requireAuth`): `POST /api/cases/:id/documents/classify`
  (name kept for compatibility; **disk-streaming** multer + its own wider MIME filter incl. zip/txt —
  the manual-attach `ALLOWED_MIME` stays strict), `GET`/`DELETE /api/cases/:id/documents/staging/:batchId`
  (list / cancel), `POST /api/cases/:id/documents/file-batch` (commit; validates labels against case
  rows + canonical set; `__SKIP__`/`__UNCLASSIFIED__` handled). Orphan batches GC'd after 6 h
  (`setInterval` in `index.js`); case-delete clears staging.
- **UI:** `client/src/DocumentTriage.tsx` (modal — drop-zone → table of files with zip badges, a
  per-row folder `<select>` + the assign-all select); button wired into the `Documents` component
  in `CaseDetail.tsx`.

## Client upload links (no-login magic link)

Staff generate a **tokenized, no-login link** for a client to upload documents straight into the case
**document checklist** (`documents`/`document_files`) — no account, mirrors the partner portal but
link-based.

- **Tables** (`db.js`): `upload_links` (random `token`, `case_id`, `expires_at`, `revoked_at`,
  `last_used_at`, `upload_count`) + `upload_link_docs` (which checklist rows this link requests) +
  `document_files.upload_link_id` (marks a file as client-uploaded through a link; NULL = staff).
- **Public endpoints** (NO auth) registered **before** `app.use('/api', requireAuth)` so they skip the
  gate, under `/api/public/upload/:token`: `GET` (firm + client name + requested rows + **only the
  client's own files**), `POST …/documents/:docId/files` (reuses the `upload` multer + `document_files`
  insert + `pending→received` flip; `uploaded_by=NULL`, `upload_link_id` set; `notifyStaff` type
  `client_upload`), and `GET`/`DELETE …/files/:fileId` (scoped to files with `upload_link_id = this
  link`). `resolveLink()` re-checks the DB every request so **revoke/expiry bite immediately**; a small
  in-memory `pubThrottle` rate-limits by token+IP. The browser route `/upload/:token` is served
  `index.html` by the SPA fallback (public routes are `/api/public/*`, never swallowed).
- **Staff endpoints** (authed): `POST /api/cases/:id/upload-links` (pick `document_ids` + auto-create
  `new_doc_types`, default 14-day expiry, returns the token), `GET /api/cases/:id/upload-links` (status
  list), `POST /api/upload-links/:id/revoke`. Case/client delete clears `upload_link_docs`+`upload_links`.
- **UI:** `client/src/pages/UploadPortal.tsx` — a standalone public page rendered by a top-level
  `<Route path="/upload/:token">` in `App.tsx` **outside** `AuthProvider`/`StoreProvider` (like
  `PartnerPortal`); shows the requested list + the client's own files + an upload box per item. Staff
  open it from a **🔗 Client link** button → `ClientLinkModal` on the case Documents tab (`CaseDetail.tsx`):
  pick rows to request (+ add new), set expiry, **Generate** → copy link; lists existing links + revoke.
- **Security:** `randomBytes(24)` token, scoped to its case + requested rows only (uploads to any other
  `docId` → 404), only the client's own files exposed/removable, UUID disk names + `ALLOWED_MIME`,
  served only via the token endpoint, rate-limited; staff create/revoke stays behind `requireAuth`.
  Link URL uses `APP_URL` (server) but the staff modal builds it from `window.location.origin` so it
  works without `APP_URL` set. Firm name = `FIRM_NAME` env (default "FinAxis Wealth & Finance").

## One Pager (lender-facing borrower brief)

The brief FinAxis sends a bank with a proposal (modelled on the firm's UNIQUO Word sample):
Brief Profile · Key Financial Profile (multi-FY) · month-wise GSTR-3B turnover · collateral ·
top-5 buyers/suppliers · existing loan obligations · credit-bureau summary. Fully data-driven —
**staff enter every figure in the app**; growth %, top-5 % and all totals are derived, never typed.

- **Data entry = the "📄 One Pager" case tab** (`client/src/OnePagerData.tsx`, wired in
  `CaseDetail.tsx` tabs): a 🖨 View/Print link, a **Brief Profile card** editing every particular of
  the document's Brief Profile table (name/constitution/address/incorp_date/current_banker from the
  client record + the One Pager columns `business_nature`, `operating_account`,
  `loan_requirement` — all in `CLIENT_FIELDS`; `incorp_date` was added to the allowlist for this),
  a Promoters card (reuses `PromoterEditor`), and five editable tables. GST entry is per-FY (12 fiscal months Apr→Mar);
  bureau rows offer the four standard bureaus.
- **Tables** (`db.js`, all client-scoped like `financials`): `gst_turnover`
  (UNIQUE client+fy+fiscal_month, 1=Apr…12=Mar; POST upserts on duplicate), `collaterals`
  (value_low/value_high renders a range), `trade_parties` (kind=buyer|supplier; doc shows top 5 by
  outstanding), `loan_obligations`, `bureau_reports`.
- **Credit bureau is per person**: `bureau_reports.promoter_id` (plain INTEGER, nullable) links each
  report to a promoter/proprietor — the documents (HTML + Word) print **one bureau table per
  promoter** with the name as a sub-heading, like the firm's template; unlinked rows get an
  unlabelled table (printed first in the Word export so the importer keeps them person-less). The
  entry card's Person dropdown offers **promoters only** (single source of truth; prompts to add
  promoters first). The importer reads the name line above each bureau table (`personAbove`) and
  apply matches it to a promoter by name, **creating one if new**; promoter delete nulls the link
  (reports are kept, unassigned).
- **Two bureau dates, deliberately distinct**: `bureau_reports.report_date` is **when the report was
  pulled** (the "as on" date a lender judges staleness by — staff-entered, mirrors
  `trade_parties.as_on`); `created_at` is when it was keyed into the app. Both print on the document
  as one muted line **under** the person's name — `Report as on dd/mm/yyyy · Recorded dd/mm/yyyy` —
  never inside the name paragraph, because that line is what `personAbove` reads. In the entry card
  the date is set **once per person** via a date input in the group header (`GroupBy.headerField`
  writes it to every row of that group, since all four bureaus are pulled the same day), so it is
  **not** a repeated column; it stays editable per row in the form. `report_date` is the one
  `DATE_FIELDS` member — `''` is stored as NULL (the older `as_on`/`start_date` keep legacy text
  behaviour). ⚠️ `onepagerdocx.js` and `onepagerimport.js` must stay in sync: `personAbove` skips
  any `as on`/`recorded` line (parsing the date out of it) and judges section headings **by words,
  not by a leading number**, so a promoter genuinely named "1. Deepak Mitra" is matched instead of
  being dropped as a heading — that bug silently unassigned every numbered name on re-import.
- **Endpoints** (`index.js`, generated from the `ONE_PAGER_SETS` array, financials pattern):
  `GET/POST /api/clients/:id/<set>` + `PATCH/DELETE /api/<set>/:id` for gst-turnover, collaterals,
  trade-parties, loan-obligations, bureau-reports — each with a field allowlist.
- **Document**: type `one-pager` on `GET /api/cases/:id/document/:type` (adds the five datasets to
  the payload via the shared `onePagerData()` helper); rendered by `<OnePager>` in `CaseDocument.tsx`
  beside Credit Note/CMA/Project Report. Brief Profile + Key Financial Profile auto-fill from
  clients/promoters/cases/financials (growth % from `buildCma`). Empty datasets render as formatted
  empty tables with a screen-only (`no-print`) hint. GST prints the two most recent FYs side by
  side, blank months as "Nil". The One Pager popup from `FinancialsEditor` (`variant="onepager"`)
  shows only the Key Financial Profile fields; the Overview tab keeps the full CMA set. **PAT is deliberately
  absent from every One Pager surface** (entry table, year form, printed document, Word export —
  removed on request, Dec 2026: with tax blank it is derived and just repeats NPBT). The importer
  still reads a PAT row from older .docx files and the CMA/Overview still use `financials.pat`. **Capital**
  (`financials.capital`, added Dec 2026 on request) is the opposite case: a One Pager-only figure -
  entered in the One Pager year form, shown in its table, printed in Key Financial Profile directly
  below Interest (same order in the form and the Word export), exported to Word and re-imported (`FIN_LABELS` matches any "...Capital" label except
  "Working Capital"). It is its own column, **not** `net_worth`, feeds no CMA ratio, and a blank
  stays NULL (`buildCma` passes it through un-coerced) so the brief never prints an invented 0.
- **Import from existing One Pager (.docx)** — "⬆ Import from .docx" on the One Pager data screen
  (case tab + sidebar tool). Staff upload the firm's standard One Pager Word file (the UNIQUO-style
  template); **`server/src/onepagerimport.js`** (pure; reuses `unzip.js`, no new dep) walks
  `word/document.xml` and recognises each table **by its header row, not position** (Brief Profile /
  Key Financial Profile / GST months / Collateral / Top 5 Buyers & Suppliers / Loans / Bureaus) into
  the stored datasets. **Suggest-then-confirm**: `POST /api/clients/:id/one-pager/import` returns
  suggestions only (nothing written); `client/src/OnePagerImport.tsx` shows every value editable with
  per-section include checkboxes; `POST /api/clients/:id/one-pager/apply` writes the confirmed payload
  in one transaction (profile merges non-empty fields only, promoter matched by name, financials
  replace per-FY, GST upserts, list sections replace — so re-import never duplicates). Derived figures
  (growth %, % of Top 5, totals) are **never imported**; "Nil" → 0 but "–"/blank → absent (never
  invent a figure); multi-FY headers carry the kind ("FY 2022-23 (Audited)" → `kind='audited'`).
  PDFs/scans are rejected with a clear "upload the .docx" message. **The uploaded Word file is kept**:
  `one_pager_files` table (UUID name in uploads/), shown as a "Source documents" card with
  download/delete (`GET /api/clients/:id/one-pager/files`, `GET`/`DELETE /api/one-pager-files/:id`);
  client delete also purges these from disk. Sample templates to test against live in `docs/`
  (UNIQUO / Rishabh Polyhouse / HRS Enterprises `.docx`) — **gitignored on purpose**: they are real
  borrower briefs (names, turnover, collateral, bureau detail) and git history is permanent, so they
  exist only on this machine. A fresh clone has no fixtures; the importer only needs the table
  *structure*, so write a redacted .docx rather than committing a client's.
- **Standalone generator (no case)** — sidebar "One Pager" (`/one-pager`, `pages/OnePagerTool.tsx`):
  pick a client (or **+ New client** via the case-less `POST /api/clients`, `can.create`-gated) and
  the same `OnePagerData` editor mounts (selection survives in `?client=ID`). With no case there's
  no loan-requirement source, so a third profile field `clients.loan_requirement` (free text, in
  `CLIENT_FIELDS`) appears only in standalone mode. The document comes from
  `GET /api/clients/:id/document/one-pager` → route `/clients/:id/document/one-pager`
  (`CaseDocument` with a `standalone` prop: no doc-type tab strip, no case code/amount, loanReq
  falls back to `cl.loan_requirement`); the payload carries a case-shaped shell (`case.id = null`)
  so `<OnePager>` renders unchanged. All data is client-scoped, so it carries over if the client
  later gets a real case (whose case doc then composes the loan requirement from the case fields).
  The tool page has a **search box** (filters the client dropdown AND the "in progress" list by
  name/industry/constitution; the picked client is never hidden) and the in-progress list shows all
  clients with One Pager data (section chips) with Open / **⬇ Word** / 🖨 Print per row.
- **Word (.docx) export** — `GET /api/clients/:id/one-pager.docx` (+`?case=ID` to compose the
  loan-requirement line from that case) renders the One Pager as a real, editable Word file via
  **`server/src/onepagerdocx.js`** (hand-rolled WordprocessingML zipped with `zip.js` — no new dep),
  so a manually-filled One Pager yields a Word doc just like imported ones keep their source.
  Tables use the exact header rows `onepagerimport.js` recognises, so a generated file
  **round-trips through "Import from .docx"** (keep the two modules in sync when changing either).
  Derived figures (growth %, % of Top 5, totals) are computed from stored data; missing values are
  blank (never "—", which the importer would keep as text); collateral prints in ₹ Cr, GST missing
  months print "Nil" per the firm template. Buttons: "⬇ Word" on each One Pager tool row and on the
  `OnePagerData` header (passes `?case=` when mounted on a case tab).

## Not built yet

- **Deployment to dedicated 24/7 hardware** (not purchased yet — runbook in `DEPLOYMENT.md`).
  On the current machine this is **done**: the app runs as the **`FinaxisLOS` Windows service**
  (installed 18 Dec 2026 — service id `finaxislos.exe`, LocalSystem, StartMode **Auto**, binary +
  logs in `server/src/daemon/`, gitignored). Auto-starts on boot, and the node-windows wrapper
  restarts the app if it dies (verified: killed the worker, back in ~4s). It replaced a
  hand-started `node` process that **was found dead on 18 Dec** with Funnel still pointing at the
  port — that outage is why the service went in.
  ⚠️ It runs as **LocalSystem**, so an ordinary shell cannot stop it, and **`npm start` fails with
  EADDRINUSE while it is running** — `Stop-Service finaxislos.exe` (admin) first. Manage via
  `Start/Stop/Restart-Service finaxislos.exe` or `services.msc`; remove with
  `cd server && npm run service:uninstall` (admin). **Restart it after every server-side change.**
  Access is **Tailnet + Funnel only, no custom domain** (decided Dec 2026) —
  `https://finaxis-los.tail4e8503.ts.net`, already in `APP_URL`.
- **Field-level audit trail** — only stage transitions are logged; edits to client financials
  aren't recorded. Spec asked for full change history. **This is the last real spec gap.**
- **KYC autofill Phase 2 (OCR for scanned images)** — Phase 1 handles text PDFs only. Phase 2
  needs a decision: bundle Tesseract's offline traineddata (~15 MB, stays on-prem) vs an
  external OCR/LLM service (more accurate, but client docs leave the office).
- Bank master / bank-fit engine · full client portal (login-based) · renewal automation
- **Server-side pagination — deliberately skipped.** At <10 cases/month it's premature.
  Revisit only if volume grows into the thousands.

---

## Reference docs

- `DEVELOPER_GUIDE.md` — **hands-on "how to change the app" guide for developers** (near-beginner,
  task-oriented): setup, request-lifecycle, a file-by-file map, and step-by-step cookbook recipes
  (add a field / endpoint / page / stage / role / automation / styling), the traps, testing & ship
  steps. A designed web version is published as an artifact
  (https://claude.ai/code/artifact/619337c6-7d0c-49bc-8531-945e4d5ba4a9). Keep both in sync.
- `USER_GUIDE.md` — **non-technical guide for the FinAxis team & CEO**: the 8-phase flow,
  traffic lights, per-role daily routine, screen-by-screen reference, common tasks, FAQ.
  Keep it updated when user-facing behaviour changes.
- `docs/quick-reference.html` — one-page A4 desk sheet (print with Ctrl+P). Verified to fit
  exactly one page; re-check with a print-to-PDF page count if you add to it.
- A designed web version of the guide is published as an artifact (link at the top of
  `USER_GUIDE.md`). It extends the app's own tokens — navy `#0d1b2a`, blue `#0b5cad`,
  green `#12a150` — and reuses the exact traffic-light values so paper, screen and app agree.
- `docs/video-scripts.md` — click-by-click scripts for 6 training-video clips + a live-session
  agenda. Note it warns not to film until the app is on the office server (the URL is on screen).
- `README.md` — setup, features, roles/permissions table
- `DEPLOYMENT.md` — Tailscale/Funnel + Windows service + data folder, NAS backup & restore drill,
  and the archive-an-old-case procedure
- `docs/WC-Loan-Case-Management-System.md` — the original 12-section business design spec
  (workflow map, SOP, RACI, SLA matrix, CRM schema). The source of truth for *what* the
  system should do.

## Backups

`npm run backup` → consistent DB snapshot via `VACUUM INTO` (WAL-safe, keeps 30) **plus** a
mirror of `uploads/`. Attachments live outside the database — a DB-only backup loses them.
Target = `argv[2]` > `BACKUP_DIR` > `server/backups`; it **exits non-zero** if that target is
unreachable, so a failed nightly task is visible instead of silently backing up nothing.
**Live value: `BACKUP_DIR=C:/FinAxisLOS/backups`** (moved out of the code folder 18 Dec 2026
alongside `DATA_DIR`; repoint at the NAS share when it arrives). The project folder now holds
**no** database, attachments or backups — only code, plus a gitignored `dev-data/` for `dev:safe`.
The uploads mirror is **incremental** (`cpSync force:false`) — uploads are write-once and
UUID-named, so "already there" means "identical"; only the day's new files cross the network.
Keep the asymmetry: 30 timestamped DB snapshots, **one** uploads mirror. Snapshot names carry
milliseconds + a counter because `VACUUM INTO` refuses to overwrite an existing file.
`automation.js` warns Admin (🔔, deduped `disk:low`) when free space drops under `DISK_WARN_GB`
(20) — it and `GET /api/storage` share `storageStats()` from `db.js`.

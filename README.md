# Finaxis — Working Capital Loan Case Management System

A full-stack Loan Origination System (LOS) that tracks every Working Capital loan case from **Lead → Profiling → Underwriting → Bank Submission → Sanction → Documentation → Disbursement → Post-Disbursement** across a **39-stage workflow** with automatic SLA traffic-lights.

Built from the design blueprint in [`docs/WC-Loan-Case-Management-System.md`](docs/WC-Loan-Case-Management-System.md).

> 👉 **Using the system (non-technical): see [USER_GUIDE.md](USER_GUIDE.md)** — the complete
> lead-to-disbursement flow, what each role does, and how to run every common task.

## Stack
- **Frontend:** React 18 + TypeScript + Vite + React Router (custom design system, no UI framework)
- **Backend:** Node.js + Express REST API
- **Database:** SQLite via Node's built-in `node:sqlite` (zero native dependencies)

## Quick start

```bash
# 1. Install everything (root + server + client)
npm run install:all

# 2. Seed the database with 25 realistic demo cases
npm run seed

# 3. Run the app (starts API on :4000 and UI on :5173)
npm run dev
```

Then open **http://localhost:5173**.

> Run `npm run seed` again any time to reset the demo data to a clean state.

## Login

The app is protected by password-based authentication. All demo users share the password **`finaxis@123`**. Use the quick-login chips on the sign-in page, or any of these emails:

| Role | Email |
|---|---|
| CEO | `ceo@finaxis.co.in` |
| Credit Head | `suresh@finaxis.co.in` |
| Credit Manager | `priya@finaxis.co.in` |
| Relationship Manager | `sunil@finaxis.co.in` |
| CA | `deepak@finaxis.co.in` |

**Security notes:**
- Passwords are hashed with **scrypt** (`node:crypto`); tokens are HMAC-signed and expire after 12h.
- Set a strong `AUTH_SECRET` environment variable in production (defaults to a dev value otherwise).
- Change the demo passwords before any real deployment.

## Automation & alerts

The server runs a rules engine on a timer (no external cron). Alerts appear in the 🔔 bell for
the right person and are emailed if SMTP is configured.

| Rule | Trigger | Who's alerted |
|---|---|---|
| SLA breach | stage past its SLA | the stage's owner (🟠 / 🔴) |
| Escalation ladder | breach → +1 day → +2 days | L1 manager → L2 dept head → L3 Business Head/CEO |
| Approval pending | >4h awaiting sign-off | Credit Manager + Credit Head |
| Missing documents | doc phase >1 day with pending items | the RM |
| Client/bank follow-up | waiting >2 days | the owner (2-day cadence) |
| Query overdue | past expected resolution date | the responsible person |
| Daily pending report | 09:00 daily | every user, their own list |

Alerts are **de-duplicated** (`dedupe_key` + cooldown) so nothing spams; escalations fire once per
level and reset when a case moves stage.

**Email is optional.** With no SMTP configured, messages are written to `server/data/mail.log`
and everything else works normally. To turn on real delivery, add to `server/.env`:
```
SMTP_HOST=smtp.gmail.com      # or smtp.office365.com / smtpout.secureserver.net
SMTP_PORT=587
SMTP_USER=you@finaxis.co.in
SMTP_PASS=your-app-password
SMTP_FROM=FinAxis LOS <noreply@finaxis.co.in>
APP_URL=http://your-server:4000
```
Tuning: `AUTOMATION_INTERVAL_MIN` (default 10), `DIGEST_HOUR` (default 9).
Admins can trigger a run immediately: `POST /api/automation/run`.

## Roles & permissions

Every action is enforced **server-side** by role (the UI just hides what you can't do):

| Action | Who can do it |
|---|---|
| View everything | All logged-in users |
| Advance a stage | The role that **owns** that stage, or a manager (Credit Manager/Head, CEO, Business Head, Admin) |
| Grant management approval | Credit Manager, Credit Head, CEO, Business Head, Admin |
| Reject a case | Credit Manager, Credit Head, CEO, Business Head, Admin |
| Create a case | Admin, CEO, Business Head, Sales Head, Credit Head, Credit Manager, RM, Ops |
| Delete a case / client | **Admin only** |
| Manage users | **Admin only** |

So, e.g., an RM can't advance an underwriting stage owned by a CA, and only Ops (or a manager) can advance the disbursement stages.

**User management** (Admin → *User Management* in the sidebar, Admin role only): add staff, edit name/role/department, reset passwords, and activate/deactivate accounts — all from the UI. An admin can't deactivate or demote their own account (prevents lockout).

## Features

| Area | What it does |
|---|---|
| **CEO Dashboard** | 12 KPI tiles, pipeline funnel (₹ value), live escalations, RM / bank / industry charts |
| **Cases** | Filterable case list (status, RM, urgency, search) + New Case creation |
| **Case File** | Full client profile, financials (DSCR/TOL-TNW/MPBF/DP), promoters, 39-stage stepper, subtask checklist, document tracker with **file attachments**, query log, audit trail. Advance stages, grant approvals, reject, and **edit client/case details**. |
| **Kanban** | 8-lane board of active cases, color-coded by traffic light |
| **Clients** | Client master with financials, banking, and their cases |
| **Query Management** | Bank / Client / Internal queries with overdue tracking |
| **Reports & MIS** | RM performance, CA productivity, bank performance, conversion funnel, TAT, aging, pending documents |
| **Workflow & SLA** | The 39-stage SLA & ownership matrix, traffic-light legend, live automation rules status |
| **Alerts (🔔)** | Automatic SLA-breach alerts, escalation ladder, document/follow-up reminders, overdue queries, daily pending report |

### Traffic-light SLA engine
Computed automatically from each case's SLA due date and stage:
🟢 On Time · 🟡 Due Today · 🟠 Delayed (1–3d) · 🔴 Critical (>3d) · ⚫ Waiting for Client · 🔵 Waiting for Bank · 🟣 Management Approval.
External waits (client/bank) pause the internal SLA clock; approval gates block stage advancement.

### Role switcher
Top-right dropdown switches the acting user (CEO, Credit Head, Credit Manager, RM, CA, Ops, Legal…) — no login required for this build.

## Project structure

```
Wc_LoanAndcaseManagement/
├── docs/                     # Design blueprint (SOP, schema, RACI, SLA matrix…)
├── server/
│   └── src/
│       ├── stages.js         # The 39-stage workflow definition + subtasks
│       ├── status.js         # Traffic-light / SLA computation
│       ├── db.js             # SQLite schema (node:sqlite)
│       ├── seed.js           # 25 demo cases across the pipeline
│       └── index.js          # Express REST API
└── client/
    └── src/
        ├── pages/            # Dashboard, Cases, Kanban, CaseDetail, Clients, Queries, Reports, Workflow
        ├── components.tsx    # Shared UI (traffic lights, KPI cards, bars…)
        ├── store.tsx         # Current-user context
        └── api.ts            # Fetch client + INR/date formatters
```

## API (selected endpoints)
- `GET /api/dashboard` — CEO KPIs, funnel, escalations, charts
- `GET /api/cases` — list with filters (`?rm=&light=&urgency=&q=&active=true`)
- `GET /api/cases/:id` — full case file
- `POST /api/cases/:id/move` — advance / set stage (recomputes SLA, seeds subtasks)
- `POST /api/cases/:id/approve` — clear a management-approval gate
- `GET /api/kanban` · `GET /api/queries` · `GET /api/clients` · `GET /api/reports/:type`

## Production / deployment

For running this 24/7 on an office server behind **Tailscale**, see **[DEPLOYMENT.md](DEPLOYMENT.md)**.

Quick production run (single process serves UI + API on one port):
```bash
npm run build     # build the React UI
npm start         # serves everything on http://localhost:4000
```
- Config lives in `server/.env` (`PORT`, `AUTH_SECRET`) — copy `server/.env.example` to start.
- Add/replace users without touching data: `cd server && npm run set-user -- <email> "<Name>" <Role> <password>`
- Back up the database: `npm run backup` (consistent snapshot to `server/backups/`).
- Admin login: `info@finaxis.co.in` / `Finaxis@Admin2026` (change it — see DEPLOYMENT.md).

## Notes
- **Document attachments:** upload PDF / JPG / PNG / WEBP / Word / Excel (max 15 MB) against any
  checklist row. Files are stored in `server/data/uploads` under generated names and are **only**
  downloadable through an authenticated endpoint — never served statically. `npm run backup` mirrors them.
- **Editing:** "✏️ Edit Client" and "✏️ Edit Case" on the case Overview tab (and on a client's page).
  The API uses a strict field allowlist, so workflow fields (stage, outcome) can't be changed this way.
- **Delete from the UI:** cases (case file → 🗑 Delete, or the trash icon in the list) and clients
  (trash icon in the clients list; also removes their cases). Use this to clear demo data when ready.
- `npm run seed` is **demo-only** and wipes all data — never run it in production.
- SLA due dates are computed on calendar hours for simplicity (a production build would use business-hours calendars).
- Data persists in `server/data/app.db`.

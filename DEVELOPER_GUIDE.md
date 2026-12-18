# Developer Guide — FinAxis Working Capital LOS

**Who this is for:** anyone on the FinAxis team who wants to *change* the app — add a field,
add a screen, tweak a rule, fix a bug — even if you've never opened this codebase before.
It assumes you can read a bit of JavaScript and run commands in a terminal, but it does **not**
assume you know this project. Every common change has a step-by-step recipe with the exact files
to touch.

> **New here? Read in this order:** 1) *Before you start* → 2) *Set it up and run it* →
> 3) *How the app is wired* → then jump to the *Cookbook* recipe for the change you want to make.
> Keep *Rules you must not break* open in another tab the first few times.

**Other docs (and when to use them):**
- **CLAUDE.md** — dense architecture + conventions reference (great once you know the project).
- **README.md** — quick setup + feature list.
- **USER_GUIDE.md** — for non-technical staff (how to *use* the app, not change it).
- **DEPLOYMENT.md** — putting it on the office server (note: its email section is stale — see *Email*).
- **docs/WC-Loan-Case-Management-System.md** — the original business design (the *what* and *why*).

---

## 1. Before you start — the mental model

**What the app is.** An internal Loan Origination System: it tracks each SME working-capital loan
case through a **39-stage workflow**, shows SLA "traffic lights", enforces role-based permissions,
generates credit documents, and lets external partner firms request documents. Built for a *small*
team (<20 users, <10 cases/month). **Simplicity is a feature** — don't add heavy infrastructure.

**The whole system is a folder.** There is no database server, no Docker, no cloud account. The app
is: this folder + a single SQLite file (`app.db`) + an uploads folder (`uploads/`). To deploy, you
literally copy the folder and run it.

Both live in the **data folder**, which `db.js` owns and exports as `DATA_DIR`. It defaults to
`server/data/` — that's what you get on a fresh clone — but `DATA_DIR` in `server/.env` can move it
anywhere. On the office machine it is `C:/FinAxisLOS/data`, *outside* the code folder, so deploying
copies code only and never touches live data. **Never re-derive these paths yourself** — import
`DATA_DIR` / `UPLOAD_DIR` / `DB_PATH` from `db.js`, or your code will quietly read a different
folder than the server does.

**The tech, and why it's deliberately tiny (9 runtime dependencies total):**

| Part | What we use | Why |
|---|---|---|
| Frontend | React 18 + TypeScript + Vite + React Router | Standard, fast dev server |
| Backend | Node 24 + Express 4 | Minimal web server |
| Database | **`node:sqlite`** (built into Node) | No compiler/build step to install |
| Passwords | `crypto.scrypt` (built in) | No native `bcrypt` build |
| Login tokens | `crypto.createHmac` (built in) | ~40 lines, no `jsonwebtoken` |
| Uploads | `multer` | File upload handling |
| Email | `nodemailer` (fallback) + Microsoft Graph | Tenant blocks basic SMTP |
| PDF text | `pdfjs-dist` | KYC autofill reads PDF text |
| Service | `node-windows` | Run as a Windows service |

Extra backend deps: `cors`. Frontend: just `react`, `react-dom`, `react-router-dom`. Styling is
hand-written CSS (no Tailwind). Charts are CSS/SVG (no Chart.js). **Don't "modernise" these choices
without a strong reason** — each avoids a build tool or native compile that would complicate the
"copy folder → run" deployment.

### ⭐ The #1 gotcha (read this twice)

There are **two ways to run the app** and confusing them wastes hours:

- **Development:** `npm run dev` → open **http://localhost:5173**. Changes to `client/src` appear
  **instantly** (hot reload). The API runs on `:4000`. **Always develop here.**
- **Production:** `npm start` → everything on **http://localhost:4000**. This serves the
  **pre-built** `client/dist` folder. **Editing `client/src` changes nothing** until you run
  `npm run build`. Pressing Ctrl+F5 won't help — it's not a browser cache issue.

> If you edited the frontend and "nothing changed," you're probably on :4000 without rebuilding.

### ⭐ The #2 gotcha — port 4000 is taken (office machine only)

> **On your own laptop, skip this section** — nothing holds :4000 there, so plain `npm run dev` is
> the right command. See **§2b** for setting up on a new machine. This applies to the office machine
> that serves the team.

The live app now runs as the **FinaxisLOS Windows service**, which holds port 4000 permanently.
So on this machine **both `npm start` and `npm run dev` fail** with `EADDRINUSE` — it's the dev
script's API half that clashes; Vite itself is fine.

Use **`npm run dev:safe`** instead:

```bash
npm run dev:safe                  # API :4001 + UI :5173, with its OWN throwaway database
npm run dev:safe -- --live-data   # ...against the REAL database and uploads instead
npm run dev:safe -- --port 4002   # ...on a different API port
```

The live app keeps serving staff on :4000 the whole time. By default the dev server gets its own
`DATA_DIR` (`dev-data/`, gitignored), so test cases and junk uploads never touch real client data —
delete that folder any time to start clean. On a fresh dev database it creates a dev-only login,
**`dev@finaxis.co.in` / `dev1234`** (in the dev database only, never the live one).

If you'd rather use the old workflow, stop the service first from an **admin** PowerShell:
`Stop-Service finaxislos.exe`, then `npm run dev`, then `Start-Service finaxislos.exe` when done —
but the app is offline for everyone while you work.

⚠️ **Careful with `client/.env.local`.** Vite reads it at **build** time as well as in dev, so a
`VITE_API_BASE` left in there gets baked into the production bundle and breaks the real app while
looking fine on your machine. One such file (pointing at an ASP.NET experiment on :5175) was
deleted on 18 Dec 2026. With no override, `api.ts` falls back to `/api` — the Vite proxy in dev,
the same origin in production — which is what you want. If you ever do need one, build with
`VITE_API_BASE= npm run build`. `dev:safe` is immune: it sets the variable in the environment,
which Vite prioritises over `.env.local`.
> Use **:5173** while developing.

---

## 2. Set it up and run it

**Prerequisites:** [Node.js 24+](https://nodejs.org) (includes `npm`). Nothing else — no database,
no compiler.

```bash
# 1. Install all dependencies (root + server + client)
npm run install:all

# 2. Start the dev servers (frontend :5173 with hot reload + API :4000)
npm run dev
# → open http://localhost:5173
```

**First login.** You need a user in the database. If the DB is empty, create an admin from the
server folder:

```bash
cd server
npm run set-user -- you@finaxis.co.in "Your Name" Admin YourPassword123
```

Then log in at :5173 with that email + password.

**Other useful commands (run from the project root):**

```bash
npm run build     # build the frontend into client/dist (needed before npm start)
npm start         # run in production mode on :4000 (serves the built frontend)
npm run backup    # snapshot the database + mirror uploads (see §8)
npm run seed      # ⚠️ WIPES ALL DATA and loads demo data. NEVER run in production.
```

**Server-only scripts (run from `server/`):**

```bash
npm run set-user -- <email> "<Name>" <Role> <password>          # create/update a staff login
npm run set-partner-user -- <email> "<Name>" "<Partner>" <pw>   # create a partner-firm login
npm run service:install                                          # install as a Windows service (admin)
node src/scripts/load-employees.js [--apply]                     # load the real team (dry-run without --apply)
```

**Config lives in `server/.env`** (create it if missing). See the [full list](#env) in the appendix.
The one that always matters: `AUTH_SECRET` (any long random string — it signs login tokens).

### 2b. Setting up on a brand-new machine (onboarding a developer)

Everything above assumes you are on the office machine. Here is the whole process on a fresh laptop.
**All you need is read access to the GitHub repo** — no files are hand-copied from anywhere.

```bash
git clone https://github.com/KS-Hrishi/finaxis-los.git
cd finaxis-los
npm run install:all                                  # ~70 packages, no compiler

cd server
npm run set-user -- dev@finaxis.co.in "Your Name" Admin somepassword123
cd ..

npm run dev                                          # → http://localhost:5173
```

That is the complete setup, verified end to end on a clean clone: it boots with **no `server/.env`
at all**, creates its own database and `uploads/` folder on first run, and signs you in. Optionally
run `npm run seed` first for 25 demo cases to click around in (demo logins all use `finaxis@123`).

**Use plain `npm run dev` here, not `dev:safe`.** The #2 gotcha above is specific to the office
machine, where the `FinaxisLOS` service owns port 4000. On your own laptop nothing holds :4000, so
the normal command works and `dev:safe` is irrelevant.

**What you deliberately do NOT receive, and must never ask for:**

| Not copied | Why |
|---|---|
| `server/.env` | Holds the Graph client secret and `AUTH_SECRET`. The app runs fine without it. |
| `app.db` / `uploads/` | Real client financials and KYC documents. Develop against seeded demo data. |
| `docs/*.docx` | Real borrower One Pagers — gitignored, so a clone simply won't have them. |

> ⚠️ **If you ever do put real credentials in a dev `.env`, set `EMAIL_ALERTS=off`.** The automation
> engine runs every 10 minutes, and a dev machine with live Graph keys will email real staff.

**Working on the .docx importer without the real fixtures:** generate one. Enter a client's One Pager
data in the app, hit **⬇ Word**, and feed the result back through **⬆ Import from .docx** — the export
is built to round-trip through the importer, so it is a valid fixture. Don't ask for a client's file.

**If `npm run install:all` or `npm run dev` fails immediately**, check `node -v` first. This app needs
**Node 24+** because the database is Node's built-in `node:sqlite`. Older versions fail while merely
*loading* the module — before any app code runs — which is why `npm run dev/start/seed/backup` first
run `src/scripts/check-node.js` and stop with a plain-English message instead of
`Cannot find module 'node:sqlite'`.

---

## 3. How the app is wired

### The request lifecycle (follow one click through the system)

When you click something in the browser, here's the round trip:

```
 Browser (React page, e.g. Cases.tsx)
   │  calls api.get('/cases')            ← client/src/api.ts adds the login token
   ▼
 Express server (server/src/index.js)
   │  1. requireAuth  — checks the token           (auth.js)
   │  2. partner gate — blocks partner accounts from internal routes
   │  3. the route handler runs
   │       • checks permission                     (permissions.js)
   │       • reads/writes the database             (db.js → SQLite)
   │       • computes traffic lights, etc.         (status.js)
   ▼
 Sends JSON back → React updates the screen
```

**Two mental anchors:**
- **`server/src/index.js` is the whole backend.** Almost every API route lives in this one ~1600-line
  file. When you need "the endpoint for X," search `index.js` for the URL (e.g. `/api/cases`).
- **`client/src/pages/*.tsx` is one file per screen.** The sidebar item "Cases" → `pages/Cases.tsx`.

### How login works (so permissions make sense)

1. You POST email+password to `/api/auth/login`. The server checks the password (scrypt) and returns
   a **token** — a signed string containing your `{ id, name, roles }`.
2. The browser stores the token (`localStorage`) and sends it on every request as
   `Authorization: Bearer <token>` (handled for you in `api.ts`).
3. `requireAuth` verifies the signature and attaches `req.user` (with `req.user.roles`, an **array**).

### Multi-role users — the thing that trips everyone

In a small firm one person wears many hats (the CEO is also CreditHead, RM, etc.). So a user has
**many roles**, stored as a comma-separated string (`users.roles`, e.g. `"CEO,CreditHead,RM"`).
`users.role` is just the *primary* one for display.

> **Every permission check must look at the whole set.** Use **`req.user.roles`** (the array),
> never `req.user.role`. Getting this wrong silently locks people out or lets them do too much.

### Where the data is

Inside `DATA_DIR` (default `server/data/`, office machine `C:/FinAxisLOS/data`):

- **`app.db`** — the SQLite database (all tables). Uses WAL mode, so you'll also see `-wal`/`-shm`.
- **`uploads/`** — the actual uploaded files, stored under random UUID names. File *metadata* is in
  the DB; the *bytes* are here. (A DB-only backup would lose attachments — that's why
  `npm run backup` mirrors both.)
- **`mail.log`** — only when no email credentials are configured; the fallback delivery trace.

Get these paths from `db.js` (`DATA_DIR`, `UPLOAD_DIR`, `DB_PATH`) — never rebuild them with
`join(__dirname, ...)`, or a `DATA_DIR` override will leave your code pointing at the wrong folder.

The schema and all tables are defined in **`server/src/db.js`**. It runs on every server boot and is
**idempotent** — safe to run repeatedly; it only adds what's missing.

---

## 4. The file-by-file map

You rarely need all of these at once. Skim it, then come back when a recipe says "edit X."

### Backend — `server/src/`

| File | What it does | You'll touch it to… |
|---|---|---|
| **`index.js`** | The Express app + **all API routes** (~1600 lines). | Add/change any endpoint. |
| **`db.js`** | The SQLite schema (`SCHEMA` string) + boot migrations (`initSchema`). Exposes `db`. | Add a table/column. |
| **`config.js`** | Loads `server/.env` into `process.env`. **Imported first** in `index.js`. | Rarely. |
| **`auth.js`** | Password hashing (`hashPassword`/`verifyPassword`), token sign/verify (`issueToken`/`verifyToken`), and the `requireAuth` middleware. | Change auth/token rules. |
| **`permissions.js`** | The role matrix. `ROLES`, `can.*` (approve/reject/create/edit/delete/manageUsers/advance), `globalPerms`, `caseCaps`, `requirePerm`, `requirePartner`. | Add a role or change who can do what. |
| **`status.js`** | Traffic-light logic. `computeLight` (case light), `LIGHTS`, `daysInStage`, `caseAge`, and the pendency SLA (`pendencyLight`, `PENDENCY_LIGHTS`). **Computed, never stored.** | Change how lights/SLAs are decided. |
| **`stages.js`** | The **39 stages** (`STAGES`), their phases (`PHASES`), Kanban columns (`KANBAN_COLUMNS`), and per-stage checklists (`STAGE_SUBTASKS`). `stageBySeq`, `MAX_SEQ`. | Add/edit a workflow stage or checklist. |
| **`automation.js`** | The background engine (runs every 10 min via `setInterval`). `runAutomation` (SLA breaches, escalations, missing docs, follow-ups, overdue queries, pendency breaches), `runDailyDigest`, `runWeeklyDigest`, `startAutomation`. | Add an automated alert. |
| **`mailer.js`** | Sends email. Auto-picks **Graph → SMTP → log file**. `sendMail`, `mailMode`, `mailConfigured`. | Change email behaviour. |
| **`ratelimit.js`** | In-memory login throttle (per-account lockout + per-IP cap). `checkLogin`, `recordFailure`, `recordSuccess`. | Tune login protection. |
| **`cma.js`** | CMA / Tandon-framework financial math (working-capital gap, MPBF, ratios). `buildCma`, `deriveYear`, `withGrowth`. | Change financial calculations. |
| **`extract.js`** | KYC autofill: reads a PDF's text layer and regex-detects PAN/GSTIN/etc. `extractFromFile`, `extractFields`. | Improve autofill. |
| **`zip.js`** | Hand-rolled ZIP builder (no dependency). `buildZip`. | Rarely (bulk downloads use it). |
| **`agreement.js`** | The partner **Data Sharing Agreement** text + `DSA_VERSION`. | Edit the DSA / bump its version. |
| **`seed.js`** | Wipes the DB and loads demo data. **Demo only.** | Change the demo dataset. |
| **`scripts/set-user.js`** | CLI to create/update a staff login. | — |
| **`scripts/set-partner-user.js`** | CLI to create a partner-firm login. | — |
| **`scripts/backup.js`** | DB snapshot (`VACUUM INTO`) + uploads mirror. | — |
| **`scripts/load-employees.js`** | Loads the real team roster (dry-run unless `--apply`). | — |
| **`scripts/service-install.js` / `-uninstall.js`** | Install/remove the Windows service. | — |

### Frontend — `client/src/`

| File | What it does |
|---|---|
| **`main.tsx`** | React entry point — mounts `<App/>`. |
| **`App.tsx`** | Routing, the sidebar + top bar (`Shell`), the auth **gate** (login → forced password change → partner portal → main app), and the nav/icon lists. |
| **`api.ts`** | The fetch wrapper. `api.get/post/patch/del`, token handling, `downloadFile`, `downloadCSV`, and formatters (`inr`, `fmtDate`, `fmtDateTime`, `fmtBytes`). **All server calls go through here.** |
| **`auth.tsx`** | Auth context. `useAuth()` gives you `{ user, perms, login, logout, refresh }`. |
| **`store.tsx`** | App-wide data store for internal pages. `useStore()`. |
| **`types.ts`** | All TypeScript interfaces (`CaseRow`, `Client`, `Pendency`, …). Update when the API's shape changes. |
| **`components.tsx`** | Shared UI bits: `Light`, `LightDot`, `SlaLight`, `Pill`, `Kpi`, `Bar`, `Card`, `Spinner`, `Empty`, `PendencyTimeline`. |
| **`Toast.tsx`** | Toasts + a promise-based `confirm()`. `useToast()` → `success()/error()/confirm()`. **Use instead of `alert()`/`confirm()`.** |
| **`styles.css`** | **All styling.** CSS variables (colors/brand) at the top; component styles below. |
| **`Notifications.tsx`** | The 🔔 notification bell. |
| **`ChangePassword.tsx`** | Self-service + forced password-change modal. |
| **`EditModals.tsx`** | Edit-client and edit-case modals. |
| **`Financials.tsx`** | The multi-year financials editor (feeds the CMA). |
| **`Promoters.tsx`** | Promoter/director CRUD editor. |
| **`Mis.tsx`** | MIS report view (daily/weekly/monthly). |
| **`Autofill.tsx`** | KYC autofill panel (upload a PDF → suggested field values). |
| **`vite-env.d.ts`** | Type declarations so `.css` imports don't error. Don't delete. |

**Pages — `client/src/pages/` (one per screen):** `Login`, `Dashboard`, `Cases`, `CaseDetail`,
`CaseDocument` (generated Credit Note / CMA / Project Report / registers), `CasePrint`, `Clients`,
`Kanban`, `Workflow`, `Queries`, `Users`, `Reports`, `PartnerInbox` (internal partner queue + admin),
`PartnerPortal` (the external connector-firm screen).

---

## 5. The Cookbook — how to make common changes

Each recipe lists the **exact files** and steps. Do them top to bottom. After any change, run the
checks in [§6](#test) before shipping.

### Recipe A — Add a new field (e.g. a new column on a case)

Say you want to store a **`referral_source`** on each case and show/edit it. A field touches the
database, the API, and the UI. Do all layers or it won't fully work.

**1. Add the column to the database** — `server/src/db.js`, inside `initSchema()`, using the
`addColumn` helper (it's safe to run every boot; it only adds if missing):

```js
addColumn('cases', 'referral_source', 'referral_source TEXT');
```
> **What's a migration?** The database was created before your new column existed. `addColumn` is a
> tiny "migration": on boot it checks if the column is there and adds it if not — without touching
> existing data. **Never** change a column in a way that drops data; production data is live.

**2. Let the API save it** — `server/src/index.js`, find the case PATCH endpoint
(`app.patch('/api/cases/:id'`, ~line 364) and add your field to the **`allowed`** list:

```js
const allowed = [
  'bank', 'rm_id', /* …existing… */ 'fee_amount', 'fee_received',
  'referral_source',   // ← add here
];
```
> **Why the allowlist matters (security).** The edit endpoint only writes fields in this list. It
> exists to stop someone editing protected workflow fields (like `current_stage_seq` or `outcome`)
> through the edit API. **Keep the allowlist** — add your field to it deliberately.

**3. Add it to the TypeScript type** — `client/src/types.ts`, on the relevant interface
(e.g. `CaseRow` / `CaseDetail`):

```ts
referral_source?: string;
```

**4. Show it and let users edit it** — in the edit modal (`client/src/EditModals.tsx`,
`EditCaseModal`) add an input bound to the field, and in the page that displays it
(`client/src/pages/CaseDetail.tsx`) render it. Follow the pattern of a field that's already there
(e.g. `remarks`) — copy it and rename.

**5. Test** ([§6](#test)): `tsc --noEmit`, then run `npm run dev` and try editing a case.

---

### Recipe B — Add a new API endpoint

Say the frontend needs "list all cases for one client." Endpoints live in `server/src/index.js`.

```js
// GET /api/clients/:id/cases  — cases belonging to one client
app.get('/api/clients/:id/cases', (req, res) => {
  const rows = db.prepare('SELECT * FROM cases WHERE client_id=? ORDER BY id DESC')
    .all(Number(req.params.id));
  res.json(rows);
});
```

Key points:
- **Everything under `/api` already requires login** (`app.use('/api', requireAuth)` runs first), so
  `req.user` is available.
- **Guard sensitive actions** with a permission check. For role-only gates use the middleware factory:
  ```js
  app.post('/api/something', requirePerm(can.manageUsers), (req, res) => { /* Admin only */ });
  ```
- **Always use prepared statements** (`db.prepare('… WHERE id=?').get(id)`) — never build SQL by
  string-concatenating user input.

**Call it from the frontend** via `api.ts`:
```ts
const cases = await api.get<CaseRow[]>(`/clients/${clientId}/cases`);
```
(`api.get` automatically prefixes `/api` and adds the token.)

> **Rule:** hiding a button is **not** security. If only admins should do something, guard the
> **API** (as above) *and* hide the UI — never just hide the UI.

---

### Recipe C — Add a new page (screen)

Say you want a "Reports → Aging" screen.

1. **Create the page** — `client/src/pages/Aging.tsx`, exporting a default component:
   ```tsx
   export default function Aging() {
     return <div><h2>Aging</h2>{/* … */}</div>;
   }
   ```
2. **Add a route** — `client/src/App.tsx`, import it and add a `<Route path="/aging" element={<Aging/>} />`
   next to the others.
3. **Add a sidebar item** — in `App.tsx` there's a `NAV` array (and an `ICONS` map of inline SVGs).
   Add an entry with a label, path, and icon key. Follow an existing entry.
4. **Guard it if needed.** If the page is role-restricted, check `perms` from `useAuth()` to hide the
   nav item **and** protect its API endpoints (see Recipe B).

---

### Recipe D — Add or change a workflow stage / its checklist

The 39 stages *are* the process, defined in **`server/src/stages.js`**.

- Each entry in **`STAGES`** has: `seq` (order — this is the identity), `name`, `phase`, `ownerRole`
  (which role owns/advances it), `slaHours`, `wait` (`none`/`client`/`bank`), and `approval` (a flag).
- The per-stage checklist items are in **`STAGE_SUBTASKS`** (keyed by `seq`).

To **edit** a stage, change its object. To **add** one, insert it and renumber `seq` carefully —
**stage order is the workflow**, and cases store their position as `current_stage_seq`. Changing
sequence numbers on a live database means existing cases now point at a different stage, so think
before renumbering in production (usually you append new stages at the end, or edit in place).

> Owner roles here connect to permissions: a stage can only be advanced by someone holding its
> `ownerRole` or a supervisor role (see `can.advance` in `permissions.js`).

---

### Recipe E — Add a role or change who can do what

Roles and the permission matrix live in **`server/src/permissions.js`**.

- **The list of valid roles** is `ROLES`. To add a role, add its name here (and it becomes selectable
  in the user-management UI).
- **Who can approve/reject/advance** is driven by the `SUPERVISORS` set; **who can create cases** by
  `CREATORS`; **delete/manage users** is Admin-only in `can.delete`/`can.manageUsers`.
- To change a rule, edit the relevant `can.*` function. Example — let `SalesHead` delete cases:
  ```js
  delete: (roles) => any(roles, (r) => r === 'Admin' || r === 'SalesHead'),
  ```
- `globalPerms` is what the client receives to show/hide UI; `caseCaps` computes per-case buttons.

> **`Partner` is intentionally NOT in `ROLES`.** External connector users get the `Partner` role,
> which can never satisfy an internal check. Don't add it to `ROLES`.

---

### Recipe F — Change a traffic light / SLA rule

All light logic is in **`server/src/status.js`** and is **computed on the fly, never stored**.

- **Case lights:** `computeLight(caseRow)` returns a key (`on_time`, `due_today`, `delayed`,
  `critical`, `client`, `bank`, `approval`, `done`). The precedence and thresholds (e.g. ">72h over =
  critical") are right here — edit the numbers or order.
- **The label/emoji for each** light is in the `LIGHTS` object.
- **Pendency SLA** (partner document requests): `pendencyLight(p)` + `PENDENCY_LIGHTS`, tunable via
  `PENDENCY_SLA_HOURS` (default 48) and `PENDENCY_SLA_WARN_HOURS` (default 12) in `.env`.

Because lights are computed, your change takes effect everywhere at once — no data migration needed.

---

### Recipe G — Add an automated alert

The background engine is **`server/src/automation.js`**, running every 10 minutes. Inside
`runAutomation()` there are numbered rules (SLA breach, escalation ladder, missing docs, follow-ups,
overdue queries, pendency breaches). To add one, follow an existing rule and use the `notify(...)`
helper:

```js
if (/* your condition */) {
  notify({
    userId: someUser.id, caseId: c.id, type: 'my_alert', severity: 'warning',
    title: '…', body: '…',
    dedupeKey: `myalert:${c.id}`, cooldownHours: 24,   // ← prevents re-spamming every 10 min
  });
}
```

> **Always set a `dedupeKey`.** The loop runs every 10 minutes; the dedupe key + cooldown stop the
> same alert firing over and over. Emails only go out if `EMAIL_ALERTS=on` (see *Email*).

---

### Recipe H — Change branding, colors, or styling

**All styling is in `client/src/styles.css`.** The top of the file is a `:root` block of CSS
**variables** — change a color in one place and it updates everywhere:

```css
:root {
  --brand: #0b5cad;          /* primary blue */
  --accent: #12a150;         /* green */
  --sidebar: #0d1b2a;        /* navy sidebar */
  /* traffic-light colors: --l-green, --l-red, --l-orange, … */
}
```

Component styles are below, grouped by area. For **numeric table columns**, put the class `num` on
**both** the `<th>` and its `<td>`s (one rule handles right-alignment + tabular figures). For
print/PDF pages, reuse the `.print-page` / `.pr-*` classes.

---

### Recipe I — A partner-portal change (worked example)

The partner feature spans backend + frontend, all scoped to a partner firm. Files:
- **Backend:** partner routes are in `index.js` under `/api/partner/*`, guarded by `requirePartner`
  (and `requireAgreement` for data routes). Every query is scoped by a `partner_id` **resolved from
  the database** (`partnerIdOf`), never trusted from the token. Tables: `partners`, `case_partners`
  (the share = visibility), `pendencies`, `pendency_files`, `pendency_events`, `partner_agreements`.
- **Frontend:** `pages/PartnerPortal.tsx` (external screen, rendered outside the internal store),
  `pages/PartnerInbox.tsx` (internal queue + admin), and the pendency tab inside `pages/CaseDetail.tsx`.

**Example — add a field to a pendency** (mirrors how the "needed by" date was added):
1. `db.js` → `addColumn('pendencies', 'my_field', 'my_field TEXT');`
2. `index.js` → accept it in the raise endpoint (`POST /api/partner/pendencies`) and include it in the
   pendency serializer (`fullPendency`).
3. `types.ts` → add `my_field?` to the `Pendency` interface.
4. `PartnerPortal.tsx` → add an input on the raise form and render it on the card.

> Partner visibility is gated on an **active share** (`case_partners`). Un-sharing a case cuts access
> to *all* its pendencies and files — keep that `EXISTS(case_partners …)` check in partner queries.

---

<a name="test"></a>
## 6. Test your change before shipping

Do these every time — they catch most mistakes in seconds.

**1. Type-check the frontend.** `npm run build` does **not** type-check (it's just `vite build`), so
run this separately:
```bash
cd client && npx tsc --noEmit
```
A clean run prints nothing. Fix any errors it lists.

**2. Build the frontend** (also proves it compiles):
```bash
npm run build
```

**3. Run it and click through** the actual change:
```bash
npm run dev   # → http://localhost:5173
```

**4. Test an API change with curl or a script.** For anything touching users/permissions, **create a
disposable test admin, use it, then delete it** — never flip flags on a real user's row (doing that
once wrongly re-triggered a forced password change on a live account). To delete a user you must
first clear the rows that reference it (foreign keys): null out `stage_history.moved_by`,
`tasks.owner_id`, `queries.responsible_id`, `documents.uploaded_by`, and delete their `notifications`.

---

## 7. Rules you must not break

These are hard-won. Each one shipped as a real bug at least once.

1. **SQLite returns `0`/`1`, not `true`/`false`.** In React, `{flag && <X/>}` renders a literal
   **"0"** on screen. Always coerce: `{!!flag && <X/>}`.
2. **Never put backticks inside the `SCHEMA` template string in `db.js`.** `SCHEMA` is a JS backtick
   string — a stray backtick (even in a SQL comment) ends the string and breaks the server silently.
3. **Always check `req.user.roles` (array), never `req.user.role`.** Users have multiple roles.
4. **Keep the PATCH field allowlists.** They're a security boundary that stops protected workflow
   fields being edited via the generic edit API.
5. **Guard the route *and* the API.** Hiding a nav item or button is not a permission — protect the
   server endpoint too.
6. **No `alert()` / `confirm()`.** Use `useToast()` → `success()`, `error()`, and the promise-based
   `await confirm({ message, danger })`.
7. **`npm run build` does NOT type-check.** Run `cd client && npx tsc --noEmit` for a real check.
8. **Migrations only add, never drop.** Use the `addColumn` helper. Production data is live.
9. **Close DB Browser for SQLite** before running the app — it locks `app.db` and the server fails to
   start with "database is locked."
10. **Uploads are served only through an authenticated endpoint** (never statically), stored under
    random UUID names, and MIME-whitelisted. Keep it that way.
11. **On mobile, a flex/grid child needs `min-width: 0`** to shrink below its content, or wide tables
    overflow the page. Test at ~390px wide: the page must never scroll sideways.

---

## 8. Ship your change (deploy)

For the office server (details in **DEPLOYMENT.md**):

```bash
# 1. Back up first — always.
npm run backup            # snapshots app.db + mirrors uploads/ (keeps 30)

# 2. Build the frontend (production serves the built files).
npm run build

# 3. Restart the app.
#    - If run manually: stop the old process, then `npm start`.
#    - If installed as a Windows service: restart the service.
```

Then open the app and verify your change on the real server. Remember prod is `:4000` and serves the
**built** frontend — if your change isn't visible, you probably skipped `npm run build`.

**Email note:** the app sends via **Microsoft Graph** (the tenant blocks basic SMTP). Config is in
`server/.env` (`GRAPH_*`). ⚠️ The Graph **client secret expires** — when it does, email dies silently.
`EMAIL_ALERTS=off` keeps alerts in the 🔔 bell without emailing (used during demos).

---

## 9. When something breaks

| Symptom | Likely cause & fix |
|---|---|
| **"database is locked"** on start | DB Browser (or another process) has `app.db` open. Close it. |
| **Frontend change doesn't appear** | You're on `:4000` (prod) without rebuilding. Use `:5173`, or run `npm run build`. |
| **A checkbox/flag shows "0" on screen** | Un-coerced SQLite boolean. Use `{!!flag && …}`. |
| **Server won't start after a `db.js` edit** | A backtick inside the `SCHEMA` string. Remove it. |
| **`npm run build` passes but types are wrong** | Build doesn't type-check. Run `cd client && npx tsc --noEmit`. |
| **Someone can't advance a stage they should** | A permission check used `req.user.role` instead of `roles`, or the stage's `ownerRole` is wrong. |
| **Emails stopped sending** | Graph client secret expired (renew in Azure), or `EMAIL_ALERTS=off`. |
| **Partner sees nothing after login** | They haven't accepted the Data Sharing Agreement, or the case isn't shared with their firm. |

---

## Appendix

<a name="env"></a>
### Environment variables (`server/.env`)

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | Server port | `4000` |
| `APP_URL` | Public URL (used in email links) | `http://localhost:4000` |
| `AUTH_SECRET` | Secret that signs login tokens — **set a long random value** | (required) |
| `EMAIL_ALERTS` | `on`/`off` — actually send alert emails | `on` |
| `GRAPH_TENANT_ID` / `GRAPH_CLIENT_ID` / `GRAPH_CLIENT_SECRET` / `GRAPH_SENDER` | Microsoft Graph email | — |
| `LOGIN_RATELIMIT` | `on`/`off` login throttle | `on` |
| `LOGIN_MAX_ATTEMPTS` / `LOGIN_LOCKOUT_MINUTES` / `LOGIN_WINDOW_MINUTES` / `LOGIN_IP_MAX` | Login-throttle knobs | 5 / 15 / 15 / 30 |
| `PENDENCY_SLA_HOURS` / `PENDENCY_SLA_WARN_HOURS` | Partner document-request SLA | 48 / 12 |
| `AUTOMATION_INTERVAL_MIN` | How often the automation engine runs | 10 |
| `DIGEST_HOUR` / `WEEKLY_DIGEST_DAY` | Daily/weekly report timing | 9 / 1 (Mon) |

### Database tables (defined in `db.js`)

`users`, `stages`, `clients`, `promoters`, `cases`, `stage_history`, `documents`, `document_files`,
`queries`, `tasks`, `financials`, `notifications` · **partner feature:** `partners`, `case_partners`,
`pendencies`, `pendency_files`, `pendency_events`, `partner_agreements`.

### Glossary

- **Case** — one loan proposal moving through the 39-stage workflow.
- **Stage / seq** — a step in the workflow; `seq` is its order number and identity.
- **Traffic light** — a computed status colour for a case or pendency (never stored).
- **Pendency** — a document request raised by a partner firm on a shared case.
- **Partner / connector firm** — an external company (e.g. Growth Financial Services) that FinAxis
  shares cases with; their users have the `Partner` role.
- **CMA** — Credit Monitoring Arrangement; the multi-year financial statement banks require.
- **Migration** — a small, safe schema change applied on boot via `addColumn` (only ever adds).

---

*Keep this guide up to date when you change user-facing behaviour or add a new pattern — the next
developer (or you in six months) will thank you.*

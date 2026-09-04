# FinAxis Loan Origination System — Complete Project Overview

*A self-contained brief for generating an audio/video walkthrough and for interview preparation.
It explains what the system is, how it's built, the engineering decisions behind it, the problems
that were solved along the way, and the trade-offs made. Written to be understood on its own,
without seeing the code.*

---

## 1. The one-paragraph summary

This is a **Loan Origination System (LOS)** built for FinAxis Wealth & Finance, a financial
consultancy in India that prepares Working Capital loan proposals for banks on behalf of small and
medium businesses. The system tracks every loan case through a **39-stage workflow** — from the
first client enquiry all the way to disbursement and post-disbursement follow-up. It enforces
service-level time limits with automatic traffic-light status, escalates delays up a management
chain without anyone having to remember, generates the actual bank-ready documents (Credit Note,
CMA, Project Report) from stored data, and gives management a live view of the whole pipeline. It's
a full-stack web application — React and TypeScript on the front end, Node.js and Express on the
back end, with a SQLite database — deliberately built with an extremely small dependency footprint
so it can run unattended on a single office machine with zero infrastructure.

---

## 2. The problem it solves

FinAxis is a loan consultancy. When an SME wants a working capital facility from a bank, FinAxis
does the heavy lifting: profiling the client, collecting documents, analysing the financials,
preparing the credit proposal, submitting it to the right bank, handling the bank's queries, and
seeing the case through to disbursement. This is a long, multi-party process with a lot of moving
parts.

Before the system, three things kept going wrong, and all three were **invisible until it was too
late**:

1. **Cases stalled silently.** A file would sit with someone who'd forgotten about it. Nobody knew
   until the client called, annoyed.
2. **Nobody could see the pipeline.** The CEO couldn't answer "what's our pipeline worth, and what's
   stuck?" without ringing round the team.
3. **The same numbers were retyped endlessly.** A client's financials went into a CMA, then a credit
   note, then a project report — by hand, each time, with the transcription errors that implies.

The system attacks each one directly: every case always has exactly one owner and one current stage
with a live clock; the whole pipeline is on one dashboard; and the documents are generated from a
single source of truth. The guiding principle became a one-liner: **"If a case slips, the system
tells someone. Then it tells their manager."**

The scale it's built for is deliberately modest — fewer than 20 users, fewer than 10 cases a month.
That number matters, because it justifies a lot of the engineering choices. This is not a system
that needs to scale to millions; it needs to be **simple, reliable, and zero-maintenance**.

---

## 3. The technology stack — and the philosophy behind it

The single most distinctive thing about this project is its **radical minimalism in dependencies**.
The entire system runs on **nine runtime dependencies**. For comparison, a typical Node project of
this scope might have several hundred.

- **Front end (3 dependencies):** React 18, TypeScript, and React Router, built with Vite. The
  styling is entirely hand-written CSS using CSS custom properties — no Tailwind, no component
  library.
- **Back end (6 dependencies):** Node.js 24 and Express 4, plus `cors`, `multer` (for file uploads),
  `nodemailer` (a fallback email path), `node-windows` (to run as a Windows service), and
  `pdfjs-dist` (to read PDF text for the document-autofill feature).

Everything else uses Node's **built-in** capabilities. This was a series of deliberate choices, and
each one is a good interview talking point because it demonstrates judgement rather than reflex:

| Common choice | What this project uses instead | Why |
|---|---|---|
| `better-sqlite3` | Node's **built-in `node:sqlite`** | `better-sqlite3` needs a C++ compiler to install — a notorious pain on Windows. Node 24 ships SQLite in the standard library, so `npm install` just works on any machine, no build tools. |
| `dotenv` | `process.loadEnvFile()` | Now built into Node. |
| `bcrypt` | `crypto.scrypt` | `bcrypt` is another native compile; `scrypt` is built in and cryptographically strong. |
| `jsonwebtoken` | `crypto.createHmac` | A signed token is about forty lines of code; no dependency needed. |
| Prisma / an ORM | Raw SQL with prepared statements | Full control, no migration tooling to learn, no query-builder overhead. |
| Tailwind / MUI | Hand-written CSS + variables | Exact brand control, no build plugins. |
| Chart.js | CSS and SVG bars and funnels | The charts are simple; this saved roughly 200 KB. |
| Redis / Bull / a cron service | A plain `setInterval` in the running process | Nothing external to install or keep alive. |

The payoff is that **deployment is: copy the folder, run `npm install`, run `npm start`.** No
compiler, no database server, no Docker, no cloud account. The whole system is, quite literally, a
folder plus one database file. That's why a backup is just a file copy, and why it can run on an
office PC that nobody has to babysit.

The honest trade-off, which is worth naming in an interview rather than hiding: SQLite means the app
runs on **one machine and doesn't scale horizontally**. For fewer than 20 users that's exactly
right. If the business ever needed heavy concurrent writes or multiple servers, the move would be to
PostgreSQL — and because the data layer is thin, hand-written SQL, that's a contained change rather
than a rewrite.

---

## 4. How it's put together (architecture)

It's a classic client–server web app with a clean split.

**In development**, two processes run side by side: Vite serves the React front end on port 5173 with
hot-reload, and the Express API runs on port 4000. Vite proxies API calls across so the developer
only thinks about one address.

**In production**, it collapses to **a single Node process on a single port**. The Express server
serves both the REST API and the pre-built React app. One process, one port, one thing to keep
running — which suits an unattended office machine.

The back end is small and legible on purpose. The whole API — every route — lives in one Express
file of around 900 lines. Alongside it sit focused modules: one for the database schema and
migrations, one that defines the 39 workflow stages, one that computes the traffic-light status, one
for permissions, one for authentication, one for the automation rules engine, one for email, and
one each for the CMA financial calculations and the document-text extraction. Each does one job.

The front end has one file per screen (dashboard, cases, kanban, the case file, clients, queries,
reports, users) plus a handful of shared components — an authentication context, a toast/notification
system, a fetch wrapper that attaches the auth token, and reusable modals.

**The data** lives in a single SQLite database file in write-ahead-logging mode, plus a folder of
uploaded document files sitting next to it. There are eleven tables: users, the stage definitions,
clients, promoters, cases, stage history, documents, queries, tasks, notifications, and the
multi-year financials.

---

## 5. The core domain concepts

To understand the system you need four ideas.

**The 39-stage workflow.** Every case is always at exactly one of 39 stages, grouped into 8 phases:
Intake, Documentation, Underwriting, QC & Approval, Bank Interaction, Sanction & Documentation,
Disbursement, and Post-Disbursement. Each stage carries metadata: which role owns it, how many hours
it's allowed to take (its SLA), whether it's an external wait (on the client or the bank), and
whether it's an approval gate. **The order of the stages is the business process** — it's not
decoration.

**Traffic-light status.** Every active case shows a colour, and here's the important part: **the
colour is computed on the fly, never stored.** It's derived from the SLA due date and the stage
state every time it's needed. The precedence, highest first, is: purple for a pending management
approval, red for a critical delay (more than three days over), orange for delayed, yellow for due
today, blue or black for waiting on the bank or client, and green for on-time. A subtle but
important rule: when a case is waiting on the client or the bank, **its internal clock pauses** —
the firm isn't penalised for someone else's delay.

**Multi-role users.** This is the concept that quietly shapes the whole permission system. In a small
firm, one person wears many hats. The CEO is also the Business Head, the Credit Head, the Credit
Manager, a Relationship Manager, and more. So a user doesn't have *a* role — they have a **set** of
roles, stored as a comma-separated list. Every single permission check has to consider the whole set,
not a single value. Getting this wrong would silently break access for the entire team.

**The stage-advance rule.** You may move a case to its next stage only if you hold the role that
*owns* the current stage, or you're a supervisor (Credit Manager and above). This is precisely why
multi-role support is essential: a person who was only a "CA" could never touch an operations stage,
but in reality the same person does both jobs.

---

## 6. The interesting subsystems (deep dives)

These are the parts worth being able to talk about in detail.

### The automation and escalation engine
This is the feature that delivers the core promise. A rules engine runs inside the server process on
a timer — every ten minutes — and re-checks every active case. It raises alerts for: an SLA breach, a
management approval sitting untouched for more than four hours, missing documents, a case waiting too
long on the client or bank, and overdue queries.

The clever part is the **escalation ladder**. When a case breaches its deadline, the owner is told.
If it's still late a day later, their manager is told (Level 1). Two days, the department head (Level
2). Three days, the Business Head and CEO (Level 3). It walks up the real management chain for that
stage's owning role.

Two engineering details make it robust. First, **de-duplication**: every alert has a dedupe key and a
cooldown window, so a rule that runs every ten minutes doesn't spam the same person every ten
minutes. Escalations fire exactly once per level, and reset when the case finally moves. Second, a
**fallback**: if nobody in the firm holds the role an escalation is meant to reach — which happens in
a small team with gaps — the ladder keeps walking up, and ultimately lands on an Admin. An alert is
never silently dropped into a void.

There's also a daily "your pending work" digest to each person at 9am, and a weekly management
summary on Mondays.

### The CMA financial engine — and a principle about not lying with numbers
A CMA (Credit Monitoring Arrangement) is the standard financial analysis document Indian banks
require. It's built on the **Tandon Committee framework**, and the system computes it properly:
working capital gap equals total current assets minus other current liabilities; maximum permissible
bank finance under Method I is 75% of that gap; under Method II it's 75% of current assets minus
other current liabilities; drawing power is stock plus receivables minus creditors, times 0.75.

The important design decision here is a **principle, not a feature**: *every figure in a generated
document is derived from stored data — nothing is estimated or invented.* A real CMA needs several
years of numbers, so the system stores financials year by year, each tagged as actual, estimate, or
projection. If those years haven't been entered, the financial sections of the generated documents
come out **blank, with the interface saying so** — rather than filling them with plausible-looking
fiction. The reasoning: an official-looking bank document full of invented numbers is far more
dangerous than an obviously empty one. For a lending consultancy, that's not pedantry, it's liability.

### Email via Microsoft Graph — a real-world constraint solved
The alerts need to reach inboxes. The obvious approach — SMTP — turned out to be blocked. FinAxis
runs Microsoft 365 with **Security Defaults enabled**, which switches off basic SMTP authentication
entirely; the server returns a specific error saying the account is "locked by your organisation's
security defaults policy." No password, app password or otherwise, will get through.

Rather than ask the client to weaken their tenant security (and Microsoft is retiring basic auth
anyway), the solution was to send mail through the **Microsoft Graph API using OAuth2** — a modern,
app-registered, token-based flow that coexists with Security Defaults and multi-factor
authentication. The mailer is written to auto-select the best available path: Graph if it's
configured, SMTP if not, and if neither, it writes the emails to a log file so the whole system still
works end to end during development. The rest of the code just calls one `sendMail()` function and
never knows which path was used.

### KYC autofill — reading documents to save typing
The newest feature reduces data entry. When creating or editing a client, you can upload a
text-based PDF — a GST certificate, an incorporation certificate — and the system reads its text
layer and suggests field values: the PAN, the GSTIN, the entity name, the constitution, the address.

A neat insight makes this reliable: **a GSTIN contains the PAN inside it** (characters three to
twelve), so a single GST certificate yields the name, the GSTIN, the PAN, and the address all at
once, with no OCR needed. Indian statutory identifiers have strict formats, so regular expressions
detect them with high confidence.

Two principles govern it. It **never auto-saves** — it presents suggestions, tagged with a confidence
level, that a human ticks and reviews before anything is written. And it's **fully on-premise**: it
reads the PDF's existing text layer locally, so nothing about the client's document leaves the office.
Scanned images (a photographed PAN card) aren't handled yet — the system says so clearly rather than
failing silently — and that's a deliberate Phase 2, which will need a decision between bundling an
offline OCR engine versus using an external service that would send documents off-site.

---

## 7. Security

- **Passwords** are hashed with scrypt (salted, from Node's built-in crypto) — never stored or logged
  in plain text.
- **Sessions** use HMAC-signed tokens, hand-rolled in about forty lines, that expire after twelve
  hours.
- **Every API route is protected** behind an authentication check, except login and health.
- **Authorization is enforced on the server**, not just hidden in the UI. A lesson learned mid-build:
  hiding a menu item is *not* a permission. A non-admin who typed the user-management URL directly
  could see the screen — the fix was to guard the route *and* the API. The button being invisible is
  a convenience; the API rejecting the request is the actual security boundary.
- **File uploads** are stored under generated random names, whitelisted by type, and served only
  through an authenticated endpoint — never as static files a stray URL could reach.
- **Edit endpoints use field allowlists.** You can edit a client's turnover, but you cannot smuggle a
  change to the case's workflow stage or outcome through the same endpoint. The allowlist is a
  security boundary, not a convenience.
- **New users are forced to change an admin-issued password** on first login, through a gate they
  can't dismiss. Nobody keeps a password someone else chose for them.
- Data stays **on-premise**. That was a conscious decision for a firm handling sensitive financial
  documents (balance sheets, CIBIL scores, GST filings). For the few users who need remote access,
  the plan is a private encrypted network (Tailscale), not exposing the app to the public internet.

---

## 8. Challenges and war stories

These are the moments that make the project real, and they're what interviewers actually enjoy hearing.

- **The SMTP wall.** Everything was configured correctly and email still failed with a cryptic 535
  error. The diagnosis — Microsoft Security Defaults blocking basic auth — led to rebuilding the mail
  path on the Graph API. A good story about not fighting a platform constraint but working with it.

- **The multi-role realisation.** The permission system was first built around a single role per
  user. Then the real team's roles arrived, and one person held six. Building on that would have
  locked the actual staff out of half their own jobs. The permission layer had to be reworked so that
  every check considers a *set* of roles. A lesson in how a wrong early assumption compounds.

- **The literal "0" on screen.** SQLite returns booleans as 0 and 1, not `true`/`false`. In React,
  writing `{someFlag && <Component/>}` renders a literal "**0**" on the page when the flag is zero.
  It shipped as a visible bug. The fix — coerce to a real boolean — is trivial; the lesson about the
  boundary between a database's types and a UI framework's rendering is not.

- **The database lock.** The server kept refusing to start with "database is locked." The culprit
  was DB Browser for SQLite left open on the file, holding a write lock. A reminder that SQLite is a
  file, and files can be locked by other programs.

- **The template-literal that broke the server.** The database schema is a big JavaScript template
  literal. A backtick typed inside a SQL comment silently terminated the string and crashed the boot.
  Small syntax, large consequence.

- **Not fabricating financials.** The temptation with a document generator is to fill every field.
  The decision to leave CMA sections blank when the data isn't there — and say so — was a
  deliberate stand on correctness over polish, appropriate to the domain.

- **Testing without corrupting live data.** Verification scripts once toggled a flag on a real user's
  account and wrongly re-triggered a forced password change. The rule that came out of it: never test
  against live rows — spin up a disposable account, use it, delete it.

---

## 9. Scale, performance, and what was deliberately *not* built

A recurring theme is **matching effort to actual need**. Several things were consciously *not* built
because the scale doesn't warrant them:

- **Server-side pagination** was skipped. At under ten cases a month, loading the full list is
  instant, and pagination would be premature complexity. It's a one-paragraph change if volume ever
  grows into the thousands.
- **No caching layer, no message queue, no microservices.** A single process with an in-memory timer
  does the automation. There's nothing to justify more.

This restraint is itself a talking point: the hard engineering decision is often *what to leave out*.
Adding infrastructure a 20-person firm doesn't need would be a mistake, not a feature.

---

## 10. What's left and what I'd do differently

**Still to do:**
- Deploy it to a dedicated always-on office machine and put remote access on a private network. (The
  business hadn't bought the hardware yet.)
- A **field-level audit trail** — right now stage transitions are logged, but edits to financial
  figures aren't. For a lending consultancy, "who changed the turnover from X to Y" is worth
  capturing, and it's the last real gap against the original specification.
- **Phase 2 of document autofill:** OCR for scanned images, which needs a privacy-versus-accuracy
  decision (an offline engine that stays on-premise, versus a more accurate external service).

**With hindsight:** the multi-role model should have been the starting assumption, not a retrofit —
that's the clearest "I'd design it differently" answer. Everything else — the tiny dependency
footprint, SQLite, on-premise, generating rather than retyping documents — I'd do again.

---

## 11. Likely interview questions, with strong answers

**"Walk me through the architecture."** A React/TypeScript front end and a Node/Express back end,
sharing one process and one port in production, backed by a single SQLite file. The API is one small
Express app; supporting logic is split into focused modules — stages, status, permissions, auth,
automation, email, CMA, extraction. The whole thing deploys by copying a folder.

**"Why SQLite and not a real database?"** For fewer than 20 users and fewer than 10 cases a month,
SQLite *is* the real database — it's a fully transactional SQL engine. It removed an entire class of
operational burden: no database server to install, secure, back up separately, or keep running.
Backups are a file copy. If concurrency ever demanded it, moving to Postgres is a contained change
because the data layer is thin, explicit SQL.

**"How does the permission system work?"** Users hold a set of roles. Every check asks whether *any*
of their roles grants the action. Stage advancement additionally requires owning that stage's role or
being a supervisor. Crucially, it's enforced on the server — the UI hides what you can't do as a
convenience, but the API is the boundary.

**"Tell me about a bug you found."** The literal "0" rendering — a clean illustration of the
impedance mismatch between SQLite's 0/1 booleans and React's rendering of falsy values. Or the SMTP
wall and the pivot to Graph — a story about diagnosing a platform constraint and working with it
instead of against it.

**"How do you make sure alerts don't spam people?"** Every alert carries a dedupe key and a cooldown,
so a rule running every ten minutes only notifies once per situation. Escalations fire once per level
and reset when the case moves, and if the intended recipient role is empty the ladder falls back to
an admin so nothing is lost.

**"What would you improve?"** The field-level audit trail, and treating multi-role as a first-class
assumption from day one rather than a retrofit.

**"How did you keep the dependency count so low, and why?"** By leaning on Node's standard library —
its built-in SQLite, crypto, and env loading cover most of what a project like this reaches for
packages to do. The 'why' is operational: fewer dependencies means fewer security updates, no native
compilation headaches on Windows, faster installs, and a system a non-technical firm can actually
maintain.

---

## 12. Glossary (domain terms an outsider will need)

- **LOS** — Loan Origination System; software that manages loans from application to disbursement.
- **Working Capital loan** — short-term finance for a business's day-to-day operations (stock,
  receivables), as opposed to a long-term asset loan.
- **CMA (Credit Monitoring Arrangement)** — a standardised multi-year financial analysis document
  Indian banks require with a working-capital proposal.
- **MPBF (Maximum Permissible Bank Finance)** — the ceiling on how much a bank will lend against
  working capital, computed via the Tandon framework.
- **Tandon Committee framework** — the RBI-endorsed method for assessing working-capital finance.
- **Drawing Power** — the amount a borrower can actually draw at a given time, based on current stock
  and receivables net of creditors.
- **PAN** — Permanent Account Number, India's tax ID (format: five letters, four digits, one letter).
- **GSTIN** — Goods and Services Tax Identification Number; a 15-character ID that embeds the PAN.
- **CIBIL** — the main Indian credit bureau; a "CIBIL score" is a creditworthiness rating.
- **SLA (Service Level Agreement)** — here, the time limit allowed for each workflow stage.
- **RBAC (Role-Based Access Control)** — permissions granted by role rather than per individual.
- **SME** — Small and Medium Enterprise; the typical client.
- **RM / CA** — Relationship Manager (handles the client) / Chartered Accountant (does the financial
  underwriting).

---

*End of overview. This document is intended as a complete, standalone source: everything needed to
narrate the project — its purpose, its build, its decisions, and its trade-offs — is contained above.*

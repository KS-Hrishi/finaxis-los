# FinAxis LOS — User Guide

**Working Capital Loan Origination System**
A practical guide for the FinAxis team. No technical knowledge needed.

> **Two companion versions of this guide:**
> - 🖥️ **Shareable web version** (for the CEO / sending round the team):
>   https://claude.ai/code/artifact/aa3a18a5-3477-4abf-aca1-85f7e0b24d58
>   *(private by default — use the page's share menu to let colleagues open it)*
> - 🖨️ **One-page desk sheet** to print and pin up: [`docs/quick-reference.html`](docs/quick-reference.html)
>   — open it in a browser and press `Ctrl+P` (A4, fits one page exactly).

---

## 1. What this system does

Every Working Capital loan proposal we prepare passes through **39 defined stages**, from the
first client enquiry to final disbursement and follow-up. Previously that lived in people's
heads, spreadsheets and email.

This system gives us **one place** where:

- every case has **one owner** and **one current stage** at all times
- every stage has a **time limit (SLA)**, and the system goes 🔴   when it's breached
- delays **escalate automatically** to a manager — nobody has to remember to chase
- management can see the **entire pipeline** at a glance
- bank documents (Credit Note, CMA, Project Report) are **generated**, not retyped

**The core promise: no case gets forgotten.**

---

## 2. Getting started

### Opening the system
Go to the system address in any browser (Chrome recommended):

> **http://192.168.0.195:4000** *(will change once it moves to the office server)*

### First sign-in
1. Enter your **email** and the **temporary password** you were given.
2. You'll be asked to **set your own password** — this is compulsory, you can't skip it.
3. From then on, use your own password.

Forgot it? Ask Hrishikesh (Admin) to reset it — you'll then be asked to set a new one again.

### Changing your password later
Click the **🔑 key icon** at the top-right, any time.

---

## 3. Who does what

Your role decides what you can do. **One person can hold several roles** — for example Anurag
is CEO + Business Head + Credit Head + Credit Manager + RM, so he can act in any of those capacities.

| Person | Roles | Can do |
|---|---|---|
| **Anurag Tripathi** | CEO, Business Head, Credit Head, Credit Manager, RM, Relationship Manager | Everything operational: approve, reject, advance any stage |
| **Ashish Yadav** | CA, Credit Analyst, Ops, RM | Underwriting, credit notes, operations, client handling |
| **Tejasvi Kelgane** | Ops, RM, Legal, Sales Head | Operations, client handling, legal & mortgage stages |
| **Hrishikesh** | Admin | User management, deleting records, system settings |

### The golden rules of permissions
- **You can move a case forward** only if you hold the role that *owns* that stage — or you're a manager (Credit Manager / Credit Head / Business Head / CEO / Admin), who can move anything.
- **Only managers can approve or reject** a case.
- **Only the Admin can delete** a case or client.

If a button isn't visible, you don't have permission for that action — that's by design, not a fault.

---

## 4. The complete flow — lead to disbursement

The 39 stages are grouped into **8 phases**. This is the whole business process:

```
   ┌──────────────┐
   │ 1. INTAKE    │  Stages 1–5    Owner: Ops → Sales Head → RM → Credit Manager
   │              │  Lead received → RM assigned → Client discussion →
   │              │  Profiling → 🟣 Eligibility Check (approval)
   └──────┬───────┘
   ┌──────▼───────────┐
   │ 2. DOCUMENTATION │  Stages 6–8    Owner: RM
   │                  │  Documents requested → Partial received → Complete
   └──────┬───────────┘
   ┌──────▼───────────┐
   │ 3. UNDERWRITING  │  Stages 9–17   Owner: CA, Credit Analyst
   │                  │  CA verification → Financial / GST / Bank / ITR / Ratio
   │                  │  analysis → CMA → Project Report → Credit Note
   └──────┬───────────┘
   ┌──────▼──────────────┐
   │ 4. QC & APPROVAL    │  Stages 18–20  Owner: Credit Manager, Credit Head
   │                     │  🟣 Internal QC → 🟣 Internal approval → 🟣 Bank selection
   └──────┬──────────────┘
   ┌──────▼──────────────┐
   │ 5. BANK INTERACTION │  Stages 21–27  Owner: Ops, RM, CA, Credit Head
   │                     │  Submitted → Bank query → Reply → Site visit →
   │                     │  Bank discussion → Credit committee → Sanction in process
   └──────┬──────────────┘
   ┌──────▼──────────────┐
   │ 6. SANCTION & DOCS  │  Stages 28–33  Owner: RM, Legal, Ops
   │                     │  Sanction letter → Acceptance → Legal docs →
   │                     │  Valuation → Mortgage → Documentation complete
   └──────┬──────────────┘
   ┌──────▼──────────────┐
   │ 7. DISBURSEMENT     │  Stages 34–37  Owner: Credit Manager, Ops
   │                     │  🟣 Pre-disbursement compliance → Approved →
   │                     │  Released → Case closed
   └──────┬──────────────┘
   ┌──────▼──────────────────┐
   │ 8. POST-DISBURSEMENT    │  Stages 38–39  Owner: RM, Relationship Manager
   │                         │  Handover → Follow-up & renewal tracking
   └─────────────────────────┘
```

🟣 = **approval gate**. The case cannot move past these five stages until a manager approves:
**Eligibility Check (5) · Internal QC (18) · Internal Approval (19) · Bank Selection (20) ·
Pre-Disbursement Compliance (34)**.

---

## 5. The traffic-light system

Every active case shows a colour telling you whether it's on track. **It's calculated
automatically — nobody sets it manually.**

| Light | Meaning | What to do |
|---|---|---|
| 🟢 **On Time** | Within its time limit | Nothing |
| 🟡 **Due Today** | Time limit expires today | Finish it today |
| 🟠 **Delayed** | 1–3 days past the limit | Act now — a manager has been told |
| 🔴 **Critical** | More than 3 days past | Urgent — escalated up the chain |
| ⚫ **Waiting for Client** | We're waiting on the client | Follow up with the client |
| 🔵 **Waiting for Bank** | We're waiting on the bank | Follow up with the bank |
| 🟣 **Management Approval** | Needs a manager's sign-off | Manager must approve |

**Important:** while a case is ⚫ or 🔵 (waiting on someone outside), its internal clock is
**paused** — you're not penalised for the client's or bank's delay.

---

## 6. Your daily routine

### If you're an RM (Anurag, Ashish, Tejasvi)
1. Open the system → check the **🔔 bell** for new alerts.
2. Go to **Cases** → tick **Active only** → filter by your name in the **RM** dropdown.
3. Deal with anything 🔴 / 🟠 / 🟡 first.
4. For each case: open it → **Workflow & Tasks** tab → tick off the checklist → **Advance** when done.

### If you're a CA (Ashish)
1. **Cases** → filter status to find cases sitting in Underwriting.
2. Open the case → **Overview** tab → fill in **Financials by Year**.
3. Work through the **Workflow & Tasks** checklist for each analysis stage.
4. Generate the **CMA** and **Credit Note** from the 📄 Documents button.

### If you're a manager (Anurag)
1. Open the **Dashboard** — the whole pipeline in one screen.
2. Check the **Escalations & Red Cases** panel on the right.
3. Approve anything sitting at a 🟣 gate.
4. Weekly: **Reports & MIS → Weekly MIS**.

### If you're Admin (Hrishikesh)
- **User Management** → add staff, reset passwords, deactivate leavers.
- **Connectors** → keep the list of sourcing connectors (code + name) up to date.
- Deleting cases/clients (only you can).

---

## 7. The screens

### 📊 Dashboard
Management's home screen. 12 KPI tiles (leads, active cases, documents pending, with CA,
submitted, bank queries, sanction pending, disbursed this month, average TAT, conversion rate),
the **pipeline funnel by value**, live **escalations**, and RM / bank / industry breakdowns.

### 📁 Cases
The full list. Search by client or case code; filter by status light, RM, urgency.
**+ New Case** creates a lead. Click any row to open the case file.

### 🗂️ Kanban Board
The pipeline as cards across 8 lanes:
**New Leads → Documentation → Underwriting → QC & Approval → With Bank → Sanction & Docs →
Disbursement → Closed/Handover**. Card colour = traffic light. Best view for a quick standup.

### 🏢 Clients
Every client with financials, banking details, promoters and their cases.

### ❓ Query Management
All Bank / Client / Internal queries. Shows how long each has been open and flags overdue ones.

### 📈 Reports & MIS
- **Daily / Weekly / Monthly MIS** — what happened in the period
- **Revenue & Fees** — fees agreed vs collected vs outstanding
- **RM Performance · CA Productivity · Bank Performance**
- **Conversion Funnel · Turnaround (TAT) · Case Aging · Pending Documents**

Every report has **⬇ Export CSV** (opens in Excel).

### ⚙️ Workflow & SLA
Reference: all 39 stages with owner, time limit and checklist; traffic-light rules; automation rules.

### 📄 One Pager
A tool to build the **One Pager** — the one-page borrower brief we send a bank with a proposal
(profile, yearly financials, month-wise GST turnover, collateral, top buyers/suppliers, existing
loans, credit-bureau summary). Works **without a case**: pick a client (or **+ New client** for a
fresh prospect), fill the sections, then **🖨 View / Print One Pager** → Print / Save as PDF.
Since there's no case yet, type the **Loan Requirement** line yourself in Profile additions.
Everything you enter is saved on the client — if the prospect later becomes a case, the case's
own **📄 One Pager** tab shows the same data (and takes the loan requirement from the case instead).
If the client list grows long, use the **Search** box next to the dropdown — it filters both the
dropdown and the "One Pagers already in progress" list below.

**Credit bureau reports are per person.** Each bureau row has a **Person** dropdown (the
client's Promoters/Proprietor — add them in the Promoters card first). The printed document
shows a separate bureau table for each person, with their name above it, exactly like the
firm's Word template. Importing a .docx picks the names up automatically from the lines above
each bureau table.

**Each person's reports carry two dates.** Next to a person's name in the Credit Bureau Summary
there is a **"Report as on"** date box — set it to the day you pulled the reports from the
bureau. You only enter it once: it applies to all four bureaus for that person, because they
are normally pulled together. Beside it the screen also shows **"recorded …"** — the day the
entry was made in the app, filled in automatically. Both appear under the person's name on the
printed One Pager (*Report as on 12/12/2026 · Recorded 16/12/2026*), so the bank can see how
recent the bureau check is — a stale CIBIL is one of the commonest reasons a file is sent back.
If one bureau genuinely came in on a different day, open that row with **Edit** and change its
date there.

**Need it as a Word file?** Click **⬇ Word** (on a list row, or at the top of the data-entry
screen) to download the One Pager as a real, editable **.docx** — built entirely from the data
entered in the app, totals and growth % computed for you. This works whether the data was typed
in manually or imported, so every One Pager can leave the app as a Word document, not just the
ones that started as one.

**Already have a One Pager in Word?** Click **⬆ Import from .docx** and upload it (the firm's
standard template). The app reads every section and shows you a **review screen** — check the
values, fix anything wrong, untick sections you don't want — then **Apply**. Nothing is saved
until you apply, and computed figures (growth %, % of Top 5, totals) are always recalculated,
never copied. Only Word files work; for a PDF or scan, ask for the original .docx. The uploaded
Word file is kept under **Source documents** on the same screen, so you can re-open the original
any time (⬇ Open) — re-importing the same file later won't create duplicates.

### 👤 User Management *(Admin only)*
Add/edit staff, assign roles, reset passwords, activate/deactivate.

### 🔗 Connectors *(Admin only)*
The list behind the **Connector Code / Connector Name** dropdowns on New Case and Edit Case —
who sourced the case (`AT001`… for agents, `FIN01` for in-house).
- **+ Add Connector** — give it a code and a name. Codes are saved in capitals and must be unique.
- **Edit** — fix a spelling or change a code; every case already tagged with it follows automatically.
- **Deactivate** — the connector disappears from the dropdowns for new cases, but old cases keep
  showing it. Use this when an agent stops working with us. **Activate** brings it back.
- **Delete** — only for a connector that no case uses (e.g. one added by mistake). If any case
  uses it the button is greyed out — deactivate it instead.

---

## 8. Inside a case file

Open any case to see these tabs:

| Tab | What's there |
|---|---|
| **Overview** | Financials by Year, client profile, financial snapshot, banking & credit, promoters, facility. **Edit Client** / **Edit Case** buttons. |
| **Workflow & Tasks** | All 39 stages showing progress + the checklist for the current stage |
| **Documents** | Document checklist by constitution; attach files, bulk upload (files/folder/ZIP), client upload links |
| **🤝 Pendencies** | Document requests raised by connector partners on this case |
| **Queries** | Bank/client/internal queries for this case |
| **Audit Trail** | Every stage movement: who moved it, when, whether the SLA was met |
| **📄 One Pager** | Data entry for the One Pager document (GST, collateral, buyers/suppliers, loans, bureaus) — or ⬆ Import from an existing One Pager .docx |

### Action buttons (top of the case)
- **Advance →** move to the next stage
- **🟣 Grant Management Approval** — managers only, at approval gates
- **Reject Case** — managers only
- **🖨 Print** — one-page case summary
- **📄 Documents** — generate Credit Note / CMA / Project Report
- **🗑 Delete** — Admin only

---

## 9. Common tasks

### Create a new lead
**Cases → + New Case** → client name, amount, product, urgency, assign RM/CA → **Create Case**.
It starts at Stage 1.

### Move a case forward
Open case → **Workflow & Tasks** → tick the checklist → **Advance →** at the top.
If it won't move: either it needs an approval (🟣), or you don't own that stage.

### Record documents
**Documents** tab → **Mark received/verified** as they arrive → **+ Attach** to upload the file.
Add extra items with the box at the bottom.

### Enter financials (needed for the CMA)
**Overview → Financials by Year → + Add Year**. Enter at least **2 actual years + 1 projection**.
The system then computes the working capital gap, MPBF (Methods I & II), drawing power and ratios.

### Generate bank documents
**📄 Documents** on the case → pick **Credit Note**, **CMA Data**, **Project Report** or
**One Pager** → **🖨 Print / Save as PDF**. (For a prospect without a case, use the sidebar
**📄 One Pager** tool instead.)

> ⚠️ These are drafts built from what's in the system. **Always review before sending to a bank.**
> If the financials aren't entered, the financial sections come out blank.

### Log a bank query
Open case → **Queries** tab → **+ Add Query** → type Bank → description → Save.

### Approve a case (managers)
Open case → **🟣 Grant Management Approval**. Then it can advance.

---

## 10. Automatic alerts

The system checks every case **every 10 minutes** and alerts the right person.

| What it watches | Who gets told |
|---|---|
| SLA breached | The stage owner |
| Still overdue after 1 day | Their manager (**Level 1**) |
| Still overdue after 2 days | Department head (**Level 2**) |
| Still overdue after 3 days | Business Head / CEO (**Level 3**) |
| Approval waiting over 4 hours | Credit Manager + Credit Head |
| Documents missing over 1 day | The RM |
| Waiting on client/bank over 2 days | The stage owner |
| Query past its resolution date | Whoever owns the query |
| Partner document request overdue on our side | The case RM / CA / Credit Manager |
| Server running low on disk space | Admin (once a day until it's sorted) |

Plus **daily pending report at 9:00 am** to everyone, and a **weekly management report on Mondays**.

Alerts appear in the **🔔 bell** (top-right). Click one to jump straight to the case.

> **About the disk-space alert:** uploaded documents are the one thing that keeps growing. If the
> server's drive gets low, Admin is warned *before* it fills up — a full drive stops uploads and
> stops the system saving anything at all. The fix is usually to archive the documents of cases
> closed over a year ago (they're saved to the NAS first; the case, its history and its document
> register all stay in the system — only the files move).

> **Note:** email delivery is currently switched **off** while demo data is still loaded, so alerts
> appear only in the bell. Once the demo cases are deleted, emails will go out from `it@finaxis.co.in`.

---

## 11. For the CEO — what to look at

**Every morning (2 minutes):**
- **Dashboard** → the *Escalations & Red Cases* panel. Anything 🔴 or 🟣 needs a decision today.

**Every Monday (5 minutes):**
- **Reports & MIS → Weekly MIS** — new leads, sanctions, disbursals, breaches for the week.
- You'll also get the **weekly management report** by email.

**Monthly:**
- **Monthly MIS** — volumes and value
- **Revenue & Fees** — fees agreed vs collected vs **outstanding**
- **RM Performance / Bank Performance** — who and which bank is converting
- **Conversion Funnel** — where leads are dropping out
- **Turnaround (TAT)** — which phase is the bottleneck

**The three numbers that matter most:** Active pipeline value · Cases breaching SLA · Fees outstanding.

---

## 12. Housekeeping & FAQ

**"My changes aren't showing."**
Refresh the page (`Ctrl+F5`). If it persists, tell Hrishikesh.

**"I can't see a button others can."**
Permissions — your roles don't include that action. Ask Anurag or Hrishikesh.

**"I can't move the case forward."**
Either it's at a 🟣 approval gate (a manager must approve), or the stage belongs to another role.
The case file tells you which role owns it.

**"I forgot my password."**
Hrishikesh resets it; you'll set your own on next sign-in.

**Is the data safe?**
Yes — everything is stored on our own machine, not in the cloud. Backups run daily and include
uploaded documents. Nothing leaves the office.

**Can I use it from home?**
Once it moves to the office server, remote access will be via **Tailscale** (a secure private
connection). Hrishikesh will set that up for whoever needs it.

---

## 13. Current status — please read

The system is **live and usable**, with two things still pending:

1. **Demo data is still loaded** — the ~25 sample cases (Shivam Textiles, XYZ Steel, etc.) are
   fictional test data. Delete them before real use (Admin only, 🗑 on cases/clients).
2. **Still running on a workstation** — it will move to a dedicated always-on office machine so
   it's available 24/7 and reachable remotely.

Once both are done, alert emails get switched on and the system is fully in production.

---

*FinAxis Wealth & Finance — internal use only.*

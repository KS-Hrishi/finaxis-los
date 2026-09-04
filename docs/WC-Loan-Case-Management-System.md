# Working Capital Loan Proposal & Case Management System
### End-to-End Design, SOP, CRM Schema & Implementation Blueprint
**Prepared for:** A financial consulting firm preparing Working Capital (WC) loan proposals for banks
**Scope:** Lead → Profiling → Underwriting → Bank Submission → Sanction → Documentation → Disbursement → Post-Disbursement
**Target platforms:** Zoho CRM / Salesforce / Monday.com / ClickUp / Airtable / Custom LOS
**Design goals:** Minimize TAT, enforce SLA accountability, give the CEO full pipeline visibility, and scale to hundreds of simultaneous cases.

---

## 0. System at a Glance

| Layer | What it does | Key artifact |
|---|---|---|
| **Intake** | Capture lead + first-cut eligibility | Lead form, Eligibility scorecard |
| **Profiling** | Build 360° client + promoter profile | Client Master record |
| **Underwriting** | CA does financial/GST/ITR/banking analysis, CMA, credit note | Credit File |
| **QC & Approval** | Internal quality gate before bank submission | QC Checklist |
| **Bank Interaction** | Submission, queries, site visit, credit committee | Bank Tracker |
| **Sanction & Docs** | Sanction, legal, valuation, mortgage | Documentation Tracker |
| **Disbursement** | Compliance, release, closure | Disbursement Memo |
| **Post-Disbursement** | Handover, follow-up, renewal | Relationship Record |

**Core operating principle:** *Every case is always owned by exactly one person, is always in exactly one stage, and always has a live SLA clock. If the clock breaches, it escalates automatically — nobody has to remember.*

---

## 1. Client Profiling

### 1.1 Client Profile — Field Definitions

| # | Field | Type | Notes / Validation |
|---|---|---|---|
| 1 | Client Name | Text | Legal name as per constitution doc |
| 2 | Constitution | Picklist | Proprietorship / Partnership / LLP / Pvt Ltd / Ltd |
| 3 | Industry | Picklist | NIC/RBI sector code mapping; flags restricted sectors |
| 4 | Business Vintage | Number (Years) | From incorporation/GST registration; <3 yrs flags risk |
| 5 | Promoter Details | Sub-table | Name, DOB, PAN, DIN, shareholding %, net worth, guarantor Y/N |
| 6 | Existing Banking Relationship | Picklist | New-to-Bank / Existing / Takeover |
| 7 | Existing Loan Details | Sub-table | Lender, facility type, limit, outstanding, ROI, security, conduct |
| 8 | Annual Turnover | Currency | Last 3 FY (audited) + projected |
| 9 | EBITDA | Currency | Last 3 FY + margin % |
| 10 | Net Worth | Currency | Tangible net worth (TNW) preferred |
| 11 | GST Status | Picklist | Regular / Composition / Not Registered; filing regularity |
| 12 | Income Tax Status | Picklist | ITR filed (3 yrs) / Pending / Under Scrutiny |
| 13 | Credit Rating | Text | External (CRISIL/ICRA/CARE) if any |
| 14 | CIBIL | Sub-table | Commercial (CMR 1–10) + Promoter (300–900), report date |
| 15 | Banking Vintage | Number (Years) | Age of primary current account |
| 16 | Existing CC/OD | Currency | Sanctioned limit + utilization % |
| 17 | Current Banker | Text | Branch, RM contact |
| 18 | Security Available | Multi-select | Stock, Book Debts, FD, Property, Machinery |
| 19 | Collateral Details | Sub-table | Type, owner, market value, encumbrance, valuation date |
| 20 | Loan Requirement | Currency | Amount sought (fund + non-fund split) |
| 21 | Purpose of Loan | Picklist | WC gap / Enhancement / Takeover / LC/BG / Adhoc |
| 22 | Urgency Level | Picklist | Standard / Priority / Critical (drives SLA multiplier) |

### 1.2 Eligibility Quick-Check Scorecard (first-cut, at intake)

| Parameter | Green | Amber | Red |
|---|---|---|---|
| Business Vintage | ≥3 yrs | 2–3 yrs | <2 yrs |
| Promoter CIBIL | ≥750 | 700–749 | <700 |
| Commercial CIBIL (CMR) | 1–4 | 5–6 | 7–10 |
| GST filing regularity | All on time | 1–2 delays | Multiple/Non-filer |
| Turnover trend (3 yr) | Growing | Flat | Declining |
| TOL/TNW | <3 | 3–4 | >4 |
| Collateral coverage | ≥100% | 50–99% | <50% |

> **Rule:** Any two Reds → route to Credit Manager for a go/no-go decision before RM invests further effort.

---

## 2. Loan Process — Master Stage List

Stages are grouped into **7 phases**. Each stage carries a status code used across the CRM, Kanban, and dashboards.

| # | Stage | Phase | Default Owner |
|---|---|---|---|
| 1 | Lead Received | Intake | System / Ops |
| 2 | RM Assigned | Intake | Sales Head |
| 3 | Initial Client Discussion | Intake | RM |
| 4 | Client Profiling Completed | Intake | RM |
| 5 | Eligibility Check | Intake | RM / Credit Mgr |
| 6 | Documents Requested | Documentation | RM |
| 7 | Partial Documents Received | Documentation | RM |
| 8 | Complete Documents Received | Documentation | RM |
| 9 | CA Verification Started | Underwriting | CA |
| 10 | Financial Analysis | Underwriting | CA |
| 11 | GST Analysis | Underwriting | CA |
| 12 | Bank Statement Analysis | Underwriting | CA |
| 13 | Income Tax Analysis | Underwriting | CA |
| 14 | Ratio Analysis | Underwriting | CA |
| 15 | CMA Preparation | Underwriting | CA |
| 16 | Project Report Preparation | Underwriting | CA |
| 17 | Credit Note Drafting | Underwriting | Credit Analyst |
| 18 | Internal Quality Check | QC & Approval | Credit Manager |
| 19 | Proposal Approved Internally | QC & Approval | Credit Head |
| 20 | Bank Selection | QC & Approval | Credit Head / RM |
| 21 | Proposal Submitted to Bank | Bank Interaction | Operations |
| 22 | Bank Query Received | Bank Interaction | RM |
| 23 | Query Replied | Bank Interaction | CA / RM |
| 24 | Site Visit Scheduled | Bank Interaction | RM |
| 25 | Bank Discussion | Bank Interaction | RM / Credit Head |
| 26 | Credit Committee | Bank Interaction | Bank (tracked) |
| 27 | Sanction Under Process | Bank Interaction | Bank (tracked) |
| 28 | Sanction Letter Received | Sanction & Docs | RM |
| 29 | Sanction Acceptance | Sanction & Docs | RM / Client |
| 30 | Legal Documentation | Sanction & Docs | Legal / Ops |
| 31 | Valuation | Sanction & Docs | Ops (empanelled valuer) |
| 32 | Mortgage Creation | Sanction & Docs | Legal |
| 33 | Documentation Completed | Sanction & Docs | Ops |
| 34 | Pre-Disbursement Compliance | Disbursement | Credit Manager |
| 35 | Disbursement Approved | Disbursement | Bank (tracked) |
| 36 | Disbursement Released | Disbursement | Bank / Ops |
| 37 | Case Closed | Disbursement | Ops |
| 38 | Relationship Handover | Post-Disbursement | RM |
| 39 | Post Disbursement Follow-up | Post-Disbursement | Relationship Mgr |

---

## 3. Subtasks per Stage (Checklists)

Each stage expands into a checklist. Below are the high-value stages; the pattern repeats for all 39.

**Stage 5 — Eligibility Check**
- Run CIBIL (commercial + promoter) · Verify GST active · Confirm vintage · TOL/TNW quick calc · Sector/policy screen · Preliminary limit estimate · Go/No-Go note

**Stage 9–14 — CA Verification & Financial Analysis**
- Verify Audited Balance Sheet (3 yrs) · Verify GST returns vs books · Verify ITR & computation
- Calculate: **DSCR**, **Current Ratio**, **TOL/TNW**, **EBITDA Margin**, **Working Capital Gap**, **MPBF (Tandon II)**, **Drawing Power**
- Existing Exposure aggregation · Cash Flow Analysis · Banking (statement) Analysis · Related-party & contingent-liability check

**Stage 11 — GST Analysis**
- 12-month turnover trend · GSTR-1 vs GSTR-3B reconciliation · GST vs bank credits vs sales · Seasonality · Any cancellation/suspension flags

**Stage 12 — Bank Statement Analysis**
- 12 months, all accounts · Avg bank balance · Credit summations vs declared sales · Cheque returns / ECS bounces · Round-tripping check · Existing EMI outflow · Peak/lowest utilization

**Stage 15 — CMA Preparation**
- Form I–VI · Past 2 yrs actual + estimate + projections · MPBF computation · Fund flow · Ratio annexure · Assumptions note

**Stage 17 — Credit Note Drafting**
- Executive summary · Facility structure · Security/collateral · Financial highlights · Risk & mitigants · Recommendation & pricing ask

**Stage 18 — Internal Quality Check**
- Numbers tie to source docs · CMA arithmetic · Ratio reasonableness · Document completeness · Bank-fit check · Grammar/formatting · Sign-off

**Stage 30–33 — Legal / Valuation / Mortgage**
- Title search & legal opinion · Property valuation (2 valuers if high value) · Search report / ROC charge (CERSAI) · Mortgage (equitable/registered) · Vetting of loan docs · Insurance assignment

**Stage 34 — Pre-Disbursement Compliance**
- All sanction conditions met · Documents executed & vetted · CERSAI/ROC charge filed · Insurance in place · Margin/own-contribution verified · Disbursement checklist signed

---

## 4. Ownership, SLA & Escalation Matrix

**SLA clock rules:** Business hours (Mon–Sat, 10:00–19:00 IST). "Waiting for Client/Bank" statuses **pause** the internal SLA and start an external follow-up clock. Urgency = Critical applies a **0.5× SLA multiplier** (halved time).

| Stage(s) | Responsible | Department | SLA | Approval Req. | Escalation L1 (on breach) | Next Owner |
|---|---|---|---|---|---|---|
| Lead → RM Assigned | Sales Head | Sales | 4 hrs | No | Sales Head → Business Head | RM |
| Initial Discussion → Profiling | RM | Sales | 2 days | No | Sales Head | RM |
| Eligibility Check | RM + Credit Mgr | Credit | 1 day | Credit Mgr | Credit Head | CA |
| Documents Collection | RM | Sales | 3 days | No | Sales Head | CA |
| Financial Analysis | CA | Underwriting | 2 days | No | Credit Manager | CA |
| GST/ITR/Banking Analysis | CA | Underwriting | 1 day | No | Credit Manager | CA |
| CMA Preparation | CA | Underwriting | 1 day | No | Credit Manager | Credit Analyst |
| Project Report | CA | Underwriting | 1 day | No | Credit Manager | Credit Analyst |
| Credit Note Drafting | Credit Analyst | Credit | 1 day | No | Credit Manager | Credit Manager |
| Internal QC | Credit Manager | Credit | 4 hrs | Credit Mgr | Credit Head | Credit Head |
| Internal Approval | Credit Head | Credit | 4 hrs | Credit Head | Business Head | RM |
| Bank Selection | Credit Head + RM | Credit | 4 hrs | Credit Head | Business Head | Operations |
| Proposal Submission | Operations | Ops | Same day | No | Ops Head | RM |
| Query Reply | CA + RM | Underwriting | 1 day | Credit Mgr | Credit Head | RM |
| Site Visit Coordination | RM | Sales | 2 days | No | Sales Head | RM |
| Sanction Follow-up | RM | Sales | Ongoing (2-day cadence) | No | Credit Head | Ops |
| Legal Documentation | Legal/Ops | Ops | 3 days | Legal Head | Business Head | Ops |
| Valuation | Ops | Ops | 3 days | No | Ops Head | Legal |
| Mortgage Creation | Legal | Ops | 2 days | Legal Head | Business Head | Ops |
| Pre-Disbursement Compliance | Credit Manager | Credit | 1 day | Credit Head | Business Head | Ops |
| Disbursement Follow-up | Ops | Ops | 2-day cadence | No | Ops Head | RM |
| Handover & Follow-up | Relationship Mgr | Relationship | 7 days post-disb. | No | Sales Head | — |

**Escalation ladder (universal):** Owner → L1 Manager (on breach) → L2 Department Head (breach +1 day) → L3 Business Head/CEO (breach +2 days). Every escalation is logged in the audit trail and appears on the CEO dashboard's "Escalations" tile.

---

## 5. Traffic-Light Status System

The status indicator is **computed automatically** from `SLA Due Date`, `Current Stage`, and `Pending-With` fields.

| Indicator | Meaning | Trigger Logic |
|---|---|---|
| 🟢 On Time | Within SLA | `now < due_date` and no external wait |
| 🟡 Due Today | SLA expires today | `due_date == today` |
| 🟠 Delayed 1–3 Days | Mild breach | `1 ≤ (now − due_date) ≤ 3 days` |
| 🔴 Critical Delay | Severe breach | `(now − due_date) > 3 days` |
| ⚫ Waiting for Client | External — client | `status_group = client_wait` (internal SLA paused) |
| 🔵 Waiting for Bank | External — bank | `status_group = bank_wait` (internal SLA paused) |
| 🟣 Management Approval | Needs sign-off | `approval_required = true & pending` |

**Precedence when multiple apply:** 🟣 > 🔴 > 🟠 > 🟡 > ⚫/🔵 > 🟢. (Management block and critical delay must always surface first.)

---

## 6. CEO Dashboard Design

### 6.1 KPI Tiles (top row)

| Tile | Metric | Source |
|---|---|---|
| Total Leads | Count all leads (period filter) | Lead table |
| Active Cases | Not in Closed/Rejected | Case table |
| Documents Pending | Stage 6–7 or open doc checklist | Doc tracker |
| Cases with CA | Stage 9–17 | Case table |
| Cases Submitted | Stage 21+ | Case table |
| Bank Query Cases | Stage 22 open | Query tracker |
| Sanction Pending | Stage 26–27 | Case table |
| Documentation Pending | Stage 30–33 | Doc tracker |
| Disbursement Pending | Stage 34–35 | Case table |
| Disbursed This Month | Σ amount, Stage 36 in month | Disbursement |
| Avg Processing Time (TAT) | Avg(closed_date − lead_date) | Case table |
| Conversion Ratio | Disbursed ÷ Leads | Computed |

### 6.2 Analytical Widgets (lower rows)
- **Team Productivity** — cases handled / closed per team member
- **RM-wise Cases** — bar: active + value by RM
- **CA-wise Cases** — bar: WIP + avg turnaround by CA
- **Bank-wise Cases** — submitted vs sanctioned vs rejected per bank (approval %)
- **Industry-wise Cases** — pie by sector
- **Loan Amount Pipeline** — stacked funnel by stage (₹ value)
- **Aging heatmap** — cases by days-in-stage
- **Escalations** — live list of breached SLAs

### 6.3 Wireframe

```
┌───────────────────────────────────────────────────────────────────────────┐
│  CEO DASHBOARD          Period:[This Month ▼]   RM:[All ▼]  Bank:[All ▼]   🔄 │
├───────────────────────────────────────────────────────────────────────────┤
│ ┌────────┐┌────────┐┌────────┐┌────────┐┌────────┐┌────────┐              │
│ │ LEADS  ││ ACTIVE ││DOCS PEND││WITH CA ││SUBMTD  ││ QUERIES│   KPI ROW 1  │
│ │  128   ││   74   ││   19   ││   22   ││   16   ││   7    │              │
│ └────────┘└────────┘└────────┘└────────┘└────────┘└────────┘              │
│ ┌────────┐┌────────┐┌────────┐┌────────┐┌────────┐┌────────┐              │
│ │SANC PEND││DOC PEND││DISB PEND││DISBURSED││ AVG TAT││ CONV % │   KPI ROW 2  │
│ │   9    ││   5    ││   4    ││ ₹42.5Cr││ 31 days││  34%   │              │
│ └────────┘└────────┘└────────┘└────────┘└────────┘└────────┘              │
├────────────────────────────────────┬──────────────────────────────────────┤
│  LOAN PIPELINE FUNNEL (₹ value)     │  RED / CRITICAL CASES (🔴🟠🟣)        │
│  Lead        ████████████ ₹210Cr    │  ▸ ABC Traders   🔴 Doc 5d  RM:Sunil │
│  Underwriting ████████ ₹150Cr       │  ▸ XYZ Steel     🟣 QC block  CM     │
│  Submitted    █████ ₹95Cr           │  ▸ PQR Foods     🔵 Bank 8d   RM:Ria │
│  Sanctioned   ███ ₹58Cr             │  ▸ LMN Auto      🟠 CMA 2d   CA:Neha │
│  Disbursed    ██ ₹42Cr              │  [see all escalations →]             │
├────────────────────────────────────┼──────────────────────────────────────┤
│  RM-WISE ACTIVE CASES               │  BANK-WISE APPROVAL %                 │
│  Sunil ████████ 18                  │  SBI    ███████ 78%                   │
│  Ria   ██████ 14                    │  HDFC   ██████ 71%                    │
│  Amit  █████ 11                     │  BOB    █████ 64%                     │
│  Neha  ████ 9                       │  Axis   ████ 59%                      │
├────────────────────────────────────┴──────────────────────────────────────┤
│  INDUSTRY MIX 🥧   |   CA WORKLOAD 📊   |   TEAM PRODUCTIVITY 📈            │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## 7. Document Checklists by Constitution

**Legend:** ✅ Mandatory · ⭕ Optional · 🏦 Bank-specific

### Common (all constitutions)
✅ Loan application form · ✅ KYC of entity & promoters (PAN, Aadhaar, address proof) · ✅ Audited financials — 3 yrs · ✅ ITR + computation — 3 yrs · ✅ GST returns — 12 months · ✅ Bank statements — 12 months (all accounts) · ✅ Existing sanction letters & repayment track · ✅ Provisional/estimated financials (current FY) · ✅ CMA data · ⭕ Project report · ✅ CIBIL consent · 🏦 Bank's own application & declarations

### Proprietorship
✅ Proprietor PAN & Aadhaar · ✅ Shop & Establishment / Udyam / Trade license · ✅ GST certificate · ✅ Individual ITR (proprietor) · ⭕ Rent agreement of premises

### Partnership
✅ Partnership deed (registered) · ✅ Firm PAN · ✅ Partner KYC (all) · ✅ Firm registration certificate · ✅ Authority letter / partner authorization · 🏦 Mutual guarantee of partners

### LLP
✅ LLP agreement · ✅ Certificate of incorporation (MCA) · ✅ LLP PAN · ✅ DPIN of partners · ✅ Latest MCA filings (Form 8 & 11) · ✅ Designated partner KYC · 🏦 Board/partner resolution to borrow

### Private Limited
✅ Certificate of incorporation · ✅ MOA & AOA · ✅ Company PAN · ✅ Board resolution to borrow & create charge · ✅ Shareholding pattern / list of directors (MCA) · ✅ Director KYC & DIN · ✅ Latest ROC filings (AOC-4, MGT-7) · 🏦 Statutory auditor details

### Public Limited
✅ All Pvt Ltd docs, plus: · ✅ Certificate of commencement (if applicable) · ✅ Annual report · ✅ Stock exchange filings (if listed) · ✅ Credit rating rationale · 🏦 Shareholders' resolution (special, if borrowing limits exceeded)

---

## 8. Query Management

| Field | Description |
|---|---|
| Query ID | Auto (Q-2026-0001) |
| Type | Client / Internal / Bank |
| Linked Case | FK to Case |
| Raised By | Person/Bank |
| Raised On | Date |
| Description | Text |
| Category | Document / Financial / Legal / Clarification / Compliance |
| Responsible Person | Owner |
| Pending Since | Days computed |
| Priority | High / Med / Low |
| Expected Resolution Date | Date (drives SLA) |
| Status | Open / In-Progress / Awaiting Info / Resolved |
| Resolution Notes | Text |
| Resolved On | Date |

**Rules:** A **Bank Query** auto-moves the case to Stage 22 and starts a 1-day reply SLA. Any query open past its expected resolution date turns 🔴 and escalates. Open bank queries block progression past Stage 23.

---

## 9. Alerts & Automation

| Automation | Trigger | Action |
|---|---|---|
| Missing-document reminder | Doc checklist item open >24h | WhatsApp/email to client + RM; repeat every 48h |
| SLA breach alert | `now > due_date` | Notify owner + L1; flag 🔴/🟠 |
| Auto-escalation | Breach persists per ladder | Reassign/notify L2 → L3; log audit |
| Bank follow-up reminder | Stage 21/26/27 + 2-day cadence | Task to RM: "Follow up with bank" |
| Client follow-up reminder | ⚫ status >2 days | Task to RM + auto client nudge |
| Renewal reminder | 90/60/30 days before facility due | Task to Relationship Mgr |
| Daily pending report | 09:00 IST daily | Email each owner their open + due-today items |
| Weekly management dashboard | Monday 09:00 | PDF snapshot to CEO/Heads |
| Stage-entry checklist push | On stage change | Auto-create subtask checklist for new owner |
| Sanction-condition tracker | Stage 28 | Parse conditions into compliance tasks |
| Duplicate-lead detection | On lead create | Match PAN/mobile; flag possible duplicate |
| Idle-case sweep | No activity 5 days | Flag "stalled" on CEO dashboard |

---

## 10. Reports

| Report | Frequency | Key Columns |
|---|---|---|
| Daily MIS | Daily | New leads, stage moves, breaches, disbursals, today's dues |
| Weekly MIS | Weekly | Pipeline movement, submissions, sanctions, aging |
| Monthly MIS | Monthly | Leads, conversions, disbursed value, TAT, revenue |
| RM Performance | Monthly | Leads handled, conversion %, avg doc-collection time, value |
| CA Productivity | Monthly | Cases done, avg underwriting TAT, QC rejection rate |
| Bank Performance | Monthly | Submitted, sanctioned, approval %, avg sanction TAT, ROI |
| Turnaround Time (TAT) | Weekly/Monthly | Stage-wise avg days, end-to-end TAT, bottleneck stage |
| Loan Amount Pipeline | Weekly | ₹ value by stage & probability-weighted |
| Conversion Funnel | Monthly | Lead→Elig→Submitted→Sanctioned→Disbursed drop-offs |
| Revenue Report | Monthly | Fee (login/processing/success), realized vs pending |
| Case Aging | Weekly | Days in current stage, oldest cases |
| Pending Document | Daily | Case, missing docs, days pending, RM |
| Pending Query | Daily | Open queries by type, age, owner |

---

## 11. CRM Field Catalog (grouped)

**Lead Details:** Lead ID · Source (Referral/Digital/DSA/Walk-in) · Date received · Product · Amount sought · Urgency · Assigned RM · Lead status · First-contact date.

**Client Details:** Client ID · Legal name · Constitution · Industry/sub-sector · Incorporation date · Vintage · Registered & business address · Contact person · Mobile/email · Website · Udyam/GSTIN/PAN · Group/associate concerns.

**Financial Information:** Turnover (3 yr + proj.) · EBITDA & margin · PAT · Net worth/TNW · Current ratio · TOL/TNW · DSCR · Working capital gap · MPBF · Drawing power · Existing exposure · Contingent liabilities.

**Banking Details:** Current banker · Banking vintage · Existing CC/OD limit & utilization · Term loans · Conduct/bounces · Avg bank balance · Other lenders.

**Proposal Details:** Case ID · Facility type (CC/OD/WCDL/LC/BG) · Fund/non-fund split · Proposed limit · Security offered · Margin · Pricing ask · Internal risk grade · Credit note version · QC status.

**Bank Interaction:** Bank(s) selected · Branch/RM · Submission date · Query log · Site-visit date · Credit committee date · Sanction status · Negotiated ROI/charges.

**Documentation:** Checklist status · Doc repository links · Legal opinion · Valuation report(s) · Title search · Charge/CERSAI/ROC filing · Insurance details · Vetting status.

**Sanction:** Sanction date · Sanctioned amount · Terms & conditions · Acceptance date · Covenants · Validity/expiry.

**Disbursement:** Pre-disb. compliance status · Disbursement approval date · Released amount · Release date · Mode · Utilization confirmation.

**Post-Disbursement:** Handover date · Relationship manager · Review/renewal due date · Follow-up log · Cross-sell flags.

**Internal Notes:** Free-text notes · Risk observations · Client sentiment · Next action · Reminders.

**Audit Trail (system):** Field change history · Stage transitions (from→to, by whom, timestamp) · SLA events · Escalations · Document upload log · Communication log.

---

## 12. Deliverables

### 12.1 Workflow Map (phase view)

```mermaid
flowchart TD
    A[Lead Received] --> B[RM Assigned] --> C[Client Discussion] --> D[Profiling]
    D --> E{Eligibility Check}
    E -- Reject --> X[Lead Closed / Nurture]
    E -- Proceed --> F[Documents Requested]
    F --> G[Partial Docs] --> H[Complete Docs]
    H --> I[CA Verification]
    I --> J[Financial / GST / ITR / Banking Analysis]
    J --> K[Ratio Analysis] --> L[CMA] --> M[Project Report] --> N[Credit Note]
    N --> O{Internal QC}
    O -- Rework --> J
    O -- Pass --> P[Internal Approval] --> Q[Bank Selection]
    Q --> R[Submitted to Bank]
    R --> S{Bank Query?}
    S -- Yes --> T[Query Replied] --> R
    S -- No --> U[Site Visit] --> V[Bank Discussion] --> W[Credit Committee]
    W --> Y{Sanctioned?}
    Y -- No --> X
    Y -- Yes --> Z[Sanction Letter] --> AA[Acceptance]
    AA --> AB[Legal Docs] --> AC[Valuation] --> AD[Mortgage] --> AE[Docs Completed]
    AE --> AF[Pre-Disb Compliance] --> AG[Disbursement Approved] --> AH[Disbursed]
    AH --> AI[Case Closed] --> AJ[Handover] --> AK[Post-Disb Follow-up]
```

### 12.2 Process Documentation
Each of the 39 stages is documented with: **Purpose · Entry criteria · Subtask checklist (Section 3) · Owner & SLA (Section 4) · Exit criteria · Outputs · Common failure modes.** Entry criteria = previous stage's exit criteria satisfied + required approvals. This document + Sections 3–4 constitute the process manual.

### 12.3 Standard Operating Procedure (SOP) — condensed
1. **Intake:** Ops/RM logs every lead within 4 hrs; duplicate check; assign RM.
2. **Profiling & Eligibility:** RM completes profile + first-cut scorecard; two Reds → Credit Manager go/no-go.
3. **Documentation:** RM issues checklist by constitution (Section 7); reminders auto-fire; case cannot enter underwriting until "Complete Docs".
4. **Underwriting:** CA verifies source docs, computes ratios/MPBF/DP, builds CMA & project report; Credit Analyst drafts credit note.
5. **QC gate:** Credit Manager runs QC checklist; failures return to CA with notes (tracked as rework); Credit Head approves.
6. **Bank selection & submission:** Match case to best-fit bank (policy, sector appetite, pricing, TAT); Ops submits same day; log acknowledgment.
7. **Bank interaction:** RM owns follow-up on 2-day cadence; queries logged & answered within SLA; nothing progresses with an open bank query.
8. **Sanction & documentation:** On sanction, parse conditions into tasks; legal/valuation/mortgage run partly in parallel; vet all docs.
9. **Pre-disbursement:** Credit Manager confirms every condition met; signed checklist mandatory before release.
10. **Closure & handover:** Confirm disbursement & utilization; hand to Relationship Manager; set renewal reminders.
11. **Always-on:** One owner + one stage + live SLA per case; breaches auto-escalate; daily/weekly reports auto-generated.

### 12.4 CRM Database Schema (relational)

```
CLIENT (client_id PK, name, constitution, industry, incorp_date, vintage,
        pan, gstin, udyam, address, contact, email, mobile, net_worth, created_at)

PROMOTER (promoter_id PK, client_id FK, name, dob, pan, din, shareholding_pct,
          net_worth, cibil_score, guarantor_flag)

CASE (case_id PK, client_id FK, lead_id FK, product, amount_sought, fund_based,
      non_fund_based, purpose, urgency, current_stage, status_light, rm_id FK,
      ca_id FK, credit_mgr_id FK, sla_due_date, risk_grade, created_at, closed_at)

LEAD (lead_id PK, client_id FK, source, received_date, assigned_rm FK,
      status, first_contact_date)

FINANCIALS (fin_id PK, client_id FK, fy, turnover, ebitda, pat, tnw,
            current_ratio, tol_tnw, dscr, wc_gap, mpbf, drawing_power, is_projected)

BANKING (bank_id PK, client_id FK, bank_name, account_type, sanctioned_limit,
         utilization, conduct, avg_balance, bounces_count)

DOCUMENT (doc_id PK, case_id FK, doc_type, mandatory_flag, status,
          file_url, uploaded_by, uploaded_at)

STAGE_HISTORY (id PK, case_id FK, from_stage, to_stage, moved_by FK,
               timestamp, sla_met_flag)

QUERY (query_id PK, case_id FK, type, category, raised_by, raised_on,
       responsible_id FK, expected_resolution, status, resolved_on)

BANK_SUBMISSION (sub_id PK, case_id FK, bank_name, branch, submitted_date,
                 sanction_status, sanctioned_amount, roi, sanction_date)

SANCTION (sanction_id PK, case_id FK, sanctioned_amount, sanction_date,
          conditions, acceptance_date, validity_date)

DISBURSEMENT (disb_id PK, case_id FK, approval_date, released_amount,
              release_date, mode, utilization_confirmed)

TASK (task_id PK, case_id FK, stage, title, owner_id FK, due_date,
      status, priority)

USER (user_id PK, name, role, department, email, active_flag)

AUDIT_LOG (log_id PK, case_id FK, entity, field, old_value, new_value,
           changed_by FK, timestamp)
```
**Key relationships:** CLIENT 1—* CASE; CASE 1—* DOCUMENT/QUERY/TASK/STAGE_HISTORY/BANK_SUBMISSION; CASE 1—1 SANCTION 1—1 DISBURSEMENT; CLIENT 1—* PROMOTER/FINANCIALS/BANKING.

### 12.5 Kanban Board Stages (swimlanes = RM or CA)

```
📥 NEW     🔍 UNDER-      📝 UNDER-      ✅ QC &      🏦 WITH      📄 SANCTION   💰 DISBURSE   ✔ CLOSED
LEADS      QUALIFY        WRITING       APPROVAL     BANK         & DOCS        MENT
─────────────────────────────────────────────────────────────────────────────────────────────
Lead       Profiling      CA Verify     Internal QC  Submitted    Sanction Rcvd Pre-Disb      Case Closed
RM Assign  Eligibility    Fin Analysis  Approved     Query        Acceptance    Disb Approved Handover
Discussion Docs Req'd      CMA/PR        Bank Select  Site Visit   Legal/Val     Disbursed     Follow-up
           Docs Complete   Credit Note                Committee     Mortgage
```
Each card shows: Client · ₹ amount · Owner · Status light · Days-in-stage · Next action. WIP limits per column (e.g., CA column max 6/analyst) prevent overload.

### 12.6 Excel Tracker Format (master sheet columns)

`Case ID | Client | Constitution | Industry | Loan Amt | Purpose | Urgency | RM | CA | Current Stage | Stage Owner | Status Light | SLA Due | Days in Stage | Docs % | Bank | Submission Date | Query Open? | Sanction Status | Sanction Amt | Disb Status | Disb Amt | Fee Status | Aging (days) | Next Action | Remarks`

Add sheets: `Dashboard` (pivot-driven KPIs), `Doc Checklist`, `Query Log`, `SLA Matrix`, `Team Load`. Use conditional formatting on `Status Light` (color fill) and `SLA Due` (red if past).

### 12.7 RACI Matrix (key activities)

| Activity | RM | CA | Credit Mgr | Credit Head | Ops | Legal | CEO |
|---|---|---|---|---|---|---|---|
| Lead capture & profiling | **R/A** | I | I | I | C | – | I |
| Eligibility decision | R | C | **A** | I | – | – | I |
| Document collection | **R/A** | I | I | – | C | – | – |
| Financial analysis & CMA | I | **R/A** | C | I | – | – | – |
| Credit note | C | R | **A** | I | – | – | – |
| Internal QC | I | C | **R/A** | I | – | – | – |
| Internal approval | I | I | C | **R/A** | I | – | I |
| Bank selection | C | I | C | **R/A** | I | – | I |
| Submission | I | I | I | I | **R/A** | – | – |
| Query resolution | R | R | **A** | C | I | C | – |
| Legal/valuation/mortgage | I | I | C | I | R | **R/A** | – |
| Pre-disb compliance | I | I | **R/A** | C | R | C | I |
| Disbursement & closure | R | I | C | I | **R/A** | I | I |
| Handover & renewal | **R/A** | – | I | I | I | – | – |

**R**=Responsible · **A**=Accountable · **C**=Consulted · **I**=Informed.

### 12.8 SLA Matrix
Consolidated in **Section 4**. Summary of internal-effort SLAs: Lead assignment 4h · Profiling 2d · Eligibility 1d · Docs 3d · Financial analysis 2d · GST/ITR/Banking 1d each · CMA 1d · Credit note 1d · QC 4h · Approval 4h · Submission same-day · Query reply 1d · Legal 3d · Valuation 3d · Mortgage 2d · Pre-disb 1d. **End-to-end internal target: ≤12 working days** (excluding bank-side and client-wait time).

### 12.9 Dashboard Wireframe
See **Section 6.3**. Complementary role views: **RM view** (my cases, today's dues, follow-ups), **CA view** (underwriting queue, WIP limit, QC rejections), **Ops view** (submissions, valuations, disbursements pending).

### 12.10 Best Practices (top Indian NBFCs & loan consulting firms)
1. **Single source of truth** — one CRM/LOS; no parallel Excel silos (Excel only as an export/backup).
2. **Maker-checker discipline** — CA (maker) + Credit Manager (checker) before every bank submission.
3. **Digital document vault** — indexed, versioned, access-controlled; DigiLocker/API pulls for GST, CIBIL, MCA where possible.
4. **STP for early stages** — auto-pull CIBIL, GST, bank-statement analyzers (e.g., Perfios/Finbox-style) to cut manual TAT.
5. **Bank-fit engine** — maintain a live matrix of each bank's sector appetite, ticket size, ROI, TAT, and rejection reasons; route accordingly.
6. **WIP limits & load balancing** — cap concurrent cases per CA/RM to protect quality.
7. **Zero-orphan rule** — every case always has an owner and a live SLA; nightly sweep flags idle/orphaned cases.
8. **Escalation by default** — breaches escalate automatically, not by memory; management sees red before the client does.
9. **Sanction-condition automation** — parse conditions into tracked tasks so nothing is missed pre-disbursement.
10. **Client self-service** — portal/WhatsApp bot for document upload & status; cuts follow-up load.
11. **TAT analytics & bottleneck reviews** — weekly review of the slowest stage; continuous improvement.
12. **Renewal pipeline** — treat renewals as a recurring revenue engine with 90/60/30-day reminders.
13. **Data security & compliance** — role-based access, audit trail, consent management (DPDP Act), retention policy.
14. **Fee lifecycle tracking** — login/processing/success fees tracked to realization; tie revenue reports to disbursement.

---

## Implementation Notes by Platform

| Platform | Best fit for | How to map this design |
|---|---|---|
| **Zoho CRM** | Full LOS on a budget | Modules = CLIENT/CASE/etc.; Blueprint = 39-stage workflow with SLA & transitions; Zoho Flow for automations; Analytics for dashboards |
| **Salesforce** | Enterprise scale | Custom objects + Flow/Approval Processes; Path for stages; Einstein/Reports for dashboards; strong RBAC |
| **Monday.com** | Fast visual rollout | Boards per phase, status columns = traffic lights, automations for SLA, dashboards for CEO view |
| **ClickUp** | Task-heavy teams | Spaces/Lists = phases, custom statuses = 39 stages, custom fields = schema, automations + dashboards |
| **Airtable** | Lightweight, flexible | Tables = schema, Interfaces = dashboards, Automations for alerts; good for <a few hundred cases |
| **Custom LOS** | Max control/STP | Build on the Section 12.4 schema; integrate CIBIL/GST/bank-analyzer APIs; event-driven SLA engine |

**Recommended starting point:** For a growing consulting firm handling hundreds of cases, **Zoho CRM (Blueprint + Flow + Analytics)** gives the best ratio of workflow rigor, automation, and cost — with a migration path to a custom LOS once volumes justify STP integrations.
```


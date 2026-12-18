// Automation & alerts engine.
//
// Runs on a timer inside the server (no external cron needed) and raises in-app
// notifications + emails. Every alert is de-duplicated by `dedupe_key` + a cooldown
// so a rule firing every 10 minutes doesn't spam the same person repeatedly.
import { db, storageStats } from './db.js';
import { stageBySeq } from './stages.js';
import { computeLight, daysInStage, pendencyLight } from './status.js';
import { sendMail, mailConfigured } from './mailer.js';

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const APP_URL = process.env.APP_URL || 'http://localhost:4000';
const RUN_EVERY_MIN = Number(process.env.AUTOMATION_INTERVAL_MIN || 10);
const DIGEST_HOUR = Number(process.env.DIGEST_HOUR || 9);
const WEEKLY_DAY = Number(process.env.WEEKLY_DIGEST_DAY ?? 1); // 0=Sun, 1=Mon
// Warn Admin when the data volume drops below this much free space (GB).
const DISK_WARN_GB = Number(process.env.DISK_WARN_GB || 20);
// EMAIL_ALERTS=off → alerts still appear in the 🔔 bell but nothing is emailed.
// Useful while trialling with demo cases so real staff aren't mailed about fake ones.
const EMAIL_ALERTS = String(process.env.EMAIL_ALERTS || 'on').toLowerCase() !== 'off';

// Escalation ladder per owning role: [L1 on breach, L2 at +1 day, L3 at +2 days]
const CHAIN = {
  RM: ['SalesHead', 'BusinessHead', 'CEO'],
  CA: ['CreditManager', 'CreditHead', 'BusinessHead'],
  CreditAnalyst: ['CreditManager', 'CreditHead', 'BusinessHead'],
  CreditManager: ['CreditHead', 'BusinessHead', 'CEO'],
  CreditHead: ['BusinessHead', 'CEO', 'CEO'],
  SalesHead: ['BusinessHead', 'CEO', 'CEO'],
  Ops: ['BusinessHead', 'CEO', 'CEO'],
  Legal: ['BusinessHead', 'CEO', 'CEO'],
  RelationshipManager: ['SalesHead', 'BusinessHead', 'CEO'],
};

const nowISO = () => new Date().toISOString();
const userById = (id) => (id ? db.prepare('SELECT * FROM users WHERE id=? AND active=1').get(id) : null);
// A user holds many roles (CSV), so match against the list, not a single value.
const usersByRole = (role) =>
  db.prepare("SELECT * FROM users WHERE active=1 AND (',' || COALESCE(roles, role) || ',') LIKE ?").all(`%,${role},%`);
const clientName = (id) => db.prepare('SELECT name FROM clients WHERE id=?').get(id)?.name || 'Client';

// Escalations must always land on somebody. If nobody holds the role for this
// level (small teams often have gaps, e.g. no SalesHead), walk further up the
// chain, and fall back to Admin so an alert is never silently dropped.
function escalationTargets(chain, level) {
  for (let i = level - 1; i < chain.length; i++) {
    const users = usersByRole(chain[i]);
    if (users.length) return { users, role: chain[i] };
  }
  const admins = usersByRole('Admin');
  return { users: admins, role: 'Admin' };
}

// The person responsible for a case's *current* stage: the named assignee where the
// stage is owned by RM/CA/Credit Manager, otherwise everyone holding that role.
function stageOwners(c) {
  const stage = stageBySeq[c.current_stage_seq];
  if (!stage) return [];
  const named = { RM: c.rm_id, CA: c.ca_id, CreditManager: c.credit_mgr_id }[stage.ownerRole];
  if (named) { const u = userById(named); return u ? [u] : []; }
  return usersByRole(stage.ownerRole);
}

// Insert a notification unless the same dedupe_key fired for this user recently.
function notify({ userId, caseId, type, severity = 'info', title, body, dedupeKey, cooldownHours = 24, email = true }) {
  if (!userId) return false;
  if (dedupeKey) {
    const since = new Date(Date.now() - cooldownHours * HOUR).toISOString();
    const dupe = db.prepare('SELECT id FROM notifications WHERE user_id=? AND dedupe_key=? AND created_at > ?')
      .get(userId, dedupeKey, since);
    if (dupe) return false;
  }
  db.prepare(`INSERT INTO notifications (user_id,case_id,type,severity,title,body,dedupe_key,emailed,created_at)
              VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(userId, caseId || null, type, severity, title, body || '', dedupeKey || null, email ? 1 : 0, nowISO());

  if (email && EMAIL_ALERTS) {
    const u = userById(userId);
    if (u?.email) {
      const link = caseId ? `\n\nOpen the case: ${APP_URL}/cases/${caseId}` : `\n\n${APP_URL}`;
      sendMail({ to: u.email, subject: title, text: `Hi ${u.name},\n\n${body}${link}\n\n— FinAxis LOS` })
        .catch((e) => console.error('mail error', e.message));
    }
  }
  return true;
}

// ---------------- rules ----------------
export function runAutomation() {
  const started = Date.now();
  const counts = { sla_breach: 0, escalation: 0, approval_pending: 0, docs_missing: 0, query_overdue: 0, followup: 0, pendency_overdue: 0, disk_low: 0 };
  const active = db.prepare('SELECT * FROM cases WHERE outcome IS NULL').all();

  for (const c of active) {
    const stage = stageBySeq[c.current_stage_seq];
    if (!stage) continue;
    const light = computeLight(c);
    const inStage = daysInStage(c);
    const name = clientName(c.client_id);
    const owners = stageOwners(c);

    // 1. SLA breach → tell the owner, then walk the escalation ladder
    if (light === 'delayed' || light === 'critical') {
      const overdueDays = (Date.now() - new Date(c.sla_due)) / DAY;
      for (const o of owners) {
        if (notify({
          userId: o.id, caseId: c.id, type: 'sla_breach',
          severity: light === 'critical' ? 'critical' : 'warning',
          title: `${light === 'critical' ? '🔴 Critical delay' : '🟠 SLA breached'}: ${c.code} — ${name}`,
          body: `"${stage.name}" is ${overdueDays.toFixed(1)} day(s) past its SLA (${stage.slaHours}h). You are the owner of this stage.`,
          dedupeKey: `sla:${c.id}`, cooldownHours: 24,
        })) counts.sla_breach++;
      }

      const level = overdueDays > 2 ? 3 : overdueDays > 1 ? 2 : 1;
      if (level > (c.escalation_level || 0)) {
        const chain = CHAIN[stage.ownerRole] || ['BusinessHead', 'CEO', 'CEO'];
        for (let l = (c.escalation_level || 0) + 1; l <= level; l++) {
          const { users: targets, role: targetRole } = escalationTargets(chain, l);
          for (const mgr of targets) {
            // don't escalate a case to the very person who owns the stage
            if (owners.some((o) => o.id === mgr.id)) continue;
            if (notify({
              userId: mgr.id, caseId: c.id, type: 'escalation', severity: 'critical',
              title: `⚠️ Escalation L${l}: ${c.code} — ${name}`,
              body: `"${stage.name}" (owner: ${stage.ownerRole}) is ${overdueDays.toFixed(1)} day(s) overdue and has been escalated to you as ${targetRole} at level ${l}.`,
              dedupeKey: `esc:${c.id}:L${l}`, cooldownHours: 24 * 365, // once per level, ever
            })) counts.escalation++;
          }
        }
        db.prepare('UPDATE cases SET escalation_level=? WHERE id=?').run(level, c.id);
      }
    } else if ((c.escalation_level || 0) > 0) {
      db.prepare('UPDATE cases SET escalation_level=0 WHERE id=?').run(c.id); // back on track
    }

    // 2. Management approval sitting unattended
    if (c.approval_pending && inStage >= 0 && stage.approval) {
      const hoursWaiting = (Date.now() - new Date(c.stage_entered_at)) / HOUR;
      if (hoursWaiting >= 4) {
        for (const mgr of [...usersByRole('CreditManager'), ...usersByRole('CreditHead')]) {
          if (notify({
            userId: mgr.id, caseId: c.id, type: 'approval_pending', severity: 'warning',
            title: `🟣 Approval needed: ${c.code} — ${name}`,
            body: `"${stage.name}" has been awaiting management approval for ${Math.round(hoursWaiting)}h.`,
            dedupeKey: `appr:${c.id}`, cooldownHours: 24,
          })) counts.approval_pending++;
        }
      }
    }

    // 3. Missing documents while in the documentation phase
    if (stage.phase === 'Documentation' && inStage >= 1) {
      const pending = db.prepare("SELECT COUNT(*) n FROM documents WHERE case_id=? AND status='pending'").get(c.id).n;
      if (pending > 0) {
        for (const o of owners) {
          if (notify({
            userId: o.id, caseId: c.id, type: 'docs_missing', severity: 'warning',
            title: `📄 ${pending} document(s) pending: ${c.code} — ${name}`,
            body: `${pending} checklist item(s) still outstanding after ${inStage} day(s). Chase the client.`,
            dedupeKey: `docs:${c.id}`, cooldownHours: 48,
          })) counts.docs_missing++;
        }
      }
    }

    // 4. Waiting on client/bank → 2-day follow-up cadence
    if ((light === 'client' || light === 'bank') && inStage >= 2) {
      const who = light === 'bank' ? `the bank${c.bank ? ` (${c.bank})` : ''}` : 'the client';
      for (const o of owners) {
        if (notify({
          userId: o.id, caseId: c.id, type: 'followup', severity: 'info',
          title: `⏰ Follow up with ${light === 'bank' ? 'bank' : 'client'}: ${c.code} — ${name}`,
          body: `"${stage.name}" has been waiting on ${who} for ${inStage} day(s). Time for a follow-up.`,
          dedupeKey: `followup:${c.id}`, cooldownHours: 48,
        })) counts.followup++;
      }
    }
  }

  // 5. Queries past their expected resolution date
  const overdueQueries = db.prepare(`SELECT * FROM queries WHERE status != 'resolved' AND expected_resolution IS NOT NULL AND expected_resolution < ?`).all(nowISO());
  for (const q of overdueQueries) {
    const c = db.prepare('SELECT * FROM cases WHERE id=?').get(q.case_id);
    if (!c || c.outcome) continue;
    if (notify({
      userId: q.responsible_id, caseId: q.case_id, type: 'query_overdue', severity: 'warning',
      title: `❓ Query overdue: ${q.code} — ${clientName(c.client_id)}`,
      body: `${q.type} query "${(q.description || '').slice(0, 120)}" passed its expected resolution date.`,
      dedupeKey: `query:${q.id}`, cooldownHours: 24,
    })) counts.query_overdue++;
  }

  // 6. Partner document pendencies overdue on FinAxis's side (open/rejected = our turn).
  // The clock pauses while it's the partner's turn (submitted), so only these can breach.
  const openPend = db.prepare("SELECT * FROM pendencies WHERE status IN ('open','rejected')").all();
  for (const pe of openPend) {
    if (pendencyLight(pe) !== 'overdue') continue;
    const c = db.prepare('SELECT id, code, client_id, rm_id, ca_id, credit_mgr_id, outcome FROM cases WHERE id=?').get(pe.case_id);
    if (!c || c.outcome) continue;
    const partnerName = db.prepare('SELECT name FROM partners WHERE id=?').get(pe.partner_id)?.name || 'A partner';
    let targetIds = [c.rm_id, c.ca_id, c.credit_mgr_id].filter(Boolean);
    if (!targetIds.length) targetIds = usersByRole('Admin').map((u) => u.id);
    const seen = new Set();
    for (const uid of targetIds) {
      if (!uid || seen.has(uid)) continue;
      seen.add(uid);
      if (notify({
        userId: uid, caseId: c.id, type: 'pendency_overdue', severity: 'warning',
        title: `🔴 Pendency overdue: ${c.code} — ${clientName(c.client_id)}`,
        body: `${partnerName}'s document request "${pe.title}" is past its response SLA. Upload the documents in the case's 🤝 Pendencies tab.`,
        dedupeKey: `pend:${pe.id}`, cooldownHours: 24,
      })) counts.pendency_overdue++;
    }
  }

  // ---- low disk space ----
  // Attachments are the only thing here that grows without bound, and running the volume dry
  // stops uploads AND database writes. Warn Admin early; once a day is plenty (cooldown 24h).
  const stats = storageStats();
  if (stats.disk && stats.disk.free < DISK_WARN_GB * 1024 ** 3) {
    const freeGb = (stats.disk.free / 1024 ** 3).toFixed(1);
    const usedGb = ((stats.uploads.bytes + stats.database.bytes) / 1024 ** 3).toFixed(1);
    for (const u of usersByRole('Admin')) {
      if (notify({
        userId: u.id, type: 'disk_low', severity: 'warning',
        title: `💾 Low disk space — ${freeGb} GB free`,
        body: `The drive holding the FinAxis data folder has ${freeGb} GB free, below the ${DISK_WARN_GB} GB warning level.\n\n`
          + `Documents + database currently use ${usedGb} GB across ${stats.uploads.files} file(s).\n\n`
          + `Free some space, or archive the documents of old closed cases (see DEPLOYMENT.md).`,
        dedupeKey: 'disk:low', cooldownHours: 24,
      })) counts.disk_low++;
    }
  }

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  console.log(`[automation] ran in ${Date.now() - started}ms — ${total} new alert(s)`, total ? counts : '');
  return { ok: true, counts, total, cases_scanned: active.length, mail: mailConfigured ? 'smtp' : 'logged' };
}

// ---------------- daily digest ----------------
export function runDailyDigest() {
  const today = new Date().toISOString().slice(0, 10);
  const users = db.prepare('SELECT * FROM users WHERE active=1').all();
  let sent = 0;

  for (const u of users) {
    const mine = db.prepare('SELECT * FROM cases WHERE outcome IS NULL AND (rm_id=? OR ca_id=? OR credit_mgr_id=?)').all(u.id, u.id, u.id);
    if (!mine.length) continue;
    const rows = mine.map((c) => ({ c, light: computeLight(c), stage: stageBySeq[c.current_stage_seq] }));
    const bad = rows.filter((r) => r.light === 'critical' || r.light === 'delayed');
    const due = rows.filter((r) => r.light === 'due_today');
    const waiting = rows.filter((r) => r.light === 'client' || r.light === 'bank');

    const line = (r) => `  • ${r.c.code} ${clientName(r.c.client_id)} — ${r.stage?.name} (${daysInStage(r.c)}d)`;
    const body = [
      `Your pending items as of ${today}:`,
      ``,
      `Overdue (${bad.length}):`, ...(bad.length ? bad.map(line) : ['  none 🎉']),
      ``,
      `Due today (${due.length}):`, ...(due.length ? due.map(line) : ['  none']),
      ``,
      `Waiting on client/bank (${waiting.length}):`, ...(waiting.length ? waiting.map(line) : ['  none']),
      ``,
      `Total active cases assigned to you: ${mine.length}`,
    ].join('\n');

    if (notify({
      userId: u.id, type: 'digest', severity: bad.length ? 'warning' : 'info',
      title: `📋 Daily pending report — ${bad.length} overdue, ${due.length} due today`,
      body, dedupeKey: `digest:${u.id}:${today}`, cooldownHours: 20,
    })) sent++;
  }
  console.log(`[automation] daily digest sent to ${sent} user(s)`);
  return { ok: true, sent };
}

// ---------------- weekly management digest ----------------
// Leadership needs the shape of the pipeline, not a personal to-do list.
export function runWeeklyDigest() {
  const weekAgo = new Date(Date.now() - 7 * DAY).toISOString();
  const all = db.prepare('SELECT * FROM cases').all();
  const active = all.filter((c) => !c.outcome);
  const rows = active.map((c) => ({ c, light: computeLight(c), stage: stageBySeq[c.current_stage_seq] }));

  const newLeads = all.filter((c) => c.created_at >= weekAgo);
  const sanctioned = all.filter((c) => c.sanction_date && c.sanction_date >= weekAgo);
  const disbursed = all.filter((c) => c.disbursed_date && c.disbursed_date >= weekAgo);
  const disbursedValue = disbursed.reduce((a, c) => a + (c.disbursed_amount || 0), 0);
  const moves = db.prepare('SELECT COUNT(*) n FROM stage_history WHERE created_at >= ?').get(weekAgo).n;
  const breached = rows.filter((r) => r.light === 'critical' || r.light === 'delayed');
  const openQueries = db.prepare("SELECT COUNT(*) n FROM queries WHERE status != 'resolved'").get().n;
  const pipelineValue = active.reduce((a, c) => a + (c.amount_sought || 0), 0);
  const feesOutstanding = all.reduce((a, c) => a + Math.max(0, (c.fee_amount || 0) - (c.fee_received || 0)), 0);

  const cr = (n) => `₹${(n / 1e7).toFixed(2)} Cr`;
  const body = [
    `Week in review (last 7 days)`,
    ``,
    `New leads:            ${newLeads.length}`,
    `Stage movements:      ${moves}`,
    `Sanctioned:           ${sanctioned.length}`,
    `Disbursed:            ${disbursed.length}  (${cr(disbursedValue)})`,
    ``,
    `Active pipeline:      ${active.length} cases (${cr(pipelineValue)})`,
    `Breaching SLA:        ${breached.length}`,
    `Open queries:         ${openQueries}`,
    `Fees outstanding:     ${cr(feesOutstanding)}`,
    ``,
    breached.length ? `Needs attention:` : `No cases are overdue. 🎉`,
    ...breached.slice(0, 12).map((r) => `  • ${r.c.code} ${clientName(r.c.client_id)} — ${r.stage?.name} (${daysInStage(r.c)}d, ${r.light})`),
    breached.length > 12 ? `  …and ${breached.length - 12} more` : '',
  ].filter(Boolean).join('\n');

  const today = new Date().toISOString().slice(0, 10);
  let sent = 0;
  // management roles only
  const seen = new Set();
  for (const role of ['CEO', 'BusinessHead', 'CreditHead', 'Admin']) {
    for (const u of usersByRole(role)) {
      if (seen.has(u.id)) continue;
      seen.add(u.id);
      if (notify({
        userId: u.id, type: 'digest', severity: breached.length ? 'warning' : 'info',
        title: `📊 Weekly management report — ${disbursed.length} disbursed, ${breached.length} overdue`,
        body, dedupeKey: `weekly:${u.id}:${today}`, cooldownHours: 24 * 6,
      })) sent++;
    }
  }
  console.log(`[automation] weekly management digest sent to ${sent} manager(s)`);
  return { ok: true, sent };
}

// ---------------- scheduler ----------------
let lastDigestDate = null;
let lastWeeklyDate = null;

export function startAutomation() {
  setTimeout(() => { try { runAutomation(); } catch (e) { console.error('automation error', e); } }, 5000);
  setInterval(() => { try { runAutomation(); } catch (e) { console.error('automation error', e); } }, RUN_EVERY_MIN * 60 * 1000);

  // check every minute whether a digest is due (dedupe_key also guards against restarts)
  setInterval(() => {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    if (now.getHours() >= DIGEST_HOUR && lastDigestDate !== today) {
      lastDigestDate = today;
      try { runDailyDigest(); } catch (e) { console.error('digest error', e); }
    }
    // weekly management report: Mondays at the same hour
    if (now.getDay() === WEEKLY_DAY && now.getHours() >= DIGEST_HOUR && lastWeeklyDate !== today) {
      lastWeeklyDate = today;
      try { runWeeklyDigest(); } catch (e) { console.error('weekly digest error', e); }
    }
  }, 60 * 1000);

  console.log(`Automation: rules every ${RUN_EVERY_MIN} min · daily digest at ${DIGEST_HOUR}:00 · weekly report ${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][WEEKLY_DAY]} · alert emails ${EMAIL_ALERTS ? 'ON' : 'OFF (in-app bell only)'}`);
}

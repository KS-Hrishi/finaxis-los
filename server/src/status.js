// Traffic-light computation.
// Precedence (highest first), per the system design:
//   approval (🟣) > critical (🔴) > delayed (🟠) > due_today (🟡) > bank/client (🔵/⚫) > on_time (🟢)
import { stageBySeq } from './stages.js';

const DAY = 24 * 60 * 60 * 1000;

export const LIGHTS = {
  on_time:   { key: 'on_time',   emoji: '🟢', label: 'On Time' },
  due_today: { key: 'due_today', emoji: '🟡', label: 'Due Today' },
  delayed:   { key: 'delayed',   emoji: '🟠', label: 'Delayed 1–3 Days' },
  critical:  { key: 'critical',  emoji: '🔴', label: 'Critical Delay' },
  client:    { key: 'client',    emoji: '⚫', label: 'Waiting for Client' },
  bank:      { key: 'bank',      emoji: '🔵', label: 'Waiting for Bank' },
  approval:  { key: 'approval',  emoji: '🟣', label: 'Management Approval' },
  done:      { key: 'done',      emoji: '✅', label: 'Closed' },
};

const RANK = { approval: 7, critical: 6, delayed: 5, due_today: 4, bank: 3, client: 3, on_time: 1 };

function sameLocalDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

// caseRow needs: current_stage_seq, sla_due (ISO string), closed_at, approval_pending (0/1)
export function computeLight(caseRow, now = new Date()) {
  if (caseRow.closed_at) return 'done';
  const stage = stageBySeq[caseRow.current_stage_seq];
  const candidates = [];

  if (stage && stage.approval && caseRow.approval_pending) candidates.push('approval');
  if (stage && stage.wait === 'client') candidates.push('client');
  if (stage && stage.wait === 'bank') candidates.push('bank');

  if (caseRow.sla_due) {
    const due = new Date(caseRow.sla_due);
    if (now > due) {
      const overdueHours = (now - due) / (60 * 60 * 1000);
      candidates.push(overdueHours > 72 ? 'critical' : 'delayed'); // >3 days = critical
    } else if (sameLocalDay(due, now)) {
      candidates.push('due_today');
    } else {
      candidates.push('on_time');
    }
  }

  if (candidates.length === 0) return 'on_time';
  return candidates.sort((a, b) => RANK[b] - RANK[a])[0];
}

// Days a case has spent in its current stage.
export function daysInStage(caseRow, now = new Date()) {
  if (!caseRow.stage_entered_at) return 0;
  return Math.max(0, Math.floor((now - new Date(caseRow.stage_entered_at)) / DAY));
}

// Overall age of the case in days.
export function caseAge(caseRow, now = new Date()) {
  if (!caseRow.created_at) return 0;
  return Math.max(0, Math.floor((now - new Date(caseRow.created_at)) / DAY));
}

// ---------- pendency SLA (partner document requests) ----------
// The clock runs only while it's FinAxis's turn (open / rejected) and pauses while
// it's the partner's (submitted). Deadline = a partner-set due_date if given, else
// (start of the current actionable period) + PENDENCY_SLA_HOURS. Read from .env so
// it's tunable without a code change; sensible defaults if unset.
const pendSla = () => Number(process.env.PENDENCY_SLA_HOURS) || 48;
const pendWarn = () => Number(process.env.PENDENCY_SLA_WARN_HOURS) || 12;

export const PENDENCY_LIGHTS = {
  on_time:  { key: 'on_time',  emoji: '🟢', label: 'On time' },
  due_soon: { key: 'due_soon', emoji: '🟡', label: 'Due soon' },
  overdue:  { key: 'overdue',  emoji: '🔴', label: 'Overdue' },
  paused:   { key: 'paused',   emoji: '⏸️', label: 'With partner' },
  done:     { key: 'done',     emoji: '✅', label: 'Done' },
};

// pendencyRow needs: status, updated_at, raised_at, due_date
export function pendencyLight(p, now = new Date()) {
  if (p.status === 'accepted') return 'done';
  if (p.status === 'submitted') return 'paused';        // waiting on the partner to review
  // open or rejected → FinAxis's turn; clock started when it entered this status
  const start = new Date(p.updated_at || p.raised_at || now);
  const deadline = p.due_date ? new Date(p.due_date) : new Date(start.getTime() + pendSla() * 3600 * 1000);
  if (now > deadline) return 'overdue';
  if ((deadline - now) / (3600 * 1000) <= pendWarn()) return 'due_soon';
  return 'on_time';
}

// hours a pendency has been sitting on FinAxis's side (0 while paused/done)
export function pendencyActiveHours(p, now = new Date()) {
  if (p.status !== 'open' && p.status !== 'rejected') return 0;
  return Math.max(0, (now - new Date(p.updated_at || p.raised_at || now)) / (3600 * 1000));
}

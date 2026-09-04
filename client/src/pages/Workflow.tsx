import { useEffect, useState } from 'react';
import { api } from '../api';
import { Stage, LightMeta } from '../types';
import { Spinner } from '../components';

interface AutoStatus { mail: string; interval_min: number; digest_hour: number }

export default function Workflow() {
  const [stages, setStages] = useState<Stage[] | null>(null);
  const [lights, setLights] = useState<Record<string, LightMeta>>({});
  const [auto, setAuto] = useState<AutoStatus | null>(null);
  useEffect(() => {
    api.get<Stage[]>('/stages').then(setStages);
    api.get<Record<string, LightMeta>>('/lights').then(setLights);
    api.get<AutoStatus>('/automation/status').then(setAuto).catch(() => {});
  }, []);
  if (!stages) return <Spinner />;

  const phases = [...new Set(stages.map((s) => s.phase))];
  const waitLabel: any = { none: '—', client: 'Client', bank: 'Bank' };

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="card">
        <div className="card-head"><h3>Traffic-Light Status System</h3><span className="hint">auto-computed from SLA + stage</span></div>
        <div className="card-pad flex wrap" style={{ gap: 14 }}>
          {Object.values(lights).map((l) => (
            <span key={l.key} className={`light ${l.key}`} style={{ fontSize: 13 }}><span className="dot" />{l.emoji} {l.label}</span>
          ))}
        </div>
        <div className="card-pad faint" style={{ fontSize: 12, paddingTop: 0 }}>
          Precedence: 🟣 Approval &gt; 🔴 Critical &gt; 🟠 Delayed &gt; 🟡 Due Today &gt; 🔵/⚫ Waiting &gt; 🟢 On Time. External waits (client/bank) pause the internal SLA clock.
        </div>
      </div>

      <div className="card">
        <div className="card-head"><h3>39-Stage SLA & Ownership Matrix</h3><span className="hint">{stages.length} stages · {phases.length} phases</span></div>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>#</th><th>Stage</th><th>Phase</th><th>Owner Role</th><th className="num">SLA</th><th>Wait</th><th>Approval</th><th>Subtasks</th></tr></thead>
            <tbody>
              {stages.map((s) => (
                <tr key={s.seq}>
                  <td className="mono faint">{s.seq}</td>
                  <td style={{ fontWeight: 600 }}>{s.name}</td>
                  <td><span className="pill">{s.phase}</span></td>
                  <td>{s.ownerRole}</td>
                  <td className="num">{s.slaHours}h</td>
                  <td>{waitLabel[s.wait]}</td>
                  <td>{s.approval ? <span className="doc-status pending">Required</span> : <span className="faint">—</span>}</td>
                  <td className="faint" style={{ fontSize: 12, maxWidth: 320 }}>{s.subtasks.length ? s.subtasks.join(' · ') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Automation & Escalation Rules</h3>
          <span className="hint">
            {auto ? <>🟢 live · every {auto.interval_min} min · digest {auto.digest_hour}:00 · email: {auto.mail === 'smtp' ? 'SMTP' : 'logged to file'}</> : 'loading…'}
          </span>
        </div>
        <div className="card-pad">
          <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.9, fontSize: 13.5 }}>
            <li><b>SLA breach alert</b> — when a case passes its SLA due date, the light turns 🟠/🔴 and the stage owner is alerted.</li>
            <li><b>Auto-escalation ladder</b> — L1 Manager (on breach) → L2 Dept Head (+1 day) → L3 Business Head / CEO (+2 days). Fires once per level; resets when the case moves on.</li>
            <li><b>Missing-document reminder</b> — outstanding checklist items nudge the RM every 48h.</li>
            <li><b>Bank / client follow-up</b> — 2-day cadence reminders while a case waits externally.</li>
            <li><b>Management approval gate</b> — stages marked 🟣 cannot advance until approval is granted; approvers are nudged after 4h.</li>
            <li><b>Query overdue</b> — alerts the responsible person once a query passes its expected resolution date.</li>
            <li><b>Daily pending report</b> — every user gets their overdue / due-today / waiting list each morning.</li>
          </ul>
          {auto?.mail === 'logged' && (
            <div className="muted" style={{ fontSize: 12.5, marginTop: 14, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
              ℹ️ Alerts appear in the 🔔 bell for everyone. Email delivery is currently <b>off</b> — messages are written to
              <code> server/data/mail.log</code>. Add <code>SMTP_*</code> settings to <code>server/.env</code> to switch on real email.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

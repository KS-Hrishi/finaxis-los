import { ReactNode } from 'react';
import { LightMeta, PendencyEvent } from './types';
import { fmtDateTime } from './api';

const EVENT_ICON: Record<string, string> = { raised: '🤝', uploaded: '⬆️', rejected: '↩️', accepted: '✅' };
// Compact timeline of what happened to a pendency (raise → upload → reject → …).
export function PendencyTimeline({ events }: { events?: PendencyEvent[] }) {
  if (!events || !events.length) return null;
  const text = (e: PendencyEvent) => {
    const who = e.actor || 'someone';
    if (e.type === 'raised') return `Raised by ${who}`;
    if (e.type === 'uploaded') return `${e.note || 'Documents uploaded'} · ${who}`;
    if (e.type === 'rejected') return `Rejected by ${who}${e.note ? `: ${e.note}` : ''}`;
    if (e.type === 'accepted') return `Accepted by ${who}`;
    return e.type;
  };
  return (
    <div className="pend-timeline">
      {events.map((e) => (
        <div key={e.id} className={`pt-row ${e.type === 'rejected' ? 'pt-rej' : ''}`}>
          <span className="pt-ico">{EVENT_ICON[e.type] || '•'}</span>
          <span className="pt-text">{text(e)}</span>
          <span className="pt-time">{fmtDateTime(e.created_at)}</span>
        </div>
      ))}
    </div>
  );
}

// Small SLA chip for a partner document pendency (on time / due soon / overdue / with partner / done).
export function SlaLight({ light, meta, dueDate }: { light?: string; meta?: LightMeta; dueDate?: string | null }) {
  if (!light || !meta) return null;
  const title = dueDate ? `Needed by ${fmtDateTime(dueDate)}` : meta.label;
  return (
    <span className={`sla-light sla-${light}`} title={title}>
      <span className="sla-dot" />{meta.label}
    </span>
  );
}

export function Light({ meta }: { meta: LightMeta }) {
  if (!meta) return null;
  return (
    <span className={`light ${meta.key}`}>
      <span className="dot" />
      {meta.label}
    </span>
  );
}

export function LightDot({ meta }: { meta: LightMeta }) {
  if (!meta) return null;
  return <span className={`light ${meta.key}`} title={meta.label}><span className="dot" />{meta.emoji}</span>;
}

export function Pill({ kind, value }: { kind: string; value: string }) {
  return <span className={`pill ${kind}-${value}`}>{value}</span>;
}

export function Kpi({ label, value, sub, variant }: { label: string; value: ReactNode; sub?: string; variant?: string }) {
  return (
    <div className={`kpi ${variant || ''}`}>
      <div className="label">{label}</div>
      <div className="value mono">{value}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}

export function Bar({ label, value, max, display, green }: { label: string; value: number; max: number; display?: string; green?: boolean }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="bar-row">
      <div className="bar-label" title={label}>{label}</div>
      <div className="bar-track"><div className={`bar-fill ${green ? 'green' : ''}`} style={{ width: `${Math.max(pct, 2)}%` }} /></div>
      <div className="bar-val">{display ?? value}</div>
    </div>
  );
}

export function Card({ title, hint, children, action }: { title?: string; hint?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="card">
      {(title || action) && (
        <div className="card-head">
          <h3>{title}</h3>
          {action || (hint && <span className="hint">{hint}</span>)}
        </div>
      )}
      {children}
    </div>
  );
}

export function Spinner() { return <div className="spinner" />; }

export function Empty({ text }: { text: string }) { return <div className="empty">{text}</div>; }

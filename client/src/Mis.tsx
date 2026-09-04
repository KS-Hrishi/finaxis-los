import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, inr, fmtDate, fmtDateTime, downloadCSV } from './api';
import { Spinner, Kpi } from './components';

interface MisData {
  period: string; from: string; to: string;
  kpis: Record<string, number>;
  new_leads: any[]; disbursed: any[]; breached: any[]; moves: any[];
}

const TITLE: Record<string, string> = { daily: 'Today', weekly: 'Last 7 days', monthly: 'This month' };

export function MisView({ period }: { period: string }) {
  const [d, setD] = useState<MisData | null>(null);
  const nav = useNavigate();
  useEffect(() => { setD(null); api.get<MisData>(`/mis/${period}`).then(setD); }, [period]);
  if (!d) return <Spinner />;
  const k = d.kpis;

  // rows carrying an `id` link through to the case file
  const Section = ({ title, rows, cols, empty }: any) => (
    <div className="card">
      <div className="card-head">
        <h3>{title} <span className="faint" style={{ fontWeight: 400 }}>({rows.length})</span></h3>
        {rows.length > 0 && (
          <button className="btn btn-sm" onClick={() => downloadCSV(rows, `finaxis-${period}-${title.toLowerCase().replace(/\W+/g, '-')}.csv`)}>⬇ CSV</button>
        )}
      </div>
      <div className="table-wrap">
        <table className="data">
          {/* mark a column `num: true` and BOTH its header and cells get the same
              alignment + tabular figures — they can't drift apart */}
          <thead><tr>{cols.map((c: any) => <th key={c.k} className={c.num ? 'num' : ''}>{c.h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r: any, i: number) => (
              <tr key={i} className={r.id ? 'clickable' : ''} onClick={r.id ? () => nav(`/cases/${r.id}`) : undefined}>
                {cols.map((c: any) => <td key={c.k} className={c.num ? 'num' : ''}>{c.fmt ? c.fmt(r[c.k], r) : (r[c.k] ?? '—')}</td>)}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={cols.length} className="empty" style={{ padding: 22, fontSize: 13 }}>{empty}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="muted" style={{ fontSize: 12.5 }}>
        <b>{TITLE[period]}</b> · {fmtDateTime(d.from)} → {fmtDateTime(d.to)}
      </div>

      <div className="kpi-grid">
        <Kpi label="New Leads" value={k.new_leads} sub="created" />
        <Kpi label="Stage Moves" value={k.stage_moves} sub="progress made" variant="info" />
        <Kpi label="Submitted" value={k.submitted} sub="to bank" />
        <Kpi label="Sanctioned" value={k.sanctioned} sub={inr(k.sanctioned_value)} variant="accent" />
        <Kpi label="Disbursed" value={k.disbursed} sub={inr(k.disbursed_value)} variant="accent" />
        <Kpi label="Cases Closed" value={k.closed} sub="completed" />
      </div>
      <div className="kpi-grid">
        <Kpi label="Active Cases" value={k.active_cases} sub="in pipeline" />
        <Kpi label="Breached SLA" value={k.breached} sub="need attention" variant="warn" />
        <Kpi label="Open Queries" value={k.open_queries} sub="unresolved" variant="warn" />
        <Kpi label="Fees Collected" value={inr(k.fees_received)} sub="all time" variant="accent" />
      </div>

      <Section
        title="Breached SLA" rows={d.breached} empty="Nothing overdue 🎉"
        cols={[
          { k: 'code', h: 'Case' }, { k: 'client_name', h: 'Client' }, { k: 'stage', h: 'Stage' }, 
          { k: 'rm', h: 'RM' },
          { k: 'days', h: 'Days', num: true, fmt: (v: number) => `${v}d` },
          { k: 'light', h: 'Status', fmt: (v: string) => <span className={`light ${v}`}><span className="dot" />{v === 'critical' ? 'Critical' : 'Delayed'}</span> },
        ]}
      />

      <Section
        title="Disbursed" rows={d.disbursed} empty={`No disbursements ${period === 'daily' ? 'today' : 'in this period'}.`}
        cols={[
          { k: 'code', h: 'Case' }, { k: 'client_name', h: 'Client' }, { k: 'bank', h: 'Bank' }, { k: 'rm', h: 'RM' },
          { k: 'amount', h: 'Amount', num: true, fmt: (v: number) => inr(v) },
          { k: 'on', h: 'On', fmt: (v: string) => fmtDate(v) },
        ]}
      />

      <Section
        title="New Leads" rows={d.new_leads} empty={`No new leads ${period === 'daily' ? 'today' : 'in this period'}.`}
        cols={[
          { k: 'code', h: 'Case' }, { k: 'client_name', h: 'Client' }, { k: 'rm', h: 'RM' },
          { k: 'amount', h: 'Amount', num: true, fmt: (v: number) => inr(v) },
          { k: 'created', h: 'Created', fmt: (v: string) => fmtDate(v) },
        ]}
      />

      <Section
        title="Stage Movements" rows={d.moves} empty="No movement in this period."
        cols={[
          { k: 'when', h: 'When', fmt: (v: string) => fmtDateTime(v) },
          { k: 'code', h: 'Case' }, { k: 'client_name', h: 'Client' },
          { k: 'from_stage', h: 'From' }, { k: 'to_stage', h: 'To' }, { k: 'by', h: 'By' },
        ]}
      />
    </div>
  );
}

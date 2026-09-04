import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, inr } from '../api';
import { Dashboard as D } from '../types';
import { Kpi, Bar, Card, Spinner, Light } from '../components';

export default function Dashboard() {
  const [d, setD] = useState<D | null>(null);
  useEffect(() => { api.get<D>('/dashboard').then(setD); }, []);
  if (!d) return <Spinner />;
  const k = d.kpis;
  const maxFunnel = Math.max(...d.funnel.map((f) => f.value), 1);
  const maxRm = Math.max(...d.rm_wise.map((r) => r.count), 1);
  const maxInd = Math.max(...d.industry_wise.map((r) => r.count), 1);
  const maxPipe = Math.max(...d.pipeline_value.map((r) => r.value), 1);

  return (
    <div className="grid" style={{ gap: 20 }}>
      {/* KPI row 1 */}
      <div className="kpi-grid">
        <Kpi label="Total Leads" value={k.total_leads} sub="all-time" />
        <Kpi label="Active Cases" value={k.active_cases} sub="in pipeline" variant="info" />
        <Kpi label="Docs Pending" value={k.documents_pending} sub="awaiting client" variant="warn" />
        <Kpi label="With CA" value={k.cases_with_ca} sub="underwriting" />
        <Kpi label="Submitted" value={k.cases_submitted} sub="at bank" variant="info" />
        <Kpi label="Bank Queries" value={k.bank_query_cases} sub="open" variant="warn" />
      </div>
      {/* KPI row 2 */}
      <div className="kpi-grid">
        <Kpi label="Sanction Pending" value={k.sanction_pending} sub="committee / process" />
        <Kpi label="Doc Pending" value={k.documentation_pending} sub="legal / mortgage" />
        <Kpi label="Disb. Pending" value={k.disbursement_pending} sub="pre-disbursement" />
        <Kpi label="Disbursed (Month)" value={inr(k.disbursed_this_month)} sub={`${k.disbursed_this_month_count} cases`} variant="accent" />
        <Kpi label="Avg TAT" value={`${k.avg_tat_days}d`} sub="lead → disbursed" />
        <Kpi label="Conversion" value={`${k.conversion_pct}%`} sub="disbursed / leads" variant="accent" />
      </div>

      <div className="grid" style={{ gridTemplateColumns: '1.3fr 1fr' }}>
        {/* Funnel */}
        <Card title="Loan Pipeline Funnel" hint={`Total pipeline ${inr(d.total_pipeline_value)}`}>
          <div className="card-pad">
            {d.funnel.map((f) => (
              <div className="funnel-row" key={f.label}>
                <div className="muted" style={{ fontSize: 13 }}>{f.label} <span className="faint">({f.count})</span></div>
                <div className="funnel-bar" style={{ width: `${Math.max((f.value / maxFunnel) * 100, 12)}%` }}>{inr(f.value)}</div>
              </div>
            ))}
          </div>
        </Card>

        {/* Escalations */}
        <Card title="Escalations & Red Cases" hint={`${d.escalations.length} need attention`}>
          <div style={{ maxHeight: 320, overflowY: 'auto' }}>
            {d.escalations.length === 0 && <div className="empty">All clear 🎉</div>}
            {d.escalations.map((e) => (
              <Link to={`/cases/${e.id}`} key={e.id} className="check-item" style={{ padding: '10px 16px', display: 'flex', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>{e.client_name}</div>
                  <div className="faint" style={{ fontSize: 12 }}>{e.stage_name} · {e.days_in_stage}d · {e.owner || 'Unassigned'}</div>
                </div>
                <Light meta={e.light_meta} />
              </Link>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Card title="RM-wise Active Cases">
          <div className="card-pad">
            {d.rm_wise.map((r) => <Bar key={r.label} label={r.label} value={r.count} max={maxRm} />)}
          </div>
        </Card>
        <Card title="Bank-wise Approval %" hint="sanctioned / submitted">
          <div className="card-pad">
            {d.bank_wise.map((b) => <Bar key={b.bank} label={b.bank} value={b.approval_pct} max={100} display={`${b.approval_pct}%`} green />)}
            {d.bank_wise.length === 0 && <div className="empty">No submissions yet</div>}
          </div>
        </Card>
      </div>

      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Card title="Industry Mix">
          <div className="card-pad">
            {d.industry_wise.slice(0, 8).map((r) => <Bar key={r.label} label={r.label} value={r.count} max={maxInd} />)}
          </div>
        </Card>
        <Card title="Loan Amount Pipeline (by RM)">
          <div className="card-pad">
            {d.pipeline_value.map((r) => <Bar key={r.label} label={r.label} value={r.value} max={maxPipe} display={inr(r.value)} green />)}
          </div>
        </Card>
      </div>
    </div>
  );
}

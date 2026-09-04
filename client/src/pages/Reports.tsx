import { useEffect, useState } from 'react';
import { api, inr, downloadCSV } from '../api';
import { Bar, Spinner } from '../components';
import { MisView } from '../Mis';

const REPORTS = [
  { key: 'mis-daily', label: 'Daily MIS' },
  { key: 'mis-weekly', label: 'Weekly MIS' },
  { key: 'mis-monthly', label: 'Monthly MIS' },
  { key: 'revenue', label: 'Revenue & Fees' },
  { key: 'rm-performance', label: 'RM Performance' },
  { key: 'ca-productivity', label: 'CA Productivity' },
  { key: 'bank-performance', label: 'Bank Performance' },
  { key: 'conversion-funnel', label: 'Conversion Funnel' },
  { key: 'tat', label: 'Turnaround (TAT)' },
  { key: 'aging', label: 'Case Aging' },
  { key: 'pending-documents', label: 'Pending Documents' },
];

// columns rendered as ₹ amounts
const MONEY = new Set(['value', 'pipeline_amount', 'fee_amount', 'fee_received', 'outstanding', 'disbursed_amount', 'sanctioned_amount', 'amount_sought']);

const LABEL: Record<string, string> = {
  rm: 'RM', ca: 'CA', bank: 'Bank', cases: 'Cases', disbursed: 'Disbursed', value: 'Value', active: 'Active',
  conversion_pct: 'Conv %', in_underwriting: 'In UW', completed: 'Completed', submitted: 'Submitted',
  sanctioned: 'Sanctioned', approval_pct: 'Approval %', code: 'Case', client_name: 'Client', stage_name: 'Stage',
  days_in_stage: 'Days in Stage', age_days: 'Age', rm_name: 'RM', pending_count: 'Missing #', missing: 'Missing Docs',
  fee_amount: 'Fee Agreed', fee_received: 'Received', outstanding: 'Outstanding', fee_status: 'Status',
  disbursed_amount: 'Disbursed', disbursed_date: 'Disbursed On',
};

// GB-aware size formatter for the storage strip
const human = (n: number) => {
  if (!n) return '0 B';
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`;
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
};

// Tiny storage indicator: documents folder, database size, and free disk space.
function StorageStrip() {
  const [s, setS] = useState<any>(null);
  useEffect(() => { api.get<any>('/storage').then(setS).catch(() => {}); }, []);
  if (!s) return null;
  const usedPct = s.disk && s.disk.total ? Math.round(((s.disk.total - s.disk.free) / s.disk.total) * 100) : null;
  const barColor = usedPct == null ? 'var(--brand)' : usedPct >= 90 ? 'var(--l-red)' : usedPct >= 80 ? 'var(--l-orange)' : 'var(--l-green)';
  return (
    <div className="card card-pad" style={{ marginBottom: 14, display: 'flex', alignItems: 'center', gap: 22, flexWrap: 'wrap', fontSize: 13 }}>
      <div style={{ fontWeight: 600 }}>🗄 Storage</div>
      <div><span className="muted">Documents</span> &nbsp;<b>{s.uploads.files}</b> files · <b>{human(s.uploads.bytes)}</b></div>
      <div><span className="muted">Database</span> &nbsp;<b>{human(s.database.bytes)}</b></div>
      {s.disk && (
        <div style={{ flex: 1, minWidth: 210 }}>
          <div className="flex-between" style={{ fontSize: 12 }}>
            <span className="muted">Disk</span>
            <span><b>{human(s.disk.free)}</b> free of {human(s.disk.total)}{usedPct != null ? ` · ${usedPct}% used` : ''}</span>
          </div>
          <div className="bar-track" style={{ height: 6, marginTop: 4 }}>
            <div className="bar-fill" style={{ width: `${usedPct ?? 0}%`, background: barColor }} />
          </div>
        </div>
      )}
    </div>
  );
}

export default function Reports() {
  const [active, setActive] = useState('mis-daily');
  const [data, setData] = useState<any[] | null>(null);
  const isMis = active.startsWith('mis-');

  useEffect(() => {
    if (isMis) return;              // MIS fetches its own richer payload
    setData(null);
    api.get<any[]>(`/reports/${active}`).then(setData);
  }, [active]);

  const exportCsv = () => {
    if (!data?.length) return;
    const stamp = new Date().toISOString().slice(0, 10);
    downloadCSV(data, `finaxis-${active}-${stamp}.csv`);
  };

  return (
    <div>
      <StorageStrip />
      <div className="flex-between" style={{ marginBottom: 4 }}>
        <div className="tabs" style={{ marginBottom: 0, border: 'none' }}>
          {REPORTS.map((r) => (
            <div key={r.key} className={`tab ${active === r.key ? 'active' : ''}`} onClick={() => setActive(r.key)}>{r.label}</div>
          ))}
        </div>
        {/* MIS has a CSV button per section, so no global export there */}
        {!isMis && <button className="btn btn-sm" onClick={exportCsv} disabled={!data?.length} title="Download this report as CSV">⬇ Export CSV</button>}
      </div>
      <div style={{ borderBottom: '1px solid var(--border)', marginBottom: 18 }} />
      {isMis ? <MisView period={active.slice(4)} /> : !data ? <Spinner /> : <Report type={active} data={data} />}
    </div>
  );
}

function RevenueSummary({ data }: { data: any[] }) {
  const billed = data.reduce((a, r) => a + (r.fee_amount || 0), 0);
  const received = data.reduce((a, r) => a + (r.fee_received || 0), 0);
  const outstanding = data.reduce((a, r) => a + (r.outstanding || 0), 0);
  const pct = billed ? Math.round((received / billed) * 100) : 0;
  return (
    <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(4,1fr)', marginBottom: 16 }}>
      <div className="kpi"><div className="label">Fees Agreed</div><div className="value mono">{inr(billed)}</div><div className="sub">{data.length} cases</div></div>
      <div className="kpi accent"><div className="label">Received</div><div className="value mono">{inr(received)}</div><div className="sub">{pct}% collected</div></div>
      <div className="kpi warn"><div className="label">Outstanding</div><div className="value mono">{inr(outstanding)}</div><div className="sub">still to collect</div></div>
      <div className="kpi info"><div className="label">Cases with a fee set</div><div className="value">{data.filter((r) => r.fee_amount > 0).length}</div><div className="sub">of {data.length}</div></div>
    </div>
  );
}

function Report({ type, data }: { type: string; data: any[] }) {
  if (data.length === 0) return <div className="empty">No data.</div>;

  if (type === 'conversion-funnel') {
    const max = data[0].count || 1;
    return (
      <div className="card card-pad">
        {data.map((d, i) => {
          const prev = i > 0 ? data[i - 1].count : d.count;
          const drop = prev ? Math.round((1 - d.count / prev) * 100) : 0;
          return (
            <div className="funnel-row" key={d.stage}>
              <div className="muted">{d.stage}</div>
              <div className="flex gap8">
                <div className="funnel-bar" style={{ width: `${Math.max((d.count / max) * 100, 8)}%` }}>{d.count}</div>
                {i > 0 && drop > 0 && <span className="faint" style={{ fontSize: 12 }}>−{drop}%</span>}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  if (type === 'tat') {
    const max = Math.max(...data.map((d) => d.avg_days), 1);
    return <div className="card card-pad">{data.map((d) => <Bar key={d.phase} label={d.phase} value={d.avg_days} max={max} display={`${d.avg_days}d`} />)}</div>;
  }

  const cols = Object.keys(data[0]).filter((c) => c !== 'light');
  // Decide numeric-ness ONCE per column (from the first row) so the header and every
  // cell in that column always agree — deciding per-cell let them drift apart.
  const isNum = (c: string) => typeof data[0][c] === 'number';
  return (
    <>
      {type === 'revenue' && <RevenueSummary data={data} />}
      <div className="card table-wrap">
        <table className="data">
          <thead><tr>{cols.map((c) => <th key={c} className={isNum(c) ? 'num' : ''}>{LABEL[c] || c}</th>)}</tr></thead>
          <tbody>
            {data.map((row, i) => (
              <tr key={i}>
                {cols.map((c) => (
                  <td key={c} className={isNum(c) ? 'num' : ''} style={{ maxWidth: c === 'missing' ? 380 : undefined }}>
                    {MONEY.has(c) ? inr(row[c])
                      : c.includes('pct') ? `${row[c]}%`
                      : String(row[c] ?? '—')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

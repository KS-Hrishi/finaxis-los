import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, fmtDate } from '../api';
import { QueryRow } from '../types';
import { Spinner } from '../components';

export default function Queries() {
  const [rows, setRows] = useState<QueryRow[] | null>(null);
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const nav = useNavigate();

  const load = () => {
    const p = new URLSearchParams();
    if (status) p.set('status', status);
    if (type) p.set('type', type);
    api.get<QueryRow[]>(`/queries?${p}`).then(setRows);
  };
  useEffect(load, [status, type]);
  if (!rows) return <Spinner />;

  const resolve = async (id: number) => { await api.patch(`/queries/${id}`, { status: 'resolved', resolution_notes: 'Resolved' }); load(); };
  const openCount = rows.filter((r) => r.status !== 'resolved').length;
  const overdueCount = rows.filter((r) => r.overdue).length;

  return (
    <div>
      <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(4,1fr)', marginBottom: 18 }}>
        <div className="kpi"><div className="label">Open Queries</div><div className="value">{openCount}</div></div>
        <div className="kpi warn"><div className="label">Overdue</div><div className="value">{overdueCount}</div></div>
        <div className="kpi info"><div className="label">Bank Queries</div><div className="value">{rows.filter((r) => r.type === 'Bank' && r.status !== 'resolved').length}</div></div>
        <div className="kpi"><div className="label">Client Queries</div><div className="value">{rows.filter((r) => r.type === 'Client' && r.status !== 'resolved').length}</div></div>
      </div>

      <div className="filters">
        <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option></select>
        <select value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option><option>Bank</option><option>Client</option><option>Internal</option></select>
      </div>

      <div className="card table-wrap">
        <table className="data">
          <thead><tr><th>Code</th><th>Case</th><th>Client</th><th>Type</th><th>Category</th><th>Description</th><th>Owner</th><th className="num">Pending</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {rows.map((q) => (
              <tr key={q.id}>
                <td className="mono">{q.code}</td>
                <td className="code-link clickable" onClick={() => nav(`/cases/${q.case_id}`)}>{q.case_code}</td>
                <td>{q.client_name}</td>
                <td><span className="pill">{q.type}</span></td>
                <td className="faint">{q.category}</td>
                <td style={{ maxWidth: 300 }}>{q.description}</td>
                <td className="nowrap">{q.responsible_name || '—'}</td>
                <td className="num" style={{ color: q.overdue ? 'var(--l-red)' : undefined, fontWeight: q.overdue ? 700 : undefined }}>{q.pending_days}d</td>
                <td><span className={`doc-status ${q.status === 'resolved' ? 'verified' : q.overdue ? 'pending' : 'received'}`}>{q.status}</span></td>
                <td className="right">{q.status !== 'resolved' && <button className="btn btn-sm" onClick={() => resolve(q.id)}>Resolve</button>}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={10} className="empty">No queries.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

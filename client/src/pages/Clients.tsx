import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { api, inr } from '../api';
import { Client } from '../types';
import { Light, Pill, Spinner, Card } from '../components';
import { useAuth } from '../auth';
import { useToast } from '../Toast';
import { EditClientModal } from '../EditModals';
import { PromoterEditor } from '../Promoters';

export default function Clients() {
  const { id } = useParams();
  if (id) return <ClientDetail id={Number(id)} />;
  return <ClientList />;
}

function ClientList() {
  const [rows, setRows] = useState<Client[] | null>(null);
  const [q, setQ] = useState('');
  const nav = useNavigate();
  const { perms } = useAuth();
  const { success, error, confirm } = useToast();
  const load = () => api.get<Client[]>('/clients').then(setRows);
  useEffect(() => { load(); }, []);
  const remove = async (e: React.MouseEvent, c: Client) => {
    e.stopPropagation();
    const ok = await confirm({
      title: 'Delete this client?',
      message: `Permanently delete "${c.name}" and its ${c.case_count} case(s), including all documents and history.\n\nThis cannot be undone.`,
      confirmLabel: 'Delete permanently', danger: true,
    });
    if (!ok) return;
    try { await api.del(`/clients/${c.id}`); load(); success(`${c.name} deleted`); }
    catch (err: any) { error(err.message || 'Delete failed'); }
  };
  if (!rows) return <Spinner />;
  const filtered = rows.filter((r) => r.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <div className="filters"><input className="search" placeholder="Search clients…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="card table-wrap">
        <table className="data">
          <thead><tr><th>Client</th><th>Constitution</th><th>Industry</th><th className="num">Turnover</th><th className="num">CIBIL</th><th>GST</th><th className="num">Cases</th><th className="num">Pipeline</th><th></th></tr></thead>
          <tbody>
            {filtered.map((c) => (
              <tr key={c.id} className="clickable" onClick={() => nav(`/clients/${c.id}`)}>
                <td style={{ fontWeight: 600 }}>{c.name}</td>
                <td><Pill kind="" value={c.constitution} /></td>
                <td>{c.industry}</td>
                <td className="num">{inr(c.turnover)}</td>
                <td className="num">{c.promoter_cibil}</td>
                <td>{c.gst_status}</td>
                <td className="num">{c.case_count}</td>
                <td className="num">{inr(c.pipeline_amount)}</td>
                <td className="right">{perms.deleteAny && <button className="icon-btn" title="Delete client" onClick={(e) => remove(e, c)}>🗑</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ClientDetail({ id }: { id: number }) {
  const [c, setC] = useState<any>(null);
  const [editing, setEditing] = useState(false);
  const load = () => api.get<any>(`/clients/${id}`).then(setC);
  useEffect(() => { load(); }, [id]);
  if (!c) return <Spinner />;
  const Info = ({ k, v }: any) => <div className="info-item"><div className="k">{k}</div><div className="v">{v ?? '—'}</div></div>;
  return (
    <div>
      {editing && <EditClientModal client={c} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load(); }} />}
      <Link to="/clients" className="muted" style={{ fontSize: 13 }}>← All clients</Link>
      <div className="flex-between" style={{ marginBottom: 18 }}>
        <div>
          <h1 style={{ fontSize: 22, margin: '10px 0 4px' }}>{c.name}</h1>
          <div className="muted">{c.constitution} · {c.industry} · {c.vintage_years} yrs vintage</div>
        </div>
        <button className="btn btn-sm" onClick={() => setEditing(true)}>✏️ Edit Client</button>
      </div>
      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <Card title="Financials"><div className="card-pad info-grid">
          <Info k="Turnover" v={inr(c.turnover)} /><Info k="EBITDA" v={`${inr(c.ebitda)} (${c.ebitda_margin}%)`} /><Info k="Net Worth" v={inr(c.net_worth)} />
          <Info k="Current Ratio" v={c.current_ratio} /><Info k="TOL/TNW" v={c.tol_tnw} /><Info k="DSCR" v={c.dscr} />
          <Info k="WC Gap" v={inr(c.wc_gap)} /><Info k="MPBF" v={inr(c.mpbf)} /><Info k="Drawing Power" v={inr(c.drawing_power)} />
        </div></Card>
        <Card title="Banking & Compliance"><div className="card-pad info-grid">
          <Info k="GST" v={c.gst_status} /><Info k="ITR" v={c.itr_status} /><Info k="Rating" v={c.credit_rating} />
          <Info k="Comm. CIBIL" v={c.commercial_cibil} /><Info k="Promoter CIBIL" v={c.promoter_cibil} /><Info k="Current Banker" v={c.current_banker} />
          <Info k="Existing CC/OD" v={inr(c.existing_cc_od)} /><Info k="Exposure" v={inr(c.existing_exposure)} /><Info k="Security" v={c.security_available} />
        </div></Card>
      </div>
      <div className="card mt16">
        <div className="card-head"><h3>Promoters</h3></div>
        <div className="card-pad">
          <PromoterEditor clientId={c.id} promoters={c.promoters || []} canEdit reload={load} />
        </div>
      </div>

      <div className="card mt16">
        <div className="card-head"><h3>Loan Cases</h3></div>
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Case</th><th>Stage</th><th>Status</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {c.cases.map((cs: any) => (
              <tr key={cs.id} className="clickable" onClick={() => location.assign(`/cases/${cs.id}`)}>
                <td className="code-link">{cs.code}</td><td>{cs.stage_name}</td><td><Light meta={cs.light_meta} /></td><td className="num">{inr(cs.amount_sought)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </div>
    </div>
  );
}

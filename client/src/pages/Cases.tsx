import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, inr } from '../api';
import { CaseRow, Connector, User } from '../types';
import { Light, Pill, Spinner } from '../components';
import { useStore } from '../store';
import { useAuth } from '../auth';
import { useToast } from '../Toast';

export default function Cases() {
  const [rows, setRows] = useState<CaseRow[] | null>(null);
  const [q, setQ] = useState('');
  const [light, setLight] = useState('');
  const [rm, setRm] = useState('');
  const [urgency, setUrgency] = useState('');
  const [active, setActive] = useState(true);
  const [showNew, setShowNew] = useState(false);
  const nav = useNavigate();
  const { users } = useStore();
  const { perms } = useAuth();
  const { success, error, confirm } = useToast();
  const rmNames = [...new Set(users.filter((u) => (u.roles || []).includes('RM')).map((u) => u.name))];

  const load = () => {
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (light) p.set('light', light);
    if (rm) p.set('rm', rm);
    if (urgency) p.set('urgency', urgency);
    if (active) p.set('active', 'true');
    api.get<CaseRow[]>(`/cases?${p.toString()}`).then(setRows);
  };
  useEffect(load, [q, light, rm, urgency, active]);

  const remove = async (e: React.MouseEvent, c: CaseRow) => {
    e.stopPropagation();
    const ok = await confirm({
      title: 'Delete this case?',
      message: `Permanently delete ${c.code} (${c.client_name}) and all its documents, queries and history.\n\nThis cannot be undone.`,
      confirmLabel: 'Delete permanently', danger: true,
    });
    if (!ok) return;
    try { await api.del(`/cases/${c.id}`); load(); success(`${c.code} deleted`); } 
    catch (err: any) { error(err.message || 'Delete failed'); }
  };

  const lights = [
    ['', 'All statuses'], ['critical', '🔴 Critical'], ['delayed', '🟠 Delayed'], ['due_today', '🟡 Due Today'],
    ['on_time', '🟢 On Time'], ['approval', '🟣 Approval'], ['bank', '🔵 With Bank'], ['client', '⚫ With Client'],
  ];

  return (
    <div>
      <div className="filters">
        <input className="search" placeholder="Search client or case code…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={light} onChange={(e) => setLight(e.target.value)}>{lights.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select value={rm} onChange={(e) => setRm(e.target.value)}><option value="">All RMs</option>{rmNames.map((n) => <option key={n} value={n}>{n}</option>)}</select>
        <select value={urgency} onChange={(e) => setUrgency(e.target.value)}><option value="">All urgency</option><option>Standard</option><option>Priority</option><option>Critical</option></select>
        <label className="flex gap6" style={{ fontSize: 13 }}><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active only</label>
        <div style={{ flex: 1 }} />
        {perms.createCase && <button className="btn btn-primary" onClick={() => setShowNew(true)}>+ New Case</button>}
      </div>

      {!rows ? <Spinner /> : (
        <div className="card table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Case</th><th>Client</th><th>Stage</th><th>Status</th><th className="num">Amount</th>
                <th>Urgency</th><th>RM</th><th>Bank</th><th className="num">Age</th><th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="clickable" onClick={() => nav(`/cases/${c.id}`)}>
                  <td><span className="code-link">{c.code}</span></td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{c.client_name}</div>
                    <div className="faint" style={{ fontSize: 11.5 }}>{c.constitution} · {c.industry}</div>
                  </td>
                  <td>
                    <div style={{ fontSize: 12.5 }}>{c.stage_name}</div>
                    <div className="faint" style={{ fontSize: 11 }}>{c.phase} · seq {c.current_stage_seq}/39</div>
                  </td>
                  <td><Light meta={c.light_meta} /></td>
                  <td className="num nowrap">{inr(c.amount_sought)}</td> 
                  <td><Pill kind="urg" value={c.urgency} /></td>
                  <td className="nowrap">{c.rm_name || '—'}</td>
                  <td>{c.bank || <span className="faint">—</span>}</td>
                  <td className="num">{c.age_days}d</td>
                  <td className="right">{perms.deleteAny && <button className="icon-btn" title="Delete case" onClick={(e) => remove(e, c)}>🗑</button>}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={10} className="empty">No cases match the filters.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {showNew && <NewCaseModal users={users} onClose={() => setShowNew(false)} onCreated={(id) => { setShowNew(false); nav(`/cases/${id}`); }} />}
    </div>
  );
}

function NewCaseModal({ users, onClose, onCreated }: { users: User[]; onClose: () => void; onCreated: (id: number) => void }) {
  const [form, setForm] = useState<any>({ client_name: '', constitution: 'Pvt Ltd', industry: '', amount_sought: '', product: 'CC', urgency: 'Standard', source: 'Referral', purpose: 'Working capital gap funding', promoter_cibil: '', turnover: '' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));
  // multi-role aware: a user holds RM/CA in their full roles set, not just the primary role
  const rms = users.filter((u) => (u.roles || []).includes('RM'));
  const cas = users.filter((u) => (u.roles || []).includes('CA'));

  // Code and name are two views of ONE connector, so either dropdown sets the same id.
  // Staff who know the code pick the code; everyone else picks the name.
  const [connectors, setConnectors] = useState<Connector[]>([]);
  useEffect(() => { api.get<Connector[]>('/connectors').then(setConnectors).catch(() => setConnectors([])); }, []);
  const byName = [...connectors].sort((a, b) => a.name.localeCompare(b.name));

  const submit = async () => {
    if (!form.client_name || !form.amount_sought) { setErr('Client name and loan amount are required'); return; }
    setSaving(true);
    try {
      const c = await api.post<any>('/cases', { ...form, amount_sought: Number(form.amount_sought), turnover: form.turnover ? Number(form.turnover) : null, promoter_cibil: form.promoter_cibil ? Number(form.promoter_cibil) : null, rm_id: form.rm_id ? Number(form.rm_id) : null, ca_id: form.ca_id ? Number(form.ca_id) : null, connector_id: form.connector_id ? Number(form.connector_id) : null });
      onCreated(c.id);
    } catch (e: any) { setErr(e.message); setSaving(false); } 
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h3>New Loan Case</h3><button className="btn btn-sm" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          {err && <div style={{ color: 'var(--l-red)', marginBottom: 12, fontSize: 13 }}>{err}</div>}
          <div className="form-row"><label>Client / Entity Name *</label><input value={form.client_name} onChange={(e) => set('client_name', e.target.value)} placeholder="e.g. Shivam Textiles Pvt Ltd" /></div>
          <div className="form-grid">
            <div className="form-row"><label>Constitution</label><select value={form.constitution} onChange={(e) => set('constitution', e.target.value)}><option>Proprietorship</option><option>Partnership</option><option>LLP</option><option>Pvt Ltd</option><option>Ltd</option></select></div>
            <div className="form-row"><label>Industry</label><input value={form.industry} onChange={(e) => set('industry', e.target.value)} placeholder="e.g. Textiles" /></div>
          </div>
          <div className="form-grid">
            <div className="form-row"><label>Loan Amount (₹) *</label><input type="number" value={form.amount_sought} onChange={(e) => set('amount_sought', e.target.value)} placeholder="e.g. 25000000" /></div>
            <div className="form-row"><label>Product</label><select value={form.product} onChange={(e) => set('product', e.target.value)}><option>CC</option><option>OD</option><option>WCDL</option><option>LC</option><option>BG</option></select></div>
          </div>
          <div className="form-grid">
            <div className="form-row"><label>Urgency</label><select value={form.urgency} onChange={(e) => set('urgency', e.target.value)}><option>Standard</option><option>Priority</option><option>Critical</option></select></div>
            <div className="form-row"><label>Lead Source</label><select value={form.source} onChange={(e) => set('source', e.target.value)}><option>Referral</option><option>Digital</option><option>DSA</option><option>Walk-in</option></select></div>
          </div>
          <div className="form-grid">
            <div className="form-row">
              <label>Connector Code</label>
              <select value={form.connector_id || ''} onChange={(e) => set('connector_id', e.target.value)}>
                <option value="">—</option>
                {connectors.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
              </select>
            </div>
            <div className="form-row">
              <label>Connector Name</label>
              <select value={form.connector_id || ''} onChange={(e) => set('connector_id', e.target.value)}>
                <option value="">—</option>
                {byName.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </div>
          <div className="form-grid">
            <div className="form-row"><label>Assign RM</label><select value={form.rm_id || ''} onChange={(e) => set('rm_id', e.target.value)}><option value="">—</option>{rms.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
            <div className="form-row"><label>Assign CA</label><select value={form.ca_id || ''} onChange={(e) => set('ca_id', e.target.value)}><option value="">—</option>{cas.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
          </div>
          <div className="form-grid">
            <div className="form-row"><label>Annual Turnover (₹)</label><input type="number" value={form.turnover} onChange={(e) => set('turnover', e.target.value)} /></div>
            <div className="form-row"><label>Promoter CIBIL</label><input type="number" value={form.promoter_cibil} onChange={(e) => set('promoter_cibil', e.target.value)} placeholder="300–900" /></div>
          </div>
          <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={saving} onClick={submit}>{saving ? 'Creating…' : 'Create Case'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDateTime } from '../api';
import { Spinner, SlaLight } from '../components';
import { useAuth } from '../auth';
import { useToast } from '../Toast';
import { InboxPendency } from '../types';

const STATUS: Record<string, { label: string; cls: string }> = {
  open: { label: 'Awaiting docs', cls: 'p-open' },
  submitted: { label: 'Submitted', cls: 'p-submitted' },
  accepted: { label: 'Accepted', cls: 'p-accepted' },
  rejected: { label: 'Rejected', cls: 'p-rejected' },
};

const FILTERS: [string, string, (p: InboxPendency) => boolean][] = [
  ['action', 'Needs action', (p) => p.status === 'open' || p.status === 'rejected'],
  ['partner', 'With partner', (p) => p.status === 'submitted'],
  ['accepted', 'Accepted', (p) => p.status === 'accepted'],
  ['all', 'All', () => true],
];

// Shared, firm-wide queue of partner pendencies. Any employee can watch it and
// pick up the ones that need documents uploaded.
export default function PartnerInbox() {
  const [items, setItems] = useState<InboxPendency[] | null>(null);
  const [filter, setFilter] = useState('action');
  const { perms } = useAuth();

  useEffect(() => { api.get<any>('/pendencies/inbox').then((r) => setItems(r.pendencies)).catch(() => setItems([])); }, []);
  if (!items) return <Spinner />;

  const count = (fn: (p: InboxPendency) => boolean) => items.filter(fn).length;
  const active = FILTERS.find((f) => f[0] === filter)!;
  const shown = items.filter(active[2]);

  return (
    <div>
      <div style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>Partner Inbox</h2>
        <div className="muted" style={{ fontSize: 13 }}>Document pendencies raised by connector partners — shared across the whole team. Any employee can pick one up.</div>
      </div>

      {perms.manageUsers && <PartnersAdmin />}

      <div className="tabs" style={{ marginBottom: 14 }}>
        {FILTERS.map(([k, l, fn]) => (
          <div key={k} className={`tab ${filter === k ? 'active' : ''}`} onClick={() => setFilter(k)}>{l} ({count(fn)})</div>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="empty" style={{ padding: 40 }}>{filter === 'action' ? '🎉 Nothing needs action — the partner queue is clear.' : 'Nothing here.'}</div>
      ) : (
        <div className="card table-wrap">
          <table className="data">
            <thead>
              <tr><th>Case</th><th>Client</th><th>Partner</th><th>Pendency</th><th>Status</th><th>SLA</th><th className="num">Files</th><th>Updated</th><th></th></tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const st = STATUS[p.status] || { label: p.status, cls: '' };
                return (
                  <tr key={p.id}>
                    <td><span className="code-link">{p.case_code}</span></td>
                    <td>{p.client_name}</td>
                    <td>{p.partner_name}</td>
                    <td>
                      <div style={{ fontWeight: 550 }}>{p.title}</div>
                      {p.status === 'rejected' && p.reject_reason && <div style={{ fontSize: 11, color: 'var(--l-red)' }}>↩️ {p.reject_reason}</div>}
                    </td>
                    <td><span className={`pend-status ${st.cls}`}>{st.label}</span></td>
                    <td><SlaLight light={p.sla_light} meta={p.sla_meta} dueDate={p.due_date} /></td>
                    <td className="num">{p.file_count}</td>
                    <td className="faint nowrap" style={{ fontSize: 12 }}>{fmtDateTime(p.updated_at)}</td>
                    <td className="right"><Link className="btn btn-sm" to={`/cases/${p.case_id}?tab=pendencies`}>Open →</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Admin-only: manage connector partners — off-board (disable logins + revoke shares,
// keep records) or reactivate. Only shown to users with manageUsers.
function PartnersAdmin() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState<any | null>(null);
  const { success, error, confirm } = useToast();
  const load = () => api.get<any[]>('/partners/manage').then(setRows).catch(() => setRows([]));
  useEffect(() => { load(); }, []);

  const offboard = async (p: any) => {
    const ok = await confirm({
      message: `Off-board ${p.name}?\n\nAll their logins are disabled and case shares revoked immediately. Their pendencies and documents are kept for your records. This is reversible.`,
      confirmLabel: 'Off-board', danger: true,
    });
    if (!ok) return;
    try { await api.post(`/partners/${p.id}/offboard`, {}); await load(); success(`${p.name} off-boarded`); }
    catch (e: any) { error(e.message); }
  };
  const reactivate = async (p: any) => {
    try { await api.post(`/partners/${p.id}/reactivate`, {}); await load(); success(`${p.name} reactivated`); }
    catch (e: any) { error(e.message); }
  };
  const del = async (p: any) => {
    const ok = await confirm({
      message: `Permanently delete ${p.name}?\n\nThis erases the firm, its ${p.users} login(s), all case shares, and every pendency, document and timeline entry (${p.pendencies} pendenc${p.pendencies === 1 ? 'y' : 'ies'}) — including files on disk. This CANNOT be undone. To keep records for audit, use Off-board instead.`,
      confirmLabel: 'Delete permanently', danger: true,
    });
    if (!ok) return;
    try { await api.del(`/partners/${p.id}`); await load(); success(`${p.name} deleted`); }
    catch (e: any) { error(e.message); }
  };

  if (!rows) return null;
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-head">
        <h3>Connector Partners</h3>
        <button className="btn btn-sm btn-primary" onClick={() => setAdding(true)}>+ Add partner</button>
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Partner</th><th>Status</th><th>Agreement</th><th className="num">Logins</th><th className="num">Cases</th><th className="num">Pendencies</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={7} className="empty">No connector partners yet — add a firm to get started.</td></tr>}
            {rows.map((p) => (
              <tr key={p.id}>
                <td style={{ fontWeight: 550 }}>{p.name}</td>
                <td>{p.active ? <span className="pend-status p-accepted">Active</span> : <span className="pend-status p-rejected">Off-boarded</span>}</td>
                <td>
                  {p.dsa_accepted
                    ? <span className="pend-status p-accepted" title={`DSA v${p.dsa_accepted_version} accepted${p.dsa_accepted_at ? ' ' + fmtDateTime(p.dsa_accepted_at) : ''}${p.dsa_accepted_by_name ? ' by ' + p.dsa_accepted_by_name : ''}`}>DSA v{p.dsa_accepted_version}</span>
                    : <span className="pend-status p-open" title="The firm has not yet accepted the current Data Sharing Agreement">Not accepted</span>}
                </td>
                <td className="num">{p.active_users}/{p.users}</td>
                <td className="num">{p.shared_cases}</td>
                <td className="num">{p.pendencies}</td>
                <td className="right nowrap">
                  <button className="btn btn-sm" onClick={() => setManaging(p)}>Users</button>{' '}
                  {p.active
                    ? <button className="btn btn-sm btn-danger" onClick={() => offboard(p)}>Off-board</button>
                    : <button className="btn btn-sm" onClick={() => reactivate(p)}>Reactivate</button>}{' '}
                  <button className="btn btn-sm btn-danger" onClick={() => del(p)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {adding && <AddPartnerModal onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
      {managing && <ManagePartnerModal partner={managing} onClose={() => { setManaging(null); load(); }} />}
    </div>
  );
}

const genPw = () => Math.random().toString(36).slice(2, 6) + Math.random().toString(36).slice(2, 6);

function AddPartnerModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const { success, error } = useToast();
  const submit = async () => {
    if (!name.trim()) { error('Enter a firm name'); return; }
    setSaving(true);
    try { await api.post('/partners', { name: name.trim() }); success('Partner firm added'); onDone(); }
    catch (e: any) { error(e.message); setSaving(false); }
  };
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
        <div className="modal-head"><h3>Add connector partner</h3><button className="btn btn-sm" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          <div className="form-row"><label>Firm name *</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Growth Financial Services" autoFocus /></div>
          <div className="muted" style={{ fontSize: 12.5 }}>Next: open <b>Users</b> to create their logins, then share cases with them from a case's Pendencies tab.</div>
          <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={saving} onClick={submit}>{saving ? 'Adding…' : 'Add partner'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ManagePartnerModal({ partner, onClose }: { partner: any; onClose: () => void }) {
  const [users, setUsers] = useState<any[] | null>(null);
  const [form, setForm] = useState({ name: '', email: '', password: genPw() });
  const [saving, setSaving] = useState(false);
  const [tempPw, setTempPw] = useState<{ who: string; pw: string } | null>(null);
  const { success, error } = useToast();
  const load = () => api.get<any[]>(`/partners/${partner.id}/users`).then(setUsers).catch(() => setUsers([]));
  useEffect(() => { load(); }, []);

  const addUser = async () => {
    if (!form.name.trim() || !form.email.trim() || !form.password) { error('Name, email and a temporary password are required'); return; }
    setSaving(true);
    try {
      await api.post(`/partners/${partner.id}/users`, { name: form.name.trim(), email: form.email.trim(), password: form.password });
      setTempPw({ who: `${form.name.trim()} · ${form.email.trim()}`, pw: form.password });
      success('Login created — share the temporary password');
      setForm({ name: '', email: '', password: genPw() });
      await load();
    } catch (e: any) { error(e.message); } finally { setSaving(false); } 
  };
  const resetPw = async (u: any) => {
    const pw = genPw();
    try { await api.post(`/partner-users/${u.id}/reset`, { password: pw }); setTempPw({ who: `${u.name} · ${u.email}`, pw }); success('Password reset'); }
    catch (e: any) { error(e.message); }
  };
  const toggle = async (u: any) => {
    try { await api.post(`/partner-users/${u.id}/active`, { active: u.active ? 0 : 1 }); await load(); }
    catch (e: any) { error(e.message); }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
        <div className="modal-head"><h3>{partner.name} — logins</h3><button className="btn btn-sm" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          {tempPw && (
            <div style={{ background: 'var(--l-yellow-bg)', color: 'var(--l-yellow)', padding: '8px 12px', borderRadius: 8, fontSize: 13, marginBottom: 12 }}>
              🔑 Temporary password for <b>{tempPw.who}</b>: <code style={{ fontWeight: 700 }}>{tempPw.pw}</code> — share it securely. They'll set their own on first login.
            </div>
          )}

          <div className="card card-pad" style={{ background: 'var(--surface-2)', marginBottom: 14 }}>
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>Add a login</div>
            <div className="form-grid">
              <div className="form-row"><label>Full name *</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Ravi Kumar" /></div>
              <div className="form-row"><label>Email *</label><input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="ravi@growth.co.in" /></div>
            </div>
            <div className="form-row"><label>Temporary password *</label>
              <div className="flex gap8">
                <input value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} style={{ flex: 1 }} />
                <button className="btn btn-sm" type="button" onClick={() => setForm({ ...form, password: genPw() })}>↻</button>
              </div>
            </div>
            <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
              <button className="btn btn-sm btn-primary" disabled={saving} onClick={addUser}>{saving ? 'Creating…' : 'Create login'}</button>
            </div>
          </div>

          {!users ? <Spinner /> : users.length === 0 ? (
            <div className="muted" style={{ fontSize: 13 }}>No logins yet. Create one above.</div>
          ) : (
            <table className="data">
              <thead><tr><th>Name</th><th>Email</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td style={{ fontWeight: 550 }}>{u.name}</td>
                    <td className="faint" style={{ fontSize: 12.5 }}>{u.email}</td>
                    <td>{u.active ? <span className="pend-status p-accepted">Active</span> : <span className="pend-status p-open">Disabled</span>}</td>
                    <td className="right nowrap">
                      <button className="btn btn-sm" onClick={() => resetPw(u)}>Reset PW</button>{' '}
                      <button className="btn btn-sm" onClick={() => toggle(u)}>{u.active ? 'Disable' : 'Enable'}</button>
                    </td>
                  </tr>
                ))} 
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

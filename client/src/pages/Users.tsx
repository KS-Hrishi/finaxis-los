import { useEffect, useState } from 'react';
import { api } from '../api';
import { User } from '../types';
import { Spinner } from '../components';
import { useAuth } from '../auth';
import { useToast } from '../Toast';

export default function Users() {
  const { user: me } = useAuth();
  const { success, error } = useToast();
  const [rows, setRows] = useState<User[] | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  const [err, setErr] = useState('');

  const load = () => api.get<User[]>('/users?all=1').then(setRows);
  useEffect(() => { load(); api.get<string[]>('/roles').then(setRoles); }, []);
  if (!rows) return <Spinner />;

  const toggleActive = async (u: User) => {
    setErr('');
    try {
      await api.patch(`/users/${u.id}`, { active: u.active ? 0 : 1 });
      load();
      success(`${u.name} ${u.active ? 'deactivated' : 'reactivated'}`);
    } catch (e: any) { setErr(e.message); error(e.message); }
  };
  const resetPw = async (u: User) => {
    const pw = window.prompt(`Set a new password for ${u.name} (min 6 chars).\nThey'll be required to change it on next sign-in.`);
    if (!pw) return;
    try { await api.post(`/users/${u.id}/password`, { password: pw }); success(`Password reset for ${u.name} — they must change it at next sign-in`); }
    catch (e: any) { error(e.message); }
  };

  return (
    <div>
      <div className="flex-between" style={{ marginBottom: 16 }}>
        <div className="muted" style={{ fontSize: 13 }}>{rows.filter((u) => u.active).length} active · {rows.length} total users</div>
        <button className="btn btn-primary" onClick={() => { setErr(''); setEditing('new'); }}>+ Add User</button>
      </div>
      {err && <div className="login-error" style={{ marginBottom: 14 }}>{err}</div>}

      <div className="card table-wrap">
        <table className="data">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Department</th><th>Status</th><th className="right">Actions</th></tr></thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id}>
                <td style={{ fontWeight: 600 }}>{u.name}{me?.id === u.id && <span className="pill brand" style={{ marginLeft: 8 }}>you</span>}</td>
                <td className="mono" style={{ fontSize: 12.5 }}>{u.email}</td>
                <td>
                  <div className="flex wrap gap6">
                    {(u.roles?.length ? u.roles : [u.role]).map((r) => <span key={r} className="pill">{r}</span>)}
                  </div>
                </td>
                <td className="faint">{u.department}</td>
                <td>{u.active ? <span className="doc-status verified">active</span> : <span className="doc-status pending">inactive</span>}</td>
                <td className="right nowrap">
                  <button className="btn btn-sm" onClick={() => { setErr(''); setEditing(u); }}>Edit</button>{' '}
                  <button className="btn btn-sm" onClick={() => resetPw(u)}>Reset PW</button>{' '}
                  <button className="btn btn-sm" disabled={me?.id === u.id} onClick={() => toggleActive(u)}>{u.active ? 'Deactivate' : 'Activate'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && <UserModal user={editing === 'new' ? null : editing} roles={roles} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}

function UserModal({ user, roles, onClose, onSaved }: { user: User | null; roles: string[]; onClose: () => void; onSaved: () => void }) {
  const isNew = !user;
  const [form, setForm] = useState<any>({
    name: user?.name || '', email: user?.email || '',
    roles: user?.roles?.length ? [...user.roles] : user?.role ? [user.role] : ['RM'],
    department: user?.department || '', password: '',
  });
  const toggleRole = (r: string) =>
    setForm((f: any) => ({ ...f, roles: f.roles.includes(r) ? f.roles.filter((x: string) => x !== r) : [...f.roles, r] }));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));

  const submit = async () => {
    setErr('');
    if (!form.name?.trim()) { setErr('Name is required'); return; }
    if (!form.email?.trim()) { setErr('Email is required — it is the login'); return; }
    if (!form.roles?.length) { setErr('Pick at least one role'); return; }
    if (isNew && !form.password) { setErr('An initial password is required'); return; }
    setSaving(true);
    try {
      if (isNew) await api.post('/users', form);
      else await api.patch(`/users/${user!.id}`, { name: form.name, email: form.email, roles: form.roles, department: form.department });
      onSaved();
    } catch (e: any) { setErr(e.message); setSaving(false); }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <div className="modal-head"><h3>{isNew ? 'Add User' : `Edit ${user!.name}`}</h3><button className="btn btn-sm" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
          <div className="form-row"><label>Full Name</label><input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Priya Nair" /></div>
          <div className="form-row"><label>Email <span className="faint">(this is their login — must be unique)</span></label>
            <input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="name@finaxis.co.in" />
          </div>
          <div className="form-row">
            <label>Roles <span className="faint">(tick every hat this person wears — permissions are the union)</span></label>
            <div className="role-grid">
              {roles.map((r) => (
                <label key={r} className={`role-chip ${form.roles.includes(r) ? 'on' : ''}`}>
                  <input type="checkbox" checked={form.roles.includes(r)} onChange={() => toggleRole(r)} />
                  {r}
                </label>
              ))}
            </div>
            <div className="faint" style={{ fontSize: 11.5, marginTop: 6 }}>
              First ticked role ({form.roles[0] || '—'}) is shown as their primary role.
            </div>
          </div>
          <div className="form-row"><label>Department</label><input value={form.department} onChange={(e) => set('department', e.target.value)} placeholder="e.g. Credit" /></div>
          {isNew && <div className="form-row"><label>Initial Password</label><input type="text" value={form.password} onChange={(e) => set('password', e.target.value)} placeholder="min 6 characters" /></div>}
          <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={saving} onClick={submit}>{saving ? 'Saving…' : isNew ? 'Create User' : 'Save Changes'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

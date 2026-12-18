import { useEffect, useState } from 'react';
import { api } from '../api';
import { Spinner } from '../components';
import { useToast } from '../Toast';

// Administration → Connectors (Admin only; the API enforces it too).
// A connector is who SOURCED a case — picked by code or name on New / Edit Case.
// It is not a Partner Portal firm: no login, no visibility of anything.
interface Row { id: number; code: string; name: string; active: number; created_at: string | null; case_count: number; }

export default function Connectors() {
  const { success, error, confirm } = useToast();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const [q, setQ] = useState('');

  const load = () => api.get<Row[]>('/connectors/manage').then(setRows).catch((e) => error(e.message));
  useEffect(() => { load(); }, []);
  if (!rows) return <Spinner />;

  const toggleActive = async (r: Row) => {
    try {
      await api.patch(`/connectors/${r.id}`, { active: r.active ? 0 : 1 });
      load();
      success(`${r.code} ${r.active ? 'deactivated — hidden from the case dropdowns' : 'reactivated'}`);
    } catch (e: any) { error(e.message); }
  };
  const remove = async (r: Row) => {
    if (!await confirm({ message: `Delete connector ${r.code} — ${r.name}? This cannot be undone.`, confirmLabel: 'Delete', danger: true })) return;
    try { await api.del(`/connectors/${r.id}`); load(); success(`${r.code} deleted`); }
    catch (e: any) { error(e.message); }
  };

  const needle = q.trim().toLowerCase();
  const shown = needle ? rows.filter((r) => r.code.toLowerCase().includes(needle) || r.name.toLowerCase().includes(needle)) : rows;

  return (
    <div>
      <div className="flex-between" style={{ marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
        <div className="muted" style={{ fontSize: 13 }}>
          {rows.filter((r) => !!r.active).length} active · {rows.length} total connectors
        </div>
        <div className="flex" style={{ gap: 10, flexWrap: 'wrap' }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search code or name…" style={{ minWidth: 200 }} />
          <button className="btn btn-primary" onClick={() => setEditing('new')}>+ Add Connector</button>
        </div>
      </div>

      <div className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>
        Connectors appear in the <b>Connector Code</b> / <b>Connector Name</b> dropdowns on New Case and Edit Case.
        Deactivating one hides it from those dropdowns but keeps it on the cases that already carry it.
      </div>

      <div className="card table-wrap">
        <table className="data">
          <thead>
            <tr><th>Code</th><th>Name</th><th className="num">Cases</th><th>Status</th><th className="right">Actions</th></tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td className="mono" style={{ fontWeight: 600 }}>{r.code}</td>
                <td>{r.name}</td>
                <td className="num">{r.case_count}</td>
                <td>{r.active ? <span className="doc-status verified">active</span> : <span className="doc-status pending">inactive</span>}</td>
                <td className="right nowrap">
                  <button className="btn btn-sm" onClick={() => setEditing(r)}>Edit</button>{' '}
                  <button className="btn btn-sm" onClick={() => toggleActive(r)}>{r.active ? 'Deactivate' : 'Activate'}</button>{' '}
                  <button
                    className="btn btn-sm btn-danger"
                    disabled={r.case_count > 0}
                    title={r.case_count > 0 ? 'Recorded on cases — deactivate instead' : 'Delete this connector'}
                    onClick={() => remove(r)}
                  >Delete</button>
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr><td colSpan={5} className="faint" style={{ padding: 18, textAlign: 'center' }}>
                {rows.length === 0 ? 'No connectors yet — add the first one.' : 'No connector matches that search.'}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <ConnectorModal
          row={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(msg) => { setEditing(null); load(); success(msg); }}
        />
      )}
    </div>
  );
}

function ConnectorModal({ row, onClose, onSaved }: { row: Row | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const isNew = !row;
  const [code, setCode] = useState(row?.code || '');
  const [name, setName] = useState(row?.name || '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const submit = async () => {
    setErr('');
    if (!code.trim()) { setErr('Connector code is required'); return; }
    if (!name.trim()) { setErr('Connector name is required'); return; }
    setSaving(true);
    try {
      const body = { code: code.trim(), name: name.trim() };
      if (isNew) await api.post('/connectors', body);
      else await api.patch(`/connectors/${row!.id}`, body);
      onSaved(isNew ? `Connector ${body.code.toUpperCase()} added` : `Connector ${body.code.toUpperCase()} updated`);
    } catch (e: any) { setErr(e.message); setSaving(false); }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
        <div className="modal-head">
          <h3>{isNew ? 'Add Connector' : `Edit ${row!.code}`}</h3>
          <button className="btn btn-sm" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
          <div className="form-row">
            <label>Connector Code <span className="faint">(unique — saved in capitals)</span></label>
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. AT024" maxLength={20} autoFocus />
          </div>
          <div className="form-row">
            <label>Connector Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rahul Tiwari" maxLength={120}
              onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} />
          </div>
          {!isNew && row!.case_count > 0 && (
            <div className="faint" style={{ fontSize: 12, marginBottom: 8 }}>
              Recorded on {row!.case_count} case(s) — a change here shows on those cases too.
            </div>
          )}
          <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={saving} onClick={submit}>{saving ? 'Saving…' : isNew ? 'Add Connector' : 'Save changes'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

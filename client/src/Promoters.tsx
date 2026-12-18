import { useState } from 'react';
import { api, inr } from './api';
import { useToast } from './Toast';
import { Promoter } from './types';

const blank = { name: '', pan: '', din: '', shareholding_pct: '', net_worth: '', cibil: '', guarantor: 1, age: '' };
const num = (v: any) => (v === '' || v === null || v === undefined ? null : Number(v));

// Editable promoter table. `clientId` is who the promoters belong to.
export function PromoterEditor({ clientId, promoters, canEdit, reload }: {
  clientId: number; promoters: Promoter[]; canEdit: boolean; reload: () => Promise<any> | void;
}) {
  const [editing, setEditing] = useState<Promoter | 'new' | null>(null);
  const { success, error, confirm } = useToast();

  const remove = async (p: Promoter) => {
    if (!await confirm({ message: `Remove promoter "${p.name}"?`, confirmLabel: 'Remove', danger: true })) return;
    try { await api.del(`/promoters/${p.id}`); await reload(); success(`${p.name} removed`); }
    catch (e: any) { error(e.message || 'Could not remove promoter'); }
  };

  return (
    <>
      <div className="flex-between" style={{ marginBottom: 8 }}>
        <div className="section-title" style={{ margin: 0 }}>Promoters</div>
        {canEdit && <button className="btn btn-sm" onClick={() => setEditing('new')}>+ Add</button>}
      </div>
      <div className="table-wrap">
      <table className="data">
        <thead>
          <tr><th>Name</th><th>PAN</th><th className="num">Share%</th><th className="num">Age</th><th className="num">Net Worth</th><th className="num">CIBIL</th><th>Guarantor</th>{canEdit && <th></th>}</tr>
        </thead>
        <tbody>
          {promoters.map((p) => (
            <tr key={p.id}>
              <td style={{ fontWeight: 550 }}>{p.name}</td>
              <td className="mono" style={{ fontSize: 12 }}>{p.pan || '—'}</td>
              <td className="num">{p.shareholding_pct ?? '—'}{p.shareholding_pct != null ? '%' : ''}</td>
              <td className="num">{p.age ?? '—'}</td>
              <td className="num">{p.net_worth != null ? inr(p.net_worth) : '—'}</td>
              <td className="num">{p.cibil ?? '—'}</td>
              <td>{p.guarantor ? 'Yes' : 'No'}</td>
              {canEdit && (
                <td className="right nowrap">
                  <button className="btn btn-sm" onClick={() => setEditing(p)}>Edit</button>{' '}
                  <button className="icon-btn" title="Remove promoter" onClick={() => remove(p)}>🗑</button>
                </td>
              )}
            </tr>
          ))}
          {promoters.length === 0 && (
            <tr><td colSpan={canEdit ? 8 : 7} className="faint" style={{ padding: 14, textAlign: 'center', fontSize: 12.5 }}>No promoters recorded.</td></tr>
          )}
        </tbody>
      </table>
      </div>

      {editing && (
        <PromoterModal
          clientId={clientId}
          promoter={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => { setEditing(null); await reload(); }}
        />
      )}
    </>
  );
}

function PromoterModal({ clientId, promoter, onClose, onSaved }: {
  clientId: number; promoter: Promoter | null; onClose: () => void; onSaved: () => void;
}) {
  const isNew = !promoter;
  const [f, setF] = useState<any>(promoter ? { ...promoter } : { ...blank });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: string, v: any) => setF((p: any) => ({ ...p, [k]: v }));
  const T = (k: string, type = 'text') => <input type={type} value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} />;

  const save = async () => {
    if (!f.name?.trim()) { setErr('Name is required'); return; }
    setSaving(true); setErr('');
    const body = {
      name: f.name.trim(), pan: f.pan || null, din: f.din || null,
      shareholding_pct: num(f.shareholding_pct), net_worth: num(f.net_worth),
      cibil: num(f.cibil), guarantor: f.guarantor ? 1 : 0, age: num(f.age),
    };
    try {
      if (isNew) await api.post(`/clients/${clientId}/promoters`, body);
      else await api.patch(`/promoters/${promoter!.id}`, body);
      onSaved();
    } catch (e: any) { setErr(e.message); setSaving(false); }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
        <div className="modal-head"><h3>{isNew ? 'Add promoter' : `Edit ${promoter!.name}`}</h3><button className="btn btn-sm" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
          <div className="form-row"><label>Full Name *</label>{T('name')}</div>
          <div className="form-grid">
            <div className="form-row"><label>PAN</label>{T('pan')}</div>
            <div className="form-row"><label>DIN <span className="faint">(companies)</span></label>{T('din')}</div>
            <div className="form-row"><label>Shareholding %</label>{T('shareholding_pct', 'number')}</div>
            <div className="form-row"><label>Age <span className="faint">(years)</span></label>{T('age', 'number')}</div>
            <div className="form-row"><label>Net Worth (₹)</label>{T('net_worth', 'number')}</div>
            <div className="form-row"><label>CIBIL <span className="faint">(300–900)</span></label>{T('cibil', 'number')}</div>
            <div className="form-row"><label>Guarantor</label>
              <select value={f.guarantor ? '1' : '0'} onChange={(e) => set('guarantor', e.target.value === '1')}>
                <option value="1">Yes</option><option value="0">No</option>
              </select>
            </div>
          </div>
          <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : isNew ? 'Add promoter' : 'Save changes'}</button>
          </div> 
        </div>
      </div>
    </div>
  );
}

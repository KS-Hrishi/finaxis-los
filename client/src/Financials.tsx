import { useEffect, useState } from 'react';
import { api } from './api';
import { useToast } from './Toast';

// Multi-year financials — the input a real CMA is built from.
// Rows = financial years; each year is edited in a modal.

const KINDS = ['audited', 'actual', 'estimate', 'projection'];

const GROUPS: { title: string; fields: [string, string][] }[] = [
  { title: 'Profit & Loss', fields: [
    ['net_sales', 'Net Sales'], ['other_income', 'Other Income'], ['cogs', 'Cost of Goods Sold'],
    ['operating_expenses', 'Operating Expenses'], ['depreciation', 'Depreciation'], ['interest', 'Interest'],
    ['tax', 'Tax'], ['pat', 'PAT (leave blank to derive)'],
  ] },
  { title: 'Current Assets', fields: [
    ['inventory', 'Inventory'], ['receivables', 'Receivables'], ['cash_bank', 'Cash & Bank'],
    ['other_current_assets', 'Other Current Assets'],
  ] },
  { title: 'Current Liabilities', fields: [
    ['creditors', 'Creditors'], ['bank_borrowings', 'Bank Borrowings (CC/OD)'],
    ['other_current_liabilities', 'Other Current Liabilities'],
  ] },
  { title: 'Balance Sheet', fields: [
    ['net_worth', 'Net Worth (TNW)'], ['term_liabilities', 'Term Liabilities'],
    ['fixed_assets', 'Fixed Assets'], ['other_non_current_assets', 'Other Non-current Assets'],
  ] },
];

// Trimmed field set for the One Pager tab: exactly the rows of the document's
// Key Financial Profile table (growth % is computed, never entered).
const OP_GROUPS: typeof GROUPS = [
  { title: 'Key Financial Profile', fields: [
    ['net_sales', 'Sales / Turnover'], ['pbt', 'Net Profit Before Tax (NPBT)'],
    ['pat', 'Profit After Tax (PAT)'], ['depreciation', 'Depreciation'],
    ['interest', 'Interest on Loan'], ['inventory', 'Stock'],
    ['receivables', 'Sundry Debtors'], ['creditors', 'Sundry Creditors'],
  ] },
];

const num = (v: any) => (v === '' || v == null ? null : Number(v));
const fmt = (v: any) => (v == null ? '—' : Number(v).toLocaleString('en-IN'));

export function FinancialsEditor({ clientId, canEdit = true, variant = 'full' }: { clientId: number; canEdit?: boolean; variant?: 'full' | 'onepager' }) {
  const [data, setData] = useState<any>(null);
  const [editing, setEditing] = useState<any | 'new' | null>(null);
  const { success, error, confirm } = useToast();

  const load = () => api.get<any>(`/clients/${clientId}/financials`).then(setData);
  useEffect(() => { load(); }, [clientId]);
  if (!data) return null;

  const { rows, cma } = data;
  const a = cma.assessment;

  const remove = async (row: any) => {
    if (!await confirm({ message: `Remove financial year ${row.fy}?`, confirmLabel: 'Remove', danger: true })) return;
    try { await api.del(`/financials/${row.id}`); load(); success(`${row.fy} removed`); }
    catch (e: any) { error(e.message); }
  };

  return (
    <>
      <div className="flex-between" style={{ marginBottom: 10 }}>
        <div className="section-title" style={{ margin: 0 }}>Financials by Year</div>
        {canEdit && <button className="btn btn-sm" onClick={() => setEditing('new')}>+ Add Year</button>}
      </div>

      {rows.length === 0 ? (
        <div className="faint" style={{ fontSize: 12.5, padding: '10px 0' }}>
          No yearly financials yet. Add at least 2 actual years and 1 projection to generate a CMA.
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              {variant === 'onepager' ? (
                <tr>
                  <th>FY</th><th>Type</th><th className="num">Sales</th><th className="num">NPBT</th>
                  <th className="num">PAT</th><th className="num">Stock</th><th className="num">Debtors</th>
                  <th className="num">Creditors</th>{canEdit && <th></th>}
                </tr>
              ) : (
                <tr>
                  <th>FY</th><th>Type</th><th className="num">Net Sales</th><th className="num">EBITDA</th>
                  <th className="num">PAT</th><th className="num">TCA</th><th className="num">WC Gap</th>
                  <th className="num">Cur. Ratio</th>{canEdit && <th></th>}
                </tr>
              )}
            </thead>
            <tbody>
              {cma.years.map((y: any, i: number) => (
                <tr key={y.fy}>
                  <td style={{ fontWeight: 600 }}>{y.fy}</td>
                  <td><span className="pill">{y.kind}</span></td>
                  <td className="num">{fmt(y.net_sales)}{y.sales_growth_pct != null && <span className="faint" style={{ fontSize: 11 }}> ({y.sales_growth_pct > 0 ? '+' : ''}{y.sales_growth_pct}%)</span>}</td>
                  {variant === 'onepager' ? (
                    <>
                      <td className="num">{fmt(y.pbt)}</td>
                      <td className="num">{fmt(y.pat)}</td>
                      <td className="num">{fmt(y.inventory)}</td>
                      <td className="num">{fmt(y.receivables)}</td>
                      <td className="num">{fmt(y.creditors)}</td>
                    </>
                  ) : (
                    <>
                      <td className="num">{fmt(y.ebitda)}</td>
                      <td className="num">{fmt(y.pat)}</td>
                      <td className="num">{fmt(y.total_current_assets)}</td>
                      <td className="num">{fmt(y.working_capital_gap)}</td>
                      <td className="num">{y.current_ratio ?? '—'}</td>
                    </>
                  )}
                  {canEdit && (
                    <td className="right nowrap">
                      <button className="btn btn-sm" onClick={() => setEditing(rows[i])}>Edit</button>{' '}
                      <button className="icon-btn" title="Remove year" onClick={() => remove(rows[i])}>🗑</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {a && variant !== 'onepager' && (
        <div className="mpbf-box">
          <div className="mpbf-title">MPBF assessment · based on {a.fy}</div>
          <div className="mpbf-grid">
            <div><span>Working Capital Gap</span><b>{fmt(a.working_capital_gap)}</b></div>
            <div><span>MPBF — Method I</span><b>{fmt(a.mpbf_method_1)}</b></div>
            <div><span>MPBF — Method II</span><b>{fmt(a.mpbf_method_2)}</b></div>
            <div><span>Drawing Power</span><b>{fmt(a.drawing_power)}</b></div>
            <div><span>Net Working Capital</span><b>{fmt(a.net_working_capital)}</b></div>
            <div><span>Current Ratio</span><b>{a.current_ratio ?? '—'}</b></div>
          </div>
          <div className="faint" style={{ fontSize: 11, marginTop: 8 }}>
            Tandon II framework. Method I = 75% of the gap; Method II = 75% of current assets less other current liabilities.
          </div>
        </div>
      )}

      {editing && (
        <YearModal
          clientId={clientId}
          row={editing === 'new' ? null : editing}
          variant={variant}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); success('Financials saved'); }}
        />
      )}
    </>
  );
}

function YearModal({ clientId, row, variant = 'full', onClose, onSaved }: { clientId: number; row: any | null; variant?: 'full' | 'onepager'; onClose: () => void; onSaved: () => void }) {
  const isNew = !row;
  const groups = variant === 'onepager' ? OP_GROUPS : GROUPS;
  const [f, setF] = useState<any>(row ? { ...row } : { fy: '', kind: 'actual' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: string, v: any) => setF((p: any) => ({ ...p, [k]: v }));

  const save = async () => {
    if (!f.fy?.trim()) { setErr('Financial year is required (e.g. 2024-25)'); return; }
    setSaving(true); setErr('');
    const body: any = { fy: f.fy.trim(), kind: f.kind };
    for (const g of groups) for (const [k] of g.fields) body[k] = num(f[k]);
    try {
      if (isNew) await api.post(`/clients/${clientId}/financials`, body);
      else await api.patch(`/financials/${row.id}`, body);
      onSaved();
    } catch (e: any) { setErr(e.message); setSaving(false); }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640 }}>
        <div className="modal-head">
          <h3>{isNew ? 'Add financial year' : `Edit ${row.fy}`}</h3>
          <button className="btn btn-sm" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
          <div className="form-grid">
            <div className="form-row"><label>Financial Year *</label>
              <input value={f.fy ?? ''} onChange={(e) => set('fy', e.target.value)} placeholder="2024-25" />
            </div>
            <div className="form-row"><label>Type</label>
              <select value={f.kind} onChange={(e) => set('kind', e.target.value)}>
                {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            </div>
          </div>
          <div className="faint" style={{ fontSize: 11.5, marginBottom: 10 }}>
            Enter amounts in a consistent unit (₹ lakh is typical for CMA).
          </div>

          {groups.map((g) => (
            <div key={g.title}>
              <div className="section-title" style={{ marginTop: 14, marginBottom: 6, borderTop: '1px solid var(--border)', paddingTop: 10 }}>{g.title}</div>
              <div className="form-grid">
                {g.fields.map(([k, label]) => (
                  <div className="form-row" key={k} style={{ marginBottom: 10 }}>
                    <label>{label}</label>
                    <input type="number" value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} />
                  </div>
                ))}
              </div>
            </div>
          ))}

          <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : isNew ? 'Add year' : 'Save changes'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

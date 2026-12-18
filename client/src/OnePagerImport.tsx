import { useRef, useState } from 'react';
import { api, uploadFile } from './api';
import { useToast } from './Toast';

// Import from an existing One Pager (.docx in the firm's template) — suggest-then-confirm:
// the server parses the Word file into suggestions, this modal shows EVERY detected value in
// an editable review screen, and only what the user confirms is applied. Nothing auto-saves.
// Derived figures (growth %, % of Top 5, totals) are never imported — the app recomputes them.
// The uploaded .docx itself is kept on the client as a "source document" for later viewing.

const FISCAL_MONTHS = ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'January', 'February', 'March'];
const FIN_METRICS: [string, string][] = [
  ['net_sales', 'Sales / Turnover'], ['pbt', 'NPBT'], ['pat', 'PAT'],
  ['depreciation', 'Depreciation'], ['interest', 'Interest on Loan'], ['inventory', 'Stock'],
  ['receivables', 'Sundry Debtors'], ['creditors', 'Sundry Creditors'], ['capital', 'Capital'],
];
const KINDS = ['audited', 'actual', 'estimate', 'projection'];

const PROFILE_FIELDS: [string, string][] = [
  ['name', 'Name of Borrower'], ['constitution', 'Constitution'], ['address', 'Registered Address'],
  ['incorp_date', 'Date of Commencement'], ['business_nature', 'Nature of Business'],
  ['current_banker', 'Existing Bankers'], ['operating_account', 'Bank Particulars'],
  ['loan_requirement', 'Loan Requirement'],
];

type ListDef = { key: string; title: string; cols: [string, string, 'text' | 'number'][] };
const LISTS: ListDef[] = [
  { key: 'collaterals', title: 'Collateral', cols: [['property_details', 'Property Details', 'text'], ['status', 'Status', 'text'], ['value_low', 'Value (low, ₹)', 'number'], ['value_high', 'Value (high, ₹)', 'number']] },
  { key: 'buyers', title: 'Top Buyers', cols: [['name', 'Name', 'text'], ['outstanding', 'Outstanding (₹)', 'number'], ['as_on', 'As on', 'text']] },
  { key: 'suppliers', title: 'Top Suppliers', cols: [['name', 'Name', 'text'], ['outstanding', 'Outstanding (₹)', 'number'], ['as_on', 'As on', 'text']] },
  { key: 'loans', title: 'Existing Loan Obligations', cols: [['bank', 'Bank / Lender', 'text'], ['loan_type', 'Type', 'text'], ['amount', 'Amount (₹)', 'number'], ['outstanding_amount', 'Outstanding Amt (₹)', 'number'], ['emi', 'EMI (₹)', 'number'], ['start_date', 'Start Date', 'text'], ['collateral_value', 'Collateral Value (₹)', 'number']] },
  { key: 'bureaus', title: 'Credit Bureau Summary', cols: [['person', 'Person', 'text'], ['bureau', 'Bureau', 'text'], ['report_date', 'Report as on', 'text'], ['score', 'Score', 'text'], ['dpd_lt_90', 'DPD < 90d', 'text'], ['dpd_gt_90', 'DPD > 90d', 'text'], ['remarks', 'Remarks', 'text']] },
];

const s = (v: any) => (v == null ? '' : String(v));
const num = (v: any) => (v === '' || v == null ? null : Number(v));

export function OnePagerImport({ client, onClose, onApplied }: {
  client: any; onClose: () => void; onApplied: () => void;
}) {
  const [phase, setPhase] = useState<'pick' | 'uploading' | 'review' | 'applying'>('pick');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [profile, setProfile] = useState<Record<string, string>>({});
  const [promoter, setPromoter] = useState<{ name: string; shareholding_pct: string; age: string } | null>(null);
  const [financials, setFinancials] = useState<any[]>([]); // [{fy, kind, <metric>: string}]
  const [gstFys, setGstFys] = useState<string[]>([]);
  const [gstGrid, setGstGrid] = useState<Record<string, string[]>>({}); // fy -> 12 amounts
  const [lists, setLists] = useState<Record<string, any[]>>({});
  const [include, setInclude] = useState<Record<string, boolean>>({});
  const fileRef = useRef<HTMLInputElement>(null);
  const { success, error, confirm } = useToast();

  const pick = async (file: File | undefined | null) => {
    if (!file) return;
    setPhase('uploading');
    try {
      const r = await uploadFile<any>(`/clients/${client.id}/one-pager/import`, file);
      const p = r.parsed;
      setWarnings(p.warnings || []);
      const prof: Record<string, string> = {};
      for (const [k] of PROFILE_FIELDS) prof[k] = s(p.profile?.[k]);
      setProfile(prof);
      setPromoter(p.promoter ? { name: s(p.promoter.name), shareholding_pct: s(p.promoter.shareholding_pct), age: s(p.promoter.age) } : null);
      setFinancials((p.financials || []).map((f: any) => {
        const row: any = { fy: f.fy, kind: f.kind || 'actual' };
        for (const [k] of FIN_METRICS) row[k] = s(f[k]);
        return row;
      }));
      const fys = [...new Set<string>((p.gst || []).map((g: any) => g.fy))].sort();
      const grid: Record<string, string[]> = {};
      for (const fy of fys) grid[fy] = Array(12).fill('');
      for (const g of p.gst || []) if (grid[g.fy]) grid[g.fy][g.fiscal_month - 1] = s(g.amount);
      setGstFys(fys); setGstGrid(grid);
      const ls: Record<string, any[]> = {};
      for (const def of LISTS) {
        ls[def.key] = (p[def.key] || []).map((row: any) => {
          const r2: any = {};
          for (const [k] of def.cols) r2[k] = s(row[k]);
          return r2;
        });
      }
      setLists(ls);
      const inc: Record<string, boolean> = {
        profile: Object.values(prof).some(Boolean),
        promoter: !!p.promoter,
        financials: (p.financials || []).length > 0,
        gst: (p.gst || []).length > 0,
      };
      for (const def of LISTS) inc[def.key] = (ls[def.key] || []).length > 0;
      setInclude(inc);
      setPhase('review');
    } catch (e: any) {
      error(e.message);
      setPhase('pick');
    }
  };

  const apply = async () => {
    const body: any = {};
    if (include.profile) {
      const prof: any = {};
      for (const [k] of PROFILE_FIELDS) if (profile[k].trim()) prof[k] = profile[k].trim();
      if (Object.keys(prof).length) body.profile = prof;
    }
    if (include.promoter && promoter?.name.trim()) {
      body.promoter = { name: promoter.name.trim(), shareholding_pct: num(promoter.shareholding_pct), age: num(promoter.age) };
    }
    if (include.financials && financials.length) {
      body.financials = financials.map((f) => {
        const row: any = { fy: f.fy, kind: f.kind };
        for (const [k] of FIN_METRICS) if (f[k] !== '') row[k] = Number(f[k]);
        return row;
      });
    }
    if (include.gst) {
      const gst: any[] = [];
      for (const fy of gstFys) gstGrid[fy].forEach((v, i) => { if (v !== '') gst.push({ fy, fiscal_month: i + 1, amount: Number(v) }); });
      if (gst.length) body.gst = gst;
    }
    for (const def of LISTS) {
      if (!include[def.key]) continue;
      const rows = (lists[def.key] || []).map((r) => {
        const out: any = {};
        for (const [k, , t] of def.cols) out[k] = t === 'number' ? num(r[k]) : (r[k].trim() || null);
        return out;
      }).filter((r) => Object.values(r).some((v) => v != null && v !== ''));
      if (rows.length) body[def.key] = rows;
    }
    if (!Object.keys(body).length) { error('Nothing selected to apply.'); return; }
    if (!await confirm({
      message: `Apply the selected sections to ${client.name}? List sections (collateral, buyers/suppliers, loans, bureaus) replace whatever that section currently holds.`,
      confirmLabel: 'Apply',
    })) return;
    setPhase('applying');
    try {
      const r = await api.post<any>(`/clients/${client.id}/one-pager/apply`, body);
      const n = Object.entries(r.applied || {}).map(([k, v]) => `${k}: ${v}`).join(', ');
      success(`Imported — ${n || 'nothing to save'}. The Word file is kept under Source documents.`);
      onApplied();
    } catch (e: any) {
      error(e.message);
      setPhase('review');
    }
  };

  const setList = (key: string, i: number, k: string, v: string) =>
    setLists((p) => ({ ...p, [key]: p[key].map((r, j) => (j === i ? { ...r, [k]: v } : r)) }));
  const dropRow = (key: string, i: number) =>
    setLists((p) => ({ ...p, [key]: p[key].filter((_, j) => j !== i) }));

  // a plain render function, NOT a component — a component type recreated each render would
  // remount its children and drop input focus on every keystroke
  const section = (id: string, title: string, note: string, children: any) => (
    <div key={id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12, marginBottom: 12, opacity: include[id] ? 1 : 0.55 }}>
      <label className="flex gap8" style={{ alignItems: 'center', fontWeight: 600, marginBottom: 8, cursor: 'pointer' }}>
        <input type="checkbox" checked={!!include[id]} onChange={(e) => setInclude((p) => ({ ...p, [id]: e.target.checked }))} />
        {title}
      </label>
      {note && <div className="muted" style={{ fontSize: 11.5, marginBottom: 8 }}>{note}</div>}
      {include[id] && children}
    </div>
  );

  const inp = (v: string, set: (val: string) => void, type: 'text' | 'number' = 'text', style: any = {}) => (
    <input type={type} value={v} onChange={(e) => set(e.target.value)} style={{ width: '100%', fontSize: 12.5, padding: '4px 6px', ...style }} />
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 940 }}>
        <div className="modal-head">
          <h3>Import from existing One Pager</h3>
          <button className="btn btn-sm" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body" style={{ maxHeight: '75vh', overflowY: 'auto' }}>

          {phase === 'pick' && (
            <div>
              <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
                Upload the firm's <b>Word (.docx) One Pager</b> for <b>{client.name}</b>. Every value found is
                shown for review first — nothing is saved until you confirm. The Word file itself is kept so
                you can re-open it later. PDFs and scans are not supported — upload the .docx.
              </p>
              <div
                style={{ border: '2px dashed var(--border)', borderRadius: 10, padding: '36px 16px', textAlign: 'center', cursor: 'pointer' }}
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0]); }}
              >
                <div style={{ fontSize: 30 }}>📄</div>
                <div style={{ fontWeight: 600 }}>Drop the One Pager .docx here, or click to choose</div>
              </div>
              <input ref={fileRef} type="file" accept=".docx" style={{ display: 'none' }}
                onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
          )}

          {(phase === 'uploading' || phase === 'applying') && (
            <div style={{ textAlign: 'center', padding: '40px 0' }} className="muted">
              {phase === 'uploading' ? 'Reading the document…' : 'Applying…'}
            </div>
          )}

          {phase === 'review' && (
            <div>
              <p className="muted" style={{ fontSize: 12.5, marginTop: 0 }}>
                Check every value — correct or clear anything wrong, untick sections you don't want.
                Derived figures (sales growth, % of Top 5, totals) are not imported; the app computes them.
              </p>
              {warnings.length > 0 && (
                <div style={{ background: 'var(--amber-bg, #fff7e6)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px', fontSize: 12, marginBottom: 12 }}>
                  {warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}
                </div>
              )}

              {(Object.values(profile).some(Boolean)) && section('profile', 'Brief Profile',
                'Only filled fields are saved — a blank never overwrites what the client record already has.',
                  <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    {PROFILE_FIELDS.map(([k, label]) => (
                      <div className="form-row" key={k} style={{ marginBottom: 4, ...(k === 'business_nature' || k === 'address' ? { gridColumn: 'span 2' } : {}) }}>
                        <label style={{ fontSize: 11.5 }}>{label}</label>
                        {k === 'business_nature' || k === 'address'
                          ? <textarea rows={2} value={profile[k]} style={{ fontSize: 12.5 }} onChange={(e) => setProfile((p) => ({ ...p, [k]: e.target.value }))} />
                          : inp(profile[k], (v) => setProfile((p) => ({ ...p, [k]: v })))}
                      </div>
                    ))}
                  </div>
              )}

              {promoter && section('promoter', 'Proprietor / Promoter',
                'Updates the promoter with this name if one exists, otherwise adds them.',
                  <div className="grid" style={{ gridTemplateColumns: '2fr 1fr 1fr', gap: 8 }}>
                    <div className="form-row"><label style={{ fontSize: 11.5 }}>Name</label>{inp(promoter.name, (v) => setPromoter((p) => p && { ...p, name: v }))}</div>
                    <div className="form-row"><label style={{ fontSize: 11.5 }}>Shareholding %</label>{inp(promoter.shareholding_pct, (v) => setPromoter((p) => p && { ...p, shareholding_pct: v }), 'number')}</div>
                    <div className="form-row"><label style={{ fontSize: 11.5 }}>Age</label>{inp(promoter.age, (v) => setPromoter((p) => p && { ...p, age: v }), 'number')}</div>
                  </div>
              )}

              {financials.length > 0 && section('financials', `Key Financial Profile (${financials.length} FYs)`,
                "Replaces the client's Financials-by-Year rows for these FYs only — other FYs are untouched.",
                  <div className="table-wrap">
                    <table className="data" style={{ fontSize: 12 }}>
                      <thead>
                        <tr>
                          <th>Particulars (₹)</th>
                          {financials.map((f, i) => (
                            <th key={f.fy} className="num">
                              FY {f.fy}<br />
                              <select value={f.kind} style={{ fontSize: 11, marginTop: 2 }}
                                onChange={(e) => setFinancials((p) => p.map((r, j) => (j === i ? { ...r, kind: e.target.value } : r)))}>
                                {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
                              </select>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {FIN_METRICS.map(([k, label]) => (
                          <tr key={k}>
                            <td style={{ whiteSpace: 'nowrap' }}>{label}</td>
                            {financials.map((f, i) => (
                              <td key={f.fy} className="num">
                                {inp(f[k], (v) => setFinancials((p) => p.map((r, j) => (j === i ? { ...r, [k]: v } : r))), 'number', { minWidth: 110, textAlign: 'right' })}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
              )}

              {gstFys.length > 0 && section('gst', `GST Turnover (GSTR-3B) — FY ${gstFys.join(', ')}`,
                'Saved month by month; a month already captured for the same FY is overwritten. Blank cells are skipped.',
                  <div className="table-wrap">
                    <table className="data" style={{ fontSize: 12 }}>
                      <thead><tr><th>Month</th>{gstFys.map((fy) => <th key={fy} className="num">FY {fy} (₹)</th>)}</tr></thead>
                      <tbody>
                        {FISCAL_MONTHS.map((m, i) => (
                          <tr key={m}>
                            <td>{m}</td>
                            {gstFys.map((fy) => (
                              <td key={fy} className="num">
                                {inp(gstGrid[fy][i], (v) => setGstGrid((p) => ({ ...p, [fy]: p[fy].map((x, j) => (j === i ? v : x)) })), 'number', { minWidth: 120, textAlign: 'right' })}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
              )}

              {LISTS.map((def) => (lists[def.key] || []).length > 0 && section(def.key,
                `${def.title} (${lists[def.key].length})`,
                `Applying replaces the client's existing ${def.title.toLowerCase()} rows.`,
                  <div className="table-wrap">
                    <table className="data" style={{ fontSize: 12 }}>
                      <thead>
                        <tr>{def.cols.map(([k, label, t]) => <th key={k} className={t === 'number' ? 'num' : ''}>{label}</th>)}<th></th></tr>
                      </thead>
                      <tbody>
                        {lists[def.key].map((r, i) => (
                          <tr key={i}>
                            {def.cols.map(([k, , t]) => (
                              <td key={k} className={t === 'number' ? 'num' : ''}>
                                {inp(r[k], (v) => setList(def.key, i, k, v), t, t === 'number' ? { minWidth: 100, textAlign: 'right' } : { minWidth: 120 })}
                              </td>
                            ))}
                            <td><button className="icon-btn" title="Drop this row" onClick={() => dropRow(def.key, i)}>✕</button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
              ))}

              <div className="flex gap8" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
                <button className="btn" onClick={onClose}>Cancel</button>
                <button className="btn btn-primary" onClick={apply}>Apply selected sections</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

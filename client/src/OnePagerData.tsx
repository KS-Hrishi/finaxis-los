import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, downloadFile, fmtDate } from './api';
import { useToast } from './Toast';
import { FinancialsEditor } from './Financials';
import { PromoterEditor } from './Promoters';
import { OnePagerImport } from './OnePagerImport';

// One Pager data entry — mounted in two places: the "📄 One Pager" case tab (caseId set)
// and the standalone sidebar tool (no caseId; adds a Loan Requirement field since there is
// no case to derive it from). Staff enter everything the generated document needs that the
// rest of the app doesn't already capture: client profile fields + five client-scoped datasets
// (GST turnover by month · collateral · top buyers/suppliers · loan obligations · bureaus).
// The document renders at /cases/:id/document/one-pager or /clients/:id/document/one-pager.

const FISCAL_MONTHS = ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'January', 'February', 'March'];
const BUREAUS = ['CIBIL', 'CRIF', 'Experian', 'Equifax'];

const fmt = (v: any) => (v == null || v === '' ? '—' : Number(v).toLocaleString('en-IN'));
const num = (v: any) => (v === '' || v == null ? null : Number(v));

export function OnePagerData({ client, caseId, reload }: { client: any; caseId?: number; reload: () => void }) {
  const clientId = client.id;
  const docUrl = caseId ? `/cases/${caseId}/document/one-pager` : `/clients/${clientId}/document/one-pager`;
  const { error } = useToast();
  const downloadWord = () =>
    downloadFile(`/clients/${clientId}/one-pager.docx${caseId ? `?case=${caseId}` : ''}`, `One Pager - ${client.name}.docx`)
      .catch(() => error('Could not generate the Word file'));
  const [importing, setImporting] = useState(false);
  // bumped after an import applies — remounts every section below so they refetch
  const [ver, setVer] = useState(0);
  const onApplied = async () => { setImporting(false); await reload(); setVer((v) => v + 1); };
  return (
    <div key={ver}>
      <div className="card card-pad" style={{ marginBottom: 18 }}>
        <div className="flex-between wrap">
          <div>
            <div className="section-title" style={{ margin: 0 }}>One Pager — data entry</div>
            <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>
              Fill the sections below for <b>{client.name}</b>.{' '}
              {caseId
                ? 'The generated document pulls the rest (borrower profile, promoters, loan requirement, yearly financials) from data already on the case.'
                : 'The generated document pulls the borrower profile and promoters from the client record — no case needed.'}
            </div>
          </div>
          <div className="flex gap8 wrap">
            <button className="btn" title="Upload the firm's Word One Pager — every value is reviewed before anything is saved"
              onClick={() => setImporting(true)}>⬆ Import from .docx</button>
            <button className="btn" title="Download the One Pager as an editable Word (.docx) file"
              onClick={downloadWord}>⬇ Word</button>
            <Link className="btn btn-primary" to={docUrl}>🖨 View / Print One Pager</Link>
          </div>
        </div>
      </div>

      {importing && <OnePagerImport client={client} onClose={() => setImporting(false)} onApplied={onApplied} />}

      <SourceDocs clientId={clientId} />

      <ProfileCard client={client} showLoanReq={!caseId} reload={reload} />

      <PromotersCard clientId={clientId} />

      <div className="card card-pad" style={{ marginBottom: 18 }}>
        <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
          Feeds the <b>Key Financial Profile</b> section (Sales, growth %, NPBT, depreciation,
          interest, stock, debtors, creditors, capital — one column per FY). Shared with the CMA: this is the
          same <b>Financials by Year</b> data as on the Overview tab.
        </div>
        <FinancialsEditor clientId={clientId} variant="onepager" />
      </div>

      <GstEditor clientId={clientId} />

      <EditableTable
        clientId={clientId} route="collaterals" title="Collateral"
        hint="Properties / assets offered as security. Enter a single market value, or a low–high range."
        fields={[
          { key: 'property_details', label: 'Property Details', type: 'text', grow: true },
          { key: 'status', label: 'Status', type: 'text', placeholder: 'Self-occupied / Rented…' },
          { key: 'value_low', label: 'Market Value (low)', type: 'number' },
          { key: 'value_high', label: 'Market Value (high)', type: 'number' },
        ]}
      />

      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 18 }}>
        <EditableTable
          clientId={clientId} route="trade-parties" title="Top Buyers"
          hint="The document shows the top 5 by outstanding. % of Top 5 is calculated automatically from the amounts — it always adds to 100%."
          pctOfTop5="outstanding"
          extraBody={{ kind: 'buyer' }} filterRows={(r) => r.kind === 'buyer'}
          fields={[
            { key: 'name', label: 'Name', type: 'text', grow: true },
            { key: 'outstanding', label: 'Outstanding', type: 'number' },
            { key: 'as_on', label: 'As on', type: 'date' },
          ]}
        />
        <EditableTable
          clientId={clientId} route="trade-parties" title="Top Suppliers"
          hint="The document shows the top 5 by outstanding. % of Top 5 is calculated automatically from the amounts — it always adds to 100%."
          pctOfTop5="outstanding"
          extraBody={{ kind: 'supplier' }} filterRows={(r) => r.kind === 'supplier'}
          fields={[
            { key: 'name', label: 'Name', type: 'text', grow: true },
            { key: 'outstanding', label: 'Outstanding', type: 'number' },
            { key: 'as_on', label: 'As on', type: 'date' },
          ]}
        />
      </div>

      <EditableTable
        clientId={clientId} route="loan-obligations" title="Existing Loan Obligations"
        hint="All running loans across banks/NBFCs — the document totals amount, EMI and collateral value."
        fields={[
          { key: 'bank', label: 'Bank / Lender', type: 'text', grow: true },
          { key: 'loan_type', label: 'Type', type: 'text', placeholder: 'CC / Term Loan / LAP…' },
          { key: 'amount', label: 'Loan Amount', type: 'number' },
          { key: 'outstanding_amount', label: 'Outstanding Amt', type: 'number' },
          { key: 'emi', label: 'EMI', type: 'number' },
          { key: 'start_date', label: 'Start Date', type: 'date' },
          { key: 'collateral_value', label: 'Collateral Value', type: 'number' },
        ]}
      />

      <BureauCard clientId={clientId} />
    </div>
  );
}

// ---------- credit bureau: one table per person in the document ----------
// Each report is linked to a promoter/proprietor via promoter_id (people come from the
// Promoters card above — the single source of truth). The generated document prints a
// separate bureau table per person, like the firm's template.
function BureauCard({ clientId }: { clientId: number }) {
  const [promoters, setPromoters] = useState<any[] | null>(null);
  const load = () => api.get<any[]>(`/clients/${clientId}/promoters`).then(setPromoters).catch(() => setPromoters([]));
  useEffect(() => { load(); }, [clientId]);
  if (!promoters) return null;
  return (
    <EditableTable
      clientId={clientId} route="bureau-reports" title="Credit Bureau Summary"
      hint={promoters.length
        ? 'One row per bureau (CIBIL / CRIF / Experian / Equifax) per person — the document prints a separate table for each person, headed by the date the reports were pulled.'
        : 'Add the Promoters / Proprietor above first — each bureau report belongs to a person, and the document prints one table per person.'}
      onEditStart={load}
      groupBy={{
        key: 'promoter_id',
        options: promoters.map((p) => ({ value: p.id, label: p.name })),
        unassignedLabel: 'Not linked to a person',
        sortRows: (a, b) => {
          const ix = (x: any) => { const i = BUREAUS.indexOf(x.bureau); return i === -1 ? 99 : i; };
          return ix(a) - ix(b) || a.id - b.id;
        },
        // all four bureaus are pulled on the same day, so the date is set once per person
        headerField: { key: 'report_date', label: 'Report as on' },
        note: (rs) => {
          const keyed = rs.map((r: any) => r.created_at).filter(Boolean).sort()[0];
          return keyed ? `recorded ${fmtDate(keyed)}` : null;
        },
      }}
      fields={[
        { key: 'promoter_id', label: 'Person', type: 'select', optionsKV: promoters.map((p) => ({ value: p.id, label: p.name })) },
        { key: 'bureau', label: 'Bureau', type: 'select', options: BUREAUS },
        { key: 'report_date', label: 'Report as on', type: 'date' },
        { key: 'score', label: 'Score', type: 'text' },
        { key: 'dpd_lt_90', label: 'DPD < 90 days', type: 'text', grow: true },
        { key: 'dpd_gt_90', label: 'DPD > 90 days', type: 'text', grow: true },
        { key: 'remarks', label: 'Remarks', type: 'text', grow: true },
      ]}
    />
  );
}

// ---------- source documents kept by the .docx importer ----------
function SourceDocs({ clientId }: { clientId: number }) {
  const [files, setFiles] = useState<any[]>([]);
  const { success, error, confirm } = useToast();
  const load = () => api.get<any[]>(`/clients/${clientId}/one-pager/files`).then(setFiles).catch(() => {});
  useEffect(() => { load(); }, [clientId]);
  if (!files.length) return null;

  const remove = async (f: any) => {
    if (!await confirm({ message: `Remove the source document "${f.file_name}"? The data imported from it stays.`, confirmLabel: 'Remove', danger: true })) return;
    try { await api.del(`/one-pager-files/${f.id}`); await load(); success('Removed'); }
    catch (e: any) { error(e.message); }
  };

  return (
    <div className="card card-pad" style={{ marginBottom: 18 }}>
      <div className="section-title">Source documents</div>
      <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
        The original Word One Pager(s) this data was imported from — kept for reference.
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>File</th><th>Uploaded</th><th>By</th><th></th></tr></thead>
          <tbody>
            {files.map((f) => (
              <tr key={f.id}>
                <td>📄 {f.file_name}</td>
                <td>{(f.uploaded_at || '').slice(0, 10)}</td>
                <td>{f.uploaded_by_name || '—'}</td>
                <td className="right nowrap">
                  <button className="btn btn-sm" onClick={() => downloadFile(`/one-pager-files/${f.id}`, f.file_name).catch((e) => error(e.message))}>⬇ Open</button>{' '}
                  <button className="icon-btn" title="Remove" onClick={() => remove(f)}>🗑</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- the Brief Profile particulars (all editable, matching the sample document) ----------
const CONSTITUTIONS = ['Proprietorship', 'Partnership', 'LLP', 'Pvt Ltd', 'Ltd'];

function ProfileCard({ client, showLoanReq, reload }: { client: any; showLoanReq?: boolean; reload: () => void }) {
  const [f, setF] = useState<any>({
    name: client.name || '',
    constitution: client.constitution || '',
    address: client.address || '',
    incorp_date: (client.incorp_date || '').slice(0, 10),
    business_nature: client.business_nature || '',
    current_banker: client.current_banker || '',
    operating_account: client.operating_account || '',
    loan_requirement: client.loan_requirement || '',
  });
  const [saving, setSaving] = useState(false);
  const { success, error } = useToast();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    if (!f.name.trim()) { error('Name of the Borrower is required'); return; }
    setSaving(true);
    try {
      const body: any = {
        name: f.name, constitution: f.constitution, address: f.address,
        incorp_date: f.incorp_date || null, business_nature: f.business_nature,
        current_banker: f.current_banker, operating_account: f.operating_account,
      };
      if (showLoanReq) body.loan_requirement = f.loan_requirement;
      await api.patch(`/clients/${client.id}`, body);
      await reload();
      success('Brief Profile saved');
    } catch (e: any) { error(e.message); }
    finally { setSaving(false); }
  };

  return (
    <div className="card card-pad" style={{ marginBottom: 18 }}>
      <div className="section-title">Brief Profile</div>
      <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
        The particulars of the document's Brief Profile table. Name, constitution and address are
        the client record itself — edits here update the client everywhere.
      </div>
      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
        <div className="form-row">
          <label>Name of the Borrower *</label>
          <input value={f.name} onChange={set('name')} />
        </div>
        <div className="form-row">
          <label>Constitution <span className="faint">(free text — e.g. "Proprietorship concern")</span></label>
          <input list="op-constitutions" value={f.constitution} onChange={set('constitution')}
            placeholder="e.g. Proprietorship concern" />
          <datalist id="op-constitutions">
            {CONSTITUTIONS.map((c) => <option key={c} value={c} />)}
          </datalist>
        </div>
        <div className="form-row">
          <label>Date of Commencement</label>
          <input type="date" value={f.incorp_date} onChange={set('incorp_date')} />
        </div>
        <div className="form-row">
          <label>Existing Bankers</label>
          <input value={f.current_banker} onChange={set('current_banker')}
            placeholder="e.g. HDFC Bank, ICICI Bank" />
        </div>
      </div>
      <div className="form-row" style={{ marginBottom: 10 }}>
        <label>Registered Address</label>
        <textarea rows={2} value={f.address} onChange={set('address')} />
      </div>
      <div className="form-row" style={{ marginBottom: 10 }}>
        <label>Nature of Business (a short paragraph)</label>
        <textarea rows={3} value={f.business_nature} onChange={set('business_nature')}
          placeholder="e.g. Manufacturer and wholesaler of readymade garments, supplying 120+ retail outlets across Maharashtra…" />
      </div>
      <div className="form-row" style={{ marginBottom: 12 }}>
        <label>Bank Particulars — main operating account</label>
        <input value={f.operating_account} onChange={set('operating_account')}
          placeholder="e.g. Current A/c with HDFC Bank, Andheri (E) branch — CC limit ₹2.00 Cr" />
      </div>
      {showLoanReq && (
        <div className="form-row" style={{ marginBottom: 12 }}>
          <label>Loan Requirement (there's no case yet, so state it here)</label>
          <input value={f.loan_requirement} onChange={set('loan_requirement')}
            placeholder="e.g. Cash Credit of ₹100 Lacs proposed with HDFC Bank for working capital" />
        </div>
      )}
      <button className="btn btn-primary btn-sm" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save Brief Profile'}</button>
    </div>
  );
}

// ---------- Promoters / Proprietor (the sample's second particular) ----------
function PromotersCard({ clientId }: { clientId: number }) {
  const [promoters, setPromoters] = useState<any[] | null>(null);
  const load = () => api.get<any[]>(`/clients/${clientId}/promoters`).then(setPromoters);
  useEffect(() => { load(); }, [clientId]);
  if (!promoters) return null;
  return (
    <div className="card card-pad" style={{ marginBottom: 18 }}>
      <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
        Shown as <b>Promoters / Proprietor</b> on the document — "name (share% ownership)".
      </div>
      <PromoterEditor clientId={clientId} promoters={promoters as any} canEdit reload={load} />
    </div>
  );
}

// ---------- month-wise GST turnover (one FY edited at a time, Apr→Mar) ----------
function GstEditor({ clientId }: { clientId: number }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [editFy, setEditFy] = useState<string | null>(null); // the FY open in the editor; '' = new
  const [fyInput, setFyInput] = useState('');
  const [months, setMonths] = useState<string[]>(Array(12).fill(''));
  const [saving, setSaving] = useState(false);
  const { success, error, confirm } = useToast();

  const load = () => api.get<any[]>(`/clients/${clientId}/gst-turnover`).then(setRows);
  useEffect(() => { load(); }, [clientId]);
  if (!rows) return null;

  const fys = [...new Set(rows.map((r) => r.fy))].sort();
  const total = (fy: string) => rows.filter((r) => r.fy === fy && r.amount != null).reduce((s, r) => s + Number(r.amount), 0);
  const filled = (fy: string) => rows.filter((r) => r.fy === fy && r.amount != null).length;

  const openEditor = (fy: string) => {
    setEditFy(fy); setFyInput(fy);
    const m = Array(12).fill('');
    for (const r of rows.filter((x) => x.fy === fy)) if (r.amount != null) m[r.fiscal_month - 1] = String(r.amount);
    setMonths(m);
  };

  const save = async () => {
    const fy = fyInput.trim();
    if (!fy) { error('Enter the financial year, e.g. 2024-25'); return; }
    setSaving(true);
    try {
      for (let i = 0; i < 12; i++) {
        const had = rows.some((r) => r.fy === fy && r.fiscal_month === i + 1);
        if (months[i] === '' && !had) continue; // nothing entered, nothing stored
        await api.post(`/clients/${clientId}/gst-turnover`, { fy, fiscal_month: i + 1, amount: num(months[i]) });
      }
      await load();
      setEditFy(null);
      success(`GST turnover for FY ${fy} saved`);
    } catch (e: any) { error(e.message); }
    finally { setSaving(false); }
  };

  const removeFy = async (fy: string) => {
    if (!await confirm({ message: `Remove all GST turnover entries for FY ${fy}?`, confirmLabel: 'Remove', danger: true })) return;
    try {
      for (const r of rows.filter((x) => x.fy === fy)) await api.del(`/gst-turnover/${r.id}`);
      await load();
      success(`FY ${fy} removed`);
    } catch (e: any) { error(e.message); }
  };

  return (
    <div className="card card-pad" style={{ marginBottom: 18 }}>
      <div className="flex-between" style={{ marginBottom: 6 }}>
        <div className="section-title" style={{ margin: 0 }}>GST Turnover (GSTR-3B, month-wise)</div>
        {editFy === null && <button className="btn btn-sm" onClick={() => { setEditFy(''); setFyInput(''); setMonths(Array(12).fill('')); }}>+ Add FY</button>}
      </div>
      <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
        Monthly turnover as filed in GSTR-3B. The document prints the two most recent FYs side by side; blank months print as “Nil”.
      </div>

      {fys.length === 0 && editFy === null && (
        <div className="faint" style={{ fontSize: 12.5 }}>No GST turnover captured yet.</div>
      )}

      {fys.length > 0 && (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>FY</th><th className="num">Months filled</th><th className="num">Total</th><th></th></tr></thead>
            <tbody>
              {fys.map((fy) => (
                <tr key={fy}>
                  <td style={{ fontWeight: 600 }}>{fy}</td>
                  <td className="num">{filled(fy)} / 12</td>
                  <td className="num">{fmt(total(fy))}</td>
                  <td className="right nowrap">
                    <button className="btn btn-sm" onClick={() => openEditor(fy)}>Edit</button>{' '}
                    <button className="icon-btn" title="Remove this FY" onClick={() => removeFy(fy)}>🗑</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editFy !== null && (
        <div style={{ marginTop: 14, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
          <div className="form-row" style={{ maxWidth: 200, marginBottom: 10 }}>
            <label>Financial Year *</label>
            <input value={fyInput} onChange={(e) => setFyInput(e.target.value)} placeholder="2024-25" disabled={editFy !== ''} />
          </div>
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))' }}>
            {FISCAL_MONTHS.map((m, i) => (
              <div className="form-row" key={m} style={{ marginBottom: 8 }}>
                <label>{m}</label>
                <input type="number" value={months[i]} onChange={(e) => setMonths((p) => p.map((v, j) => (j === i ? e.target.value : v)))} />
              </div>
            ))}
          </div>
          <div className="flex gap8" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <button className="btn btn-sm" onClick={() => setEditFy(null)}>Cancel</button>
            <button className="btn btn-sm btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save FY'}</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- a small generic add/edit/delete table used by the other four datasets ----------
type Field = {
  key: string; label: string;
  type: 'text' | 'number' | 'date' | 'select';
  options?: string[]; placeholder?: string; grow?: boolean;
  // id → label select (e.g. Person = a promoter): saves the numeric id, displays the label
  optionsKV?: { value: number; label: string }[];
};

// Grouped display (bureau card): rows are shown under one bold header per group value
// (person) instead of repeating it in a column — the groupBy field stays in the edit form.
type GroupBy = {
  key: string;                                      // the row field holding the group id
  options: { value: number; label: string }[];      // groups in display order (promoters)
  unassignedLabel: string;                          // group for rows with no / unknown id
  sortRows?: (a: any, b: any) => number;            // order within a group
  // A field that is the same for every row of a group (the bureau report date — all four
  // bureaus are pulled on one day): its column is hidden and it is set once in the group
  // header, writing to every row of that group. Still editable per row in the form.
  headerField?: { key: string; label: string };
  note?: (rows: any[]) => string | null;            // muted text after the group label
};

function EditableTable({ clientId, route, title, hint, fields, extraBody, filterRows, pctOfTop5, onEditStart, groupBy }: {
  clientId: number; route: string; title: string; hint?: string; fields: Field[];
  extraBody?: Record<string, any>; filterRows?: (r: any) => boolean;
  // key of the amount column to derive a read-only "% of Top 5" column from (never typed —
  // computed exactly like the generated document, so the totals always add to 100%)
  pctOfTop5?: string;
  onEditStart?: () => void; // e.g. refresh the promoter options right before editing
  groupBy?: GroupBy;
}) {
  const [all, setAll] = useState<any[] | null>(null);
  const [editing, setEditing] = useState<any | 'new' | null>(null);
  const [form, setForm] = useState<any>({});
  const [saving, setSaving] = useState(false);
  const { success, error, confirm } = useToast();

  const load = () => api.get<any[]>(`/clients/${clientId}/${route}`).then(setAll);
  useEffect(() => { load(); }, [clientId]);
  if (!all) return null;

  const rows = filterRows ? all.filter(filterRows) : all;

  // the top 5 by the amount column and their total — the basis of the derived % column
  const top5 = pctOfTop5
    ? [...rows].sort((a, b) => (Number(b[pctOfTop5]) || 0) - (Number(a[pctOfTop5]) || 0)).slice(0, 5)
    : [];
  const top5Total = top5.reduce((s, r) => s + (Number(r[pctOfTop5!]) || 0), 0);
  const top5Ids = new Set(top5.map((r) => r.id));
  const pctCell = (r: any) =>
    top5Ids.has(r.id) && top5Total > 0 && r[pctOfTop5!] != null
      ? `${((Number(r[pctOfTop5!]) / top5Total) * 100).toFixed(2)}%`
      : '—';

  const startEdit = (row: any | 'new', preset?: any) => {
    onEditStart?.();
    setEditing(row);
    setForm(row === 'new' ? { ...(preset || {}) } : { ...row });
  };

  const save = async () => {
    setSaving(true);
    try {
      const body: any = { ...extraBody };
      for (const f of fields) body[f.key] = f.type === 'number' || f.optionsKV ? num(form[f.key]) : (form[f.key] ?? null);
      if (editing === 'new') await api.post(`/clients/${clientId}/${route}`, body);
      else await api.patch(`/${route}/${editing.id}`, body);
      await load();
      setEditing(null);
      success(`${title} saved`);
    } catch (e: any) { error(e.message); }
    finally { setSaving(false); }
  };

  // write one value to every row of a group (the report date is shared by all four bureaus)
  const setGroupField = async (groupRows: any[], key: string, value: string) => {
    try {
      for (const r of groupRows) await api.patch(`/${route}/${r.id}`, { [key]: value || null });
      await load();
      success(value ? 'Report date updated' : 'Report date cleared');
    } catch (e: any) { error(e.message); }
  };

  const remove = async (row: any) => {
    if (!await confirm({ message: `Remove this ${title.toLowerCase()} entry?`, confirmLabel: 'Remove', danger: true })) return;
    try { await api.del(`/${route}/${row.id}`); await load(); success('Removed'); }
    catch (e: any) { error(e.message); }
  };

  const input = (f: Field) => {
    const v = form[f.key] ?? '';
    const set = (val: any) => setForm((p: any) => ({ ...p, [f.key]: val }));
    if (f.optionsKV) return (
      <select value={v} onChange={(e) => set(e.target.value)}>
        <option value="">—</option>
        {f.optionsKV.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
    if (f.type === 'select') return (
      <select value={v} onChange={(e) => set(e.target.value)}>
        <option value="">—</option>
        {f.options!.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
    return <input type={f.type} value={v} placeholder={f.placeholder} onChange={(e) => set(e.target.value)} />;
  };

  return (
    <div className="card card-pad" style={{ marginBottom: 18 }}>
      <div className="flex-between" style={{ marginBottom: 6 }}>
        <div className="section-title" style={{ margin: 0 }}>{title}</div>
        {/* always visible — editing a row must never be the only way to "add the next one"
            (that overwrote a bureau row once: user changed the fields and hit Save changes) */}
        <button className="btn btn-sm" onClick={() => startEdit('new')}>+ Add</button>
      </div>
      {hint && <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>{hint}</div>}

      {rows.length === 0 && editing === null && (
        <div className="faint" style={{ fontSize: 12.5 }}>Nothing recorded yet.</div>
      )}

      {rows.length > 0 && (() => {
        // the groupBy column (and any shared headerField) moves into the group headers;
        // everything else stays a column
        const visFields = groupBy
          ? fields.filter((f) => f.key !== groupBy.key && f.key !== groupBy.headerField?.key)
          : fields;
        const colCount = visFields.length + (pctOfTop5 ? 1 : 0) + 1;
        const rowTr = (r: any) => (
          <tr key={r.id}>
            {visFields.map((f) => (
              <td key={f.key} className={f.type === 'number' ? 'num' : ''}>
                {f.optionsKV
                  ? (f.optionsKV.find((o) => o.value === r[f.key])?.label || '—')
                  : f.type === 'number' ? fmt(r[f.key]) : (r[f.key] || '—')}
              </td>
            ))}
            {!!pctOfTop5 && <td className="num">{pctCell(r)}</td>}
            <td className="right nowrap">
              <button className={`btn btn-sm${editing !== null && editing !== 'new' && editing.id === r.id ? ' btn-primary' : ''}`}
                onClick={() => startEdit(r)}>
                {editing !== null && editing !== 'new' && editing.id === r.id ? 'Editing…' : 'Edit'}
              </button>{' '}
              <button className="icon-btn" title="Remove" onClick={() => remove(r)}>🗑</button>
            </td>
          </tr>
        );
        const sortG = (rs: any[]) => (groupBy?.sortRows ? [...rs].sort(groupBy.sortRows) : rs);
        const groups = groupBy ? [
          ...groupBy.options
            .map((o) => ({ value: o.value as number | null, label: o.label, rows: sortG(rows.filter((r) => r[groupBy.key] === o.value)) }))
            .filter((g) => g.rows.length),
          ...(() => {
            const un = rows.filter((r) => r[groupBy.key] == null || !groupBy.options.some((o) => o.value === r[groupBy.key]));
            return un.length ? [{ value: null as number | null, label: groupBy.unassignedLabel, rows: sortG(un) }] : [];
          })(),
        ] : null;
        return (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  {visFields.map((f) => <th key={f.key} className={f.type === 'number' ? 'num' : ''}>{f.label}</th>)}
                  {!!pctOfTop5 && <th className="num">% of Top 5</th>}
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {groups
                  ? groups.map((g, gi) => [
                      <tr key={`g${g.value ?? 'none'}`}>
                        <td colSpan={colCount} style={{
                          paddingTop: gi ? 18 : 8, paddingBottom: 4,
                          fontWeight: 700, borderBottom: '2px solid var(--border)',
                        }}>
                          {g.label}
                          {g.value != null && (
                            <button className="btn btn-sm" style={{ marginLeft: 10, fontWeight: 400 }}
                              title={`Add a bureau row for ${g.label}`}
                              onClick={() => startEdit('new', { [groupBy!.key]: g.value })}>+ Add</button>
                          )}
                          {groupBy!.headerField && (
                            <span style={{ marginLeft: 14, fontWeight: 400, fontSize: 12 }}>
                              <span className="muted">{groupBy!.headerField.label}</span>{' '}
                              <input type="date" style={{ width: 150 }}
                                title={`Applies to all ${g.rows.length} rows for ${g.label}`}
                                value={g.rows.map((r: any) => r[groupBy!.headerField!.key]).find(Boolean) || ''}
                                onChange={(e) => setGroupField(g.rows, groupBy!.headerField!.key, e.target.value)} />
                            </span>
                          )}
                          {groupBy!.note?.(g.rows) && (
                            <span className="muted" style={{ marginLeft: 12, fontWeight: 400, fontSize: 12 }}>
                              {groupBy!.note!(g.rows)}
                            </span>
                          )}
                        </td>
                      </tr>,
                      ...g.rows.map(rowTr),
                    ])
                  : rows.map(rowTr)}
              </tbody>
            </table>
          </div>
        );
      })()}

      {editing !== null && (
        <div style={{ marginTop: 12, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>
            {editing === 'new'
              ? '➕ New entry'
              : '✏️ Editing the selected row — saving changes it. Want another row instead? Use “+ Add” above.'}
          </div>
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))' }}>
            {fields.map((f) => (
              <div className="form-row" key={f.key} style={{ marginBottom: 8, ...(f.grow ? { gridColumn: 'span 2' } : {}) }}>
                <label>{f.label}</label>
                {input(f)}
              </div>
            ))}
          </div>
          <div className="flex gap8" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <button className="btn btn-sm" onClick={() => setEditing(null)}>Cancel</button>
            <button className="btn btn-sm btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : editing === 'new' ? 'Add' : 'Save changes'}</button>
          </div>
        </div>
      )}
    </div>
  );
}

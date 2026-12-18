import { useEffect, useState } from 'react';
import { api } from './api';
import { Client, CaseDetail, Connector, User } from './types';
import { AutofillPanel } from './Autofill';

const CONSTITUTIONS = ['Proprietorship', 'Partnership', 'LLP', 'Pvt Ltd', 'Ltd'];
const GST_STATUS = ['Regular', 'Composition', 'Not Registered'];
const ITR_STATUS = ['Filed', 'Pending', 'Under Scrutiny'];
const PRODUCTS = ['CC', 'OD', 'WCDL', 'LC', 'BG'];
const URGENCY = ['Standard', 'Priority', 'Critical'];
const SOURCES = ['Referral', 'Digital', 'DSA', 'Walk-in'];
const RISK = ['Low', 'Moderate', 'High'];
const FEE = ['Pending', 'Partial', 'Realized', 'Waived'];

// fields that must be sent as numbers (empty string -> null)
const CLIENT_NUMERIC = new Set(['vintage_years', 'turnover', 'ebitda', 'ebitda_margin', 'net_worth', 'current_ratio',
  'tol_tnw', 'dscr', 'wc_gap', 'mpbf', 'drawing_power', 'promoter_cibil', 'banking_vintage', 'existing_cc_od',
  'cc_od_utilization', 'existing_exposure']);
const CASE_NUMERIC = new Set(['amount_sought', 'fund_based', 'non_fund_based', 'sanctioned_amount', 'disbursed_amount',
  'rm_id', 'ca_id', 'credit_mgr_id', 'fee_amount', 'fee_received', 'connector_id']);

function coerce(form: Record<string, any>, numeric: Set<string>) {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(form)) {
    if (numeric.has(k)) out[k] = v === '' || v === null ? null : Number(v);
    else out[k] = v;
  }
  return out;
}

function Field({ label, children }: { label: string; children: any }) {
  return <div className="form-row" style={{ marginBottom: 12 }}><label>{label}</label>{children}</div>;
}

function Section({ title }: { title: string }) {
  return <div className="section-title" style={{ marginTop: 18, marginBottom: 8, borderTop: '1px solid var(--border)', paddingTop: 14 }}>{title}</div>;
}

// ---------------- Edit Client ----------------
export function EditClientModal({ client, onClose, onSaved }: { client: Client; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<any>({ ...client });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: string, v: any) => setF((p: any) => ({ ...p, [k]: v }));
  const T = (k: string, type = 'text') => <input type={type} value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} />;
  const S = (k: string, opts: string[]) => (
    <select value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)}>
      <option value="">—</option>{opts.map((o) => <option key={o}>{o}</option>)}
    </select>
  );

  const save = async () => {
    if (!f.name?.trim()) { setErr('Client name is required'); return; }
    setSaving(true); setErr('');
    try { await api.patch(`/clients/${client.id}`, coerce(f, CLIENT_NUMERIC)); onSaved(); }
    catch (e: any) { setErr(e.message); setSaving(false); }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 660 }}>
        <div className="modal-head"><h3>Edit Client — {client.name}</h3><button className="btn btn-sm" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}

          <AutofillPanel
            applicable={['name', 'constitution', 'pan', 'gstin', 'udyam', 'address']}
            onApply={(v: Record<string, string>) => setF((p: any) => ({
              ...p,
              name: v.name ?? p.name,
              constitution: v.constitution ?? p.constitution,
              pan: v.pan ?? p.pan,
              gstin: v.gstin ?? p.gstin,
              udyam: v.udyam ?? p.udyam,
              address: v.address ?? p.address,
            }))}
          />

          <div className="section-title">Profile</div>
          <Field label="Client / Entity Name *">{T('name')}</Field>
          <div className="form-grid">
            <Field label="Constitution">{S('constitution', CONSTITUTIONS)}</Field>
            <Field label="Industry">{T('industry')}</Field>
            <Field label="Business Vintage (years)">{T('vintage_years', 'number')}</Field>
            <Field label="PAN">{T('pan')}</Field>
            <Field label="GSTIN">{T('gstin')}</Field>
            <Field label="Udyam">{T('udyam')}</Field>
            <Field label="Contact Person">{T('contact_person')}</Field>
            <Field label="Mobile">{T('mobile')}</Field>
            <Field label="Email">{T('email', 'email')}</Field>
            <Field label="Address">{T('address')}</Field>
          </div>

          <Section title="Financials (₹)" />
          <div className="form-grid">
            <Field label="Annual Turnover">{T('turnover', 'number')}</Field>
            <Field label="EBITDA">{T('ebitda', 'number')}</Field>
            <Field label="EBITDA Margin (%)">{T('ebitda_margin', 'number')}</Field>
            <Field label="Net Worth (TNW)">{T('net_worth', 'number')}</Field>
            <Field label="Current Ratio">{T('current_ratio', 'number')}</Field>
            <Field label="TOL / TNW">{T('tol_tnw', 'number')}</Field>
            <Field label="DSCR">{T('dscr', 'number')}</Field>
            <Field label="Working Capital Gap">{T('wc_gap', 'number')}</Field>
            <Field label="MPBF">{T('mpbf', 'number')}</Field>
            <Field label="Drawing Power">{T('drawing_power', 'number')}</Field>
          </div>

          <Section title="Banking & Credit" />
          <div className="form-grid">
            <Field label="GST Status">{S('gst_status', GST_STATUS)}</Field>
            <Field label="ITR Status">{S('itr_status', ITR_STATUS)}</Field>
            <Field label="Credit Rating">{T('credit_rating')}</Field>
            <Field label="Commercial CIBIL (CMR)">{T('commercial_cibil')}</Field>
            <Field label="Promoter CIBIL">{T('promoter_cibil', 'number')}</Field>
            <Field label="Banking Vintage (years)">{T('banking_vintage', 'number')}</Field>
            <Field label="Existing CC/OD (₹)">{T('existing_cc_od', 'number')}</Field>
            <Field label="Utilization (%)">{T('cc_od_utilization', 'number')}</Field>
            <Field label="Current Banker">{T('current_banker')}</Field>
            <Field label="Existing Exposure (₹)">{T('existing_exposure', 'number')}</Field>
          </div>
          <Field label="Security Available">{T('security_available')}</Field>
          <Field label="Collateral Details">
            <textarea rows={2} value={f.collateral_details ?? ''} onChange={(e) => set('collateral_details', e.target.value)} />
          </Field>

          <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save Changes'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------- Edit Case ----------------
export function EditCaseModal({ c, users, onClose, onSaved }: { c: CaseDetail; users: User[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<any>({
    product: c.product, amount_sought: c.amount_sought, fund_based: c.fund_based, non_fund_based: c.non_fund_based,
    purpose: c.purpose, urgency: c.urgency, source: c.source, bank: c.bank ?? '', risk_grade: c.risk_grade ?? '',
    rm_id: c.rm_id ?? '', ca_id: c.ca_id ?? '', credit_mgr_id: (c as any).credit_mgr_id ?? '',
    sanctioned_amount: c.sanctioned_amount ?? '', sanction_date: (c as any).sanction_date?.slice(0, 10) ?? '',
    disbursed_amount: c.disbursed_amount ?? '', disbursed_date: (c as any).disbursed_date?.slice(0, 10) ?? '',
    fee_status: c.fee_status ?? '', next_action: c.next_action ?? '', remarks: c.remarks ?? '',
    fee_amount: (c as any).fee_amount ?? '', fee_received: (c as any).fee_received ?? '',
    connector_id: (c as any).connector_id ?? '',
  });
  // Code and name are two views of one connector — either select writes the same id.
  const [connectors, setConnectors] = useState<Connector[]>([]);
  useEffect(() => {
    api.get<Connector[]>('/connectors').then((list) => {
      // The picker lists ACTIVE connectors only. If this case carries one that has since
      // been deactivated, keep it selectable so the form shows it instead of a blank.
      const cur = (c as any).connector_id;
      if (cur && !list.some((x) => x.id === cur) && (c as any).connector_code) {
        list = [...list, { id: cur, code: (c as any).connector_code, name: `${(c as any).connector_name} (inactive)` }];
      }
      setConnectors(list);
    }).catch(() => setConnectors([]));
  }, []);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: string, v: any) => setF((p: any) => ({ ...p, [k]: v }));
  const T = (k: string, type = 'text') => <input type={type} value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} />;
  const S = (k: string, opts: string[]) => (
    <select value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)}>
      <option value="">—</option>{opts.map((o) => <option key={o}>{o}</option>)}
    </select>
  );
  const U = (k: string, role: string) => (
    <select value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)}>
      <option value="">— Unassigned —</option>
      {users.filter((u) => (u.roles || []).includes(role)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
    </select>
  );

  const save = async () => {
    setSaving(true); setErr('');
    try { await api.patch(`/cases/${c.id}`, coerce(f, CASE_NUMERIC)); onSaved(); }
    catch (e: any) { setErr(e.message); setSaving(false); }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 620 }}>
        <div className="modal-head"><h3>Edit Case — {c.code}</h3><button className="btn btn-sm" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}

          <div className="section-title">Facility</div>
          <div className="form-grid">
            <Field label="Product">{S('product', PRODUCTS)}</Field>
            <Field label="Loan Amount (₹)">{T('amount_sought', 'number')}</Field>
            <Field label="Fund-based (₹)">{T('fund_based', 'number')}</Field>
            <Field label="Non-fund-based (₹)">{T('non_fund_based', 'number')}</Field>
            <Field label="Urgency">{S('urgency', URGENCY)}</Field>
            <Field label="Lead Source">{S('source', SOURCES)}</Field>
            <Field label="Target Bank">{T('bank')}</Field>
            <Field label="Risk Grade">{S('risk_grade', RISK)}</Field>
          </div>
          <Field label="Purpose">{T('purpose')}</Field>
          <div className="form-grid">
            <Field label="Connector Code">
              <select value={f.connector_id ?? ''} onChange={(e) => set('connector_id', e.target.value)}>
                <option value="">—</option>
                {connectors.map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}
              </select>
            </Field>
            <Field label="Connector Name">
              <select value={f.connector_id ?? ''} onChange={(e) => set('connector_id', e.target.value)}>
                <option value="">—</option>
                {[...connectors].sort((a, b) => a.name.localeCompare(b.name)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </Field>
          </div>

          <Section title="Assignment" />
          <div className="form-grid">
            <Field label="Relationship Manager">{U('rm_id', 'RM')}</Field>
            <Field label="Chartered Accountant">{U('ca_id', 'CA')}</Field>
          </div>
          <Field label="Credit Manager">{U('credit_mgr_id', 'CreditManager')}</Field>

          <Section title="Sanction & Disbursement" />
          <div className="form-grid">
            <Field label="Sanctioned Amount (₹)">{T('sanctioned_amount', 'number')}</Field>
            <Field label="Sanction Date">{T('sanction_date', 'date')}</Field>
            <Field label="Disbursed Amount (₹)">{T('disbursed_amount', 'number')}</Field>
            <Field label="Disbursed Date">{T('disbursed_date', 'date')}</Field>
          </div>
          <Section title="Professional Fee (₹)" />
          <div className="form-grid">
            <Field label="Fee Agreed">{T('fee_amount', 'number')}</Field>
            <Field label="Fee Received">{T('fee_received', 'number')}</Field>
          </div>
          <Field label="Fee Status">{S('fee_status', FEE)}</Field>

          <Section title="Notes" />
          <Field label="Next Action">{T('next_action')}</Field>
          <Field label="Remarks">
            <textarea rows={2} value={f.remarks ?? ''} onChange={(e) => set('remarks', e.target.value)} />
          </Field>

          <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save Changes'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

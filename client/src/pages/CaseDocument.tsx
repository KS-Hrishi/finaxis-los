import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, inr, fmtDate, downloadCSV } from '../api';
import { Spinner } from '../components';

// Generated documents: Credit Note, CMA Data, Project Report.
// Rendered as print-ready HTML — "Print / Save as PDF" produces the deliverable.
// Every number comes from stored data; nothing is estimated or invented.

const TITLES: Record<string, string> = {
  'credit-note': 'Credit Note',
  cma: 'CMA Data',
  'project-report': 'Project Report',
  'document-register': 'Document Register',
  'pendency-register': 'Pendency Register',
};

// pendency status → printable label
const PEND_LABEL: Record<string, string> = { open: 'Awaiting docs', submitted: 'Submitted', accepted: 'Accepted', rejected: 'Rejected' };
const pendLabel = (s: string) => PEND_LABEL[s] || s;

const n = (v: any) => (v == null ? '—' : Number(v).toLocaleString('en-IN'));

// human-readable file size + a document's collection status (used by the Document Register)
const fmtSize = (b: any) => {
  const x = Number(b) || 0;
  if (x < 1024) return `${x} B`;
  if (x < 1048576) return `${Math.round(x / 1024)} KB`;
  return `${(x / 1048576).toFixed(1)} MB`;
};
const regStatus = (d: any) =>
  d.files.length > 0 ? 'Collected' : (d.status && d.status !== 'pending' ? d.status[0].toUpperCase() + d.status.slice(1) : 'Pending');

export default function CaseDocument() {
  const { id, type = 'credit-note' } = useParams();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    setD(null); setErr('');
    api.get<any>(`/cases/${id}/document/${type}`).then(setD).catch((e) => setErr(e.message));
  }, [id, type]);

  if (err) return <div className="empty">{err}</div>;
  if (!d) return <Spinner />;

  const c = d.case;
  const cl = c.client;
  const years = d.cma.years as any[];
  const a = d.cma.assessment;

  const exportCsv = () => {
    if (!years.length) return;
    downloadCSV(years, `${cl.name.replace(/\W+/g, '-')}-cma-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  const exportRegisterCsv = () => {
    const rows = (c.documents as any[]).flatMap((doc: any) => {
      const base = { document: doc.doc_type, requirement: doc.mandatory ? 'Mandatory' : 'Optional', status: regStatus(doc) };
      if (!doc.files.length) return [{ ...base, file: '', size_kb: '', uploaded_on: '', uploaded_by: '' }];
      return doc.files.map((f: any) => ({ ...base, file: f.file_name, size_kb: Math.round((f.file_size || 0) / 1024), uploaded_on: f.uploaded_at ? fmtDate(f.uploaded_at) : '', uploaded_by: f.uploaded_by_name || '' }));
    });
    downloadCSV(rows, `${cl.name.replace(/\W+/g, '-')}-documents-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  const exportPendencyCsv = () => {
    const rows = ((d.pendencies || []) as any[]).flatMap((pe: any) => {
      const base = { pendency: pe.title, partner: pe.partner_name, status: pendLabel(pe.status), raised_on: pe.raised_at ? fmtDate(pe.raised_at) : '', reject_reason: pe.reject_reason || '' };
      if (!pe.files.length) return [{ ...base, file: '', size_kb: '', uploaded_on: '', uploaded_by: '' }];
      return pe.files.map((f: any) => ({ ...base, file: f.file_name, size_kb: Math.round((f.file_size || 0) / 1024), uploaded_on: f.uploaded_at ? fmtDate(f.uploaded_at) : '', uploaded_by: f.uploaded_by_name || '' }));
    });
    downloadCSV(rows, `${cl.name.replace(/\W+/g, '-')}-pendencies-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  return (
    <div className="print-page">
      <div className="no-print flex gap8 wrap" style={{ marginBottom: 16 }}>
        <Link to={`/cases/${c.id}`} className="btn btn-sm">← Back to case</Link>
        {Object.entries(TITLES).map(([k, label]) => (
          <Link key={k} to={`/cases/${c.id}/document/${k}`} className={`btn btn-sm ${type === k ? 'btn-primary' : ''}`}>{label}</Link>
        ))}
        <div style={{ flex: 1 }} />
        {type === 'cma' && years.length > 0 && <button className="btn btn-sm" onClick={exportCsv}>⬇ CSV</button>}
        {type === 'document-register' && <button className="btn btn-sm" onClick={exportRegisterCsv}>⬇ CSV</button>}
        {type === 'pendency-register' && <button className="btn btn-sm" onClick={exportPendencyCsv}>⬇ CSV</button>}
        <button className="btn btn-sm btn-primary" onClick={() => window.print()}>🖨 Print / Save as PDF</button>
      </div>

      {type !== 'document-register' && type !== 'pendency-register' && !d.has_financials && (
        <div className="no-print" style={{ background: 'var(--l-yellow-bg)', color: 'var(--l-yellow)', padding: 12, borderRadius: 8, fontSize: 13, marginBottom: 16, fontWeight: 500 }}>
          ⚠️ No yearly financials captured for this client, so the financial sections below are empty.
          Add them on the case Overview tab (Financials by Year) — a CMA needs at least 2 actual years plus a projection.
        </div>
      )}

      {/* letterhead */}
      <div className="pr-head">
        <img src="/favicon.png" alt="FinAxis" className="pr-logo" />
        <div style={{ flex: 1 }}>
          <div className="pr-title">{TITLES[type]}</div>
          <div className="pr-sub">FinAxis Wealth &amp; Finance · Generated {fmtDate(d.generated_at)} by {d.generated_by}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="pr-code">{c.code}</div>
          <div className="pr-sub">{c.risk_grade} risk</div>
        </div>
      </div>

      <div className="pr-client">
        <div>
          <div className="pr-cname">{cl.name}</div>
          <div className="pr-sub">{cl.constitution} · {cl.industry} · {cl.vintage_years} yrs vintage</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="pr-cname">{inr(c.amount_sought)}</div>
          <div className="pr-sub">{c.product} · {c.purpose}</div>
        </div>
      </div>

      {type === 'credit-note' && <CreditNote c={c} cl={cl} years={years} a={a} />}
      {type === 'cma' && <Cma years={years} a={a} />}
      {type === 'project-report' && <ProjectReport c={c} cl={cl} years={years} a={a} />}
      {type === 'document-register' && <DocumentRegister c={c} />}
      {type === 'pendency-register' && <PendencyRegister pendencies={d.pendencies || []} />}

      <div className="pr-foot">
        Prepared by FinAxis Wealth &amp; Finance · Confidential — for internal and lender use only · {c.code}
        <br />Figures are as captured in the case file and must be verified against source documents before submission.
      </div>
    </div>
  );
}

const Row = ({ k, v }: { k: string; v: any }) => (
  <div className="pr-row"><span className="pr-k">{k}</span><span className="pr-v">{v ?? '—'}</span></div>
);

// ---------------- Document Register ----------------
// A printable index of every checklist item and its uploaded files, so the team
// can track on paper how many documents have been collected.
function DocumentRegister({ c }: any) {
  const docs: any[] = c.documents || [];
  const items = docs.length;
  const collected = docs.filter((d) => d.status !== 'pending' || d.files.length > 0).length;
  const totalFiles = docs.reduce((a, d) => a + d.files.length, 0);
  const totalBytes = docs.reduce((a, d) => a + d.files.reduce((s: number, f: any) => s + (f.file_size || 0), 0), 0);
  const pct = items ? Math.round((collected / items) * 100) : 0;

  return (
    <>
      <section className="pr-full">
        <h4>Summary</h4>
        <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap', fontSize: 13 }}>
          <div><b>{items}</b> checklist items</div>
          <div><b>{collected}</b> collected ({pct}%)</div>
          <div><b>{totalFiles}</b> file{totalFiles === 1 ? '' : 's'} attached</div>
          <div><b>{fmtSize(totalBytes)}</b> total size</div>
        </div>
      </section>

      <section className="pr-full">
        <h4>Documents &amp; Attachments</h4>
        <table className="pr-table">
          <thead>
            <tr>
              <th style={{ width: 24 }}>#</th>
              <th>Document (checklist item)</th>
              <th style={{ width: 80 }}>Requirement</th>
              <th style={{ width: 70 }}>Status</th>
              <th>Attachment</th>
              <th className="right" style={{ width: 58 }}>Size</th>
              <th style={{ width: 140 }}>Uploaded</th>
            </tr>
          </thead>
          <tbody>
            {docs.flatMap((doc, i) => {
              const req = doc.mandatory ? 'Mandatory' : 'Optional';
              const status = regStatus(doc);
              if (!doc.files.length) {
                return [(
                  <tr key={`d${doc.id}`}>
                    <td>{i + 1}</td>
                    <td>{doc.doc_type}</td>
                    <td>{req}</td>
                    <td>{status}</td>
                    <td colSpan={3} className="muted">— no file attached —</td>
                  </tr>
                )];
              }
              return doc.files.map((f: any, j: number) => (
                <tr key={`f${f.id}`}>
                  <td>{j === 0 ? i + 1 : ''}</td>
                  <td>{j === 0 ? doc.doc_type : ''}</td>
                  <td>{j === 0 ? req : ''}</td>
                  <td>{j === 0 ? status : ''}</td>
                  <td>{f.file_name}</td>
                  <td className="right">{fmtSize(f.file_size)}</td>
                  <td>{f.uploaded_at ? fmtDate(f.uploaded_at) : '—'}{f.uploaded_by_name ? ` · ${f.uploaded_by_name}` : ''}</td>
                </tr>
              ));
            })}
            {items === 0 && <tr><td colSpan={7} className="muted">No documents on this case&rsquo;s checklist.</td></tr>}
          </tbody>
        </table>
      </section>

      <section className="pr-full" style={{ marginTop: 30 }}>
        <div style={{ display: 'flex', gap: 40, fontSize: 12.5, marginTop: 34 }}>
          <div style={{ flex: 1, borderTop: '1px solid #333', paddingTop: 4 }}>Received by (name &amp; signature)</div>
          <div style={{ flex: 1, borderTop: '1px solid #333', paddingTop: 4 }}>Verified by (name &amp; signature)</div>
          <div style={{ flex: '0 0 150px', borderTop: '1px solid #333', paddingTop: 4 }}>Date</div>
        </div>
      </section>
    </>
  );
}

// ---------------- Pendency Register ----------------
// A printable index of every document pendency raised by a partner and the files
// uploaded against it — a paper trail of the partner document exchange.
function PendencyRegister({ pendencies }: { pendencies: any[] }) {
  const total = pendencies.length;
  const by = (s: string) => pendencies.filter((p) => p.status === s).length;
  const totalFiles = pendencies.reduce((a, p) => a + p.files.length, 0);
  const totalBytes = pendencies.reduce((a, p) => a + p.files.reduce((s: number, f: any) => s + (f.file_size || 0), 0), 0);

  return (
    <>
      <section className="pr-full">
        <h4>Summary</h4>
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', fontSize: 13 }}>
          <div><b>{total}</b> pendencies</div>
          <div><b>{by('open')}</b> awaiting</div>
          <div><b>{by('submitted')}</b> submitted</div>
          <div><b>{by('accepted')}</b> accepted</div>
          <div><b>{by('rejected')}</b> rejected</div>
          <div><b>{totalFiles}</b> file{totalFiles === 1 ? '' : 's'} · <b>{fmtSize(totalBytes)}</b></div>
        </div>
      </section>

      <section className="pr-full">
        <h4>Document Pendencies &amp; Attachments</h4>
        <table className="pr-table">
          <thead>
            <tr>
              <th style={{ width: 24 }}>#</th>
              <th>Pendency</th>
              <th style={{ width: 128 }}>Partner</th>
              <th style={{ width: 76 }}>Status</th>
              <th>Attachment</th>
              <th className="right" style={{ width: 56 }}>Size</th>
              <th style={{ width: 128 }}>Uploaded</th>
            </tr>
          </thead>
          <tbody>
            {pendencies.flatMap((p, i) => {
              const cell = (
                <>
                  <div style={{ fontWeight: 600 }}>{p.title}</div>
                  {p.description && <div style={{ fontSize: 10.5, color: '#555' }}>{p.description}</div>}
                  {p.status === 'rejected' && p.reject_reason && <div style={{ fontSize: 10.5, color: '#b00020' }}>Rejected: {p.reject_reason}</div>}
                </>
              );
              if (!p.files.length) {
                return [(
                  <tr key={`p${p.id}`}>
                    <td>{i + 1}</td>
                    <td>{cell}</td>
                    <td>{p.partner_name}</td>
                    <td>{pendLabel(p.status)}</td>
                    <td colSpan={3} className="muted">— no file uploaded yet —</td>
                  </tr>
                )];
              }
              return p.files.map((f: any, j: number) => (
                <tr key={`f${f.id}`}>
                  <td>{j === 0 ? i + 1 : ''}</td>
                  <td>{j === 0 ? cell : ''}</td>
                  <td>{j === 0 ? p.partner_name : ''}</td>
                  <td>{j === 0 ? pendLabel(p.status) : ''}</td>
                  <td>{f.file_name}</td>
                  <td className="right">{fmtSize(f.file_size)}</td>
                  <td>{f.uploaded_at ? fmtDate(f.uploaded_at) : '—'}{f.uploaded_by_name ? ` · ${f.uploaded_by_name}` : ''}</td>
                </tr>
              ));
            })}
            {total === 0 && <tr><td colSpan={7} className="muted">No pendencies raised on this case.</td></tr>}
          </tbody>
        </table>
      </section>

      <section className="pr-full" style={{ marginTop: 30 }}>
        <div style={{ display: 'flex', gap: 40, fontSize: 12.5, marginTop: 34 }}>
          <div style={{ flex: 1, borderTop: '1px solid #333', paddingTop: 4 }}>Handled by (name &amp; signature)</div>
          <div style={{ flex: 1, borderTop: '1px solid #333', paddingTop: 4 }}>Partner acknowledgement</div>
          <div style={{ flex: '0 0 150px', borderTop: '1px solid #333', paddingTop: 4 }}>Date</div>
        </div>
      </section>
    </>
  );
}

function YearTable({ years, rows, title }: { years: any[]; rows: [string, string][]; title: string }) {
  if (!years.length) return null;
  return (
    <section className="pr-full">
      <h4>{title}</h4>
      <table className="pr-table">
        <thead>
          <tr>
            <th>Particulars</th>
            {years.map((y) => <th key={y.fy} className="right">{y.fy}<br /><span style={{ fontWeight: 400, textTransform: 'none' }}>({y.kind})</span></th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(([key, label]) => (
            <tr key={key}>
              <td>{label}</td>
              {years.map((y) => <td key={y.fy} className="right">{y[key] == null ? '—' : n(y[key])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

// ---------------- Credit Note ----------------
function CreditNote({ c, cl, years, a }: any) {
  const latest = years[years.length - 1];
  const risks: string[] = [];
  if (cl.promoter_cibil && cl.promoter_cibil < 700) risks.push(`Promoter CIBIL of ${cl.promoter_cibil} is below the 700 comfort threshold.`);
  if (latest?.tol_tnw > 3) risks.push(`TOL/TNW of ${latest.tol_tnw} exceeds the usual 3.0 benchmark.`);
  if (latest?.current_ratio && latest.current_ratio < 1.33) risks.push(`Current ratio of ${latest.current_ratio} is below the 1.33 benchmark.`);
  if (cl.vintage_years < 3) risks.push(`Business vintage of ${cl.vintage_years} years is short.`);
  if (cl.gst_status !== 'Regular') risks.push(`GST status is "${cl.gst_status}".`);
  if (!risks.length) risks.push('No material risk flags identified from the captured financial and compliance data.');

  return (
    <>
      <section className="pr-full">
        <h4>1. Executive Summary</h4>
        <p className="pr-para">
          {cl.name} ({cl.constitution}) operates in the {cl.industry} sector with a business vintage of {cl.vintage_years} years.
          The client has requested a {c.product} facility of {inr(c.amount_sought)} for {String(c.purpose || '').toLowerCase()}.
          {latest && <> Latest reported net sales stand at {n(latest.net_sales)} with an EBITDA of {n(latest.ebitda)} ({latest.ebitda_margin}% margin).</>}
          {c.bank && <> The proposal is being placed with {c.bank}.</>}
        </p>
      </section>

      <div className="pr-grid">
        <section>
          <h4>2. Facility Sought</h4>
          <Row k="Product" v={c.product} />
          <Row k="Total limit" v={inr(c.amount_sought)} />
          <Row k="Fund-based" v={inr(c.fund_based)} />
          <Row k="Non-fund-based" v={inr(c.non_fund_based)} />
          <Row k="Purpose" v={c.purpose} />
          <Row k="Proposed bank" v={c.bank} />
          {a && <Row k="MPBF (Method II)" v={n(a.mpbf_method_2)} />}
        </section>
        <section>
          <h4>3. Security &amp; Collateral</h4>
          <Row k="Primary security" v={cl.security_available} />
          <Row k="Collateral" v={cl.collateral_details} />
          {a && <Row k="Drawing power" v={n(a.drawing_power)} />}
          <Row k="Existing exposure" v={inr(cl.existing_exposure)} />
          <Row k="Existing CC/OD" v={inr(cl.existing_cc_od)} />
        </section>
      </div>

      <YearTable years={years} title="4. Financial Highlights" rows={[
        ['net_sales', 'Net Sales'], ['ebitda', 'EBITDA'], ['ebitda_margin', 'EBITDA Margin (%)'],
        ['pat', 'PAT'], ['net_worth', 'Net Worth'], ['current_ratio', 'Current Ratio'],
        ['tol_tnw', 'TOL / TNW'], ['dscr', 'DSCR'],
      ]} />

      <div className="pr-grid">
        <section>
          <h4>5. Promoters</h4>
          {c.promoters.map((p: any) => (
            <Row key={p.id} k={p.name} v={`${p.shareholding_pct ?? '—'}% · CIBIL ${p.cibil ?? '—'}${p.guarantor ? ' · Guarantor' : ''}`} />
          ))}
          {!c.promoters.length && <div className="faint" style={{ fontSize: 11.5 }}>None recorded</div>}
        </section>
        <section>
          <h4>6. Banking &amp; Compliance</h4>
          <Row k="Current banker" v={cl.current_banker} />
          <Row k="Banking vintage" v={`${cl.banking_vintage} yrs`} />
          <Row k="Commercial CIBIL" v={cl.commercial_cibil} />
          <Row k="Promoter CIBIL" v={cl.promoter_cibil} />
          <Row k="GST status" v={cl.gst_status} />
          <Row k="ITR status" v={cl.itr_status} />
        </section>
      </div>

      <section className="pr-full">
        <h4>7. Risk Factors &amp; Mitigants</h4>
        <ul className="pr-list">{risks.map((r, i) => <li key={i}>{r}</li>)}</ul>
      </section>

      <section className="pr-full">
        <h4>8. Recommendation</h4>
        <p className="pr-para">
          Based on the financial position captured above, a {c.product} facility of {inr(c.amount_sought)} is recommended
          for consideration{c.bank ? ` by ${c.bank}` : ''}, secured by {String(cl.security_available || 'the security detailed above').toLowerCase()}.
          {a && <> The assessed MPBF under Method II is {n(a.mpbf_method_2)} against a working capital gap of {n(a.working_capital_gap)}.</>}
          {' '}Internal risk grade: <b>{c.risk_grade}</b>.
        </p>
        <div className="pr-sign">
          <div><div className="pr-sign-line" />Prepared by — {c.ca_name || 'Credit Analyst'}</div>
          <div><div className="pr-sign-line" />Reviewed by — {c.credit_mgr_name || 'Credit Manager'}</div>
        </div>
      </section>
    </>
  );
}

// ---------------- CMA ----------------
function Cma({ years, a }: any) {
  if (!years.length) return <div className="empty">No financial years captured.</div>;
  return (
    <>
      <YearTable years={years} title="Form II — Operating Statement" rows={[
        ['net_sales', 'Net Sales'], ['other_income', 'Other Income'], ['total_income', 'Total Income'],
        ['cogs', 'Cost of Goods Sold'], ['operating_expenses', 'Operating Expenses'],
        ['ebitda', 'EBITDA'], ['depreciation', 'Depreciation'], ['interest', 'Interest'],
        ['pbt', 'Profit Before Tax'], ['tax', 'Tax'], ['pat', 'Profit After Tax'],
      ]} />

      <YearTable years={years} title="Form III — Analysis of Balance Sheet" rows={[
        ['inventory', 'Inventory'], ['receivables', 'Receivables'], ['cash_bank', 'Cash & Bank'],
        ['other_current_assets', 'Other Current Assets'], ['total_current_assets', 'Total Current Assets'],
        ['creditors', 'Creditors'], ['bank_borrowings', 'Bank Borrowings'],
        ['other_current_liabilities_raw', 'Other Current Liabilities'],
        ['total_current_liabilities', 'Total Current Liabilities'],
        ['net_worth', 'Net Worth'], ['term_liabilities', 'Term Liabilities'],
        ['fixed_assets', 'Fixed Assets'], ['other_non_current_assets', 'Other Non-current Assets'],
      ]} />

      <YearTable years={years} title="Form IV — Comparative Statement of Current Assets & Liabilities" rows={[
        ['total_current_assets', 'Total Current Assets (TCA)'],
        ['other_current_liabilities', 'Other Current Liabilities (excl. bank borrowings)'],
        ['working_capital_gap', 'Working Capital Gap'],
        ['net_working_capital', 'Net Working Capital'],
        ['inventory_days', 'Inventory (days)'], ['receivable_days', 'Receivables (days)'],
        ['creditor_days', 'Creditors (days)'],
      ]} />

      <YearTable years={years} title="Form V — Maximum Permissible Bank Finance" rows={[
        ['working_capital_gap', 'Working Capital Gap'],
        ['mpbf_method_1', 'MPBF — Method I (75% of gap)'],
        ['mpbf_method_2', 'MPBF — Method II (75% TCA − OCL)'],
        ['drawing_power', 'Drawing Power'],
        ['bank_borrowings', 'Existing Bank Borrowings'],
      ]} />

      <YearTable years={years} title="Form VI — Key Ratios" rows={[
        ['current_ratio', 'Current Ratio'], ['tol_tnw', 'TOL / TNW'], ['dscr', 'DSCR'],
        ['interest_coverage', 'Interest Coverage'], ['ebitda_margin', 'EBITDA Margin (%)'],
        ['pat_margin', 'PAT Margin (%)'], ['sales_growth_pct', 'Sales Growth (%)'],
      ]} />

      {a && (
        <section className="pr-full">
          <h4>Assessment Summary — {a.fy}</h4>
          <div className="pr-grid">
            <div>
              <Row k="Total Current Assets" v={n(a.total_current_assets)} />
              <Row k="Other Current Liabilities" v={n(a.other_current_liabilities)} />
              <Row k="Working Capital Gap" v={n(a.working_capital_gap)} />
              <Row k="Net Working Capital" v={n(a.net_working_capital)} />
            </div>
            <div>
              <Row k="MPBF — Method I" v={n(a.mpbf_method_1)} />
              <Row k="MPBF — Method II" v={n(a.mpbf_method_2)} />
              <Row k="Drawing Power" v={n(a.drawing_power)} />
              <Row k="Current Ratio" v={a.current_ratio} />
            </div>
          </div>
          <p className="pr-note">
            Computed on the Tandon Committee (Method II) framework, which banks generally apply for limits above ₹5 crore.
            Other current liabilities exclude existing bank borrowings. Drawing power assumes a 25% margin on
            stock and receivables net of creditors.
          </p>
        </section>
      )}
    </>
  );
}

// ---------------- Project Report ----------------
function ProjectReport({ c, cl, years, a }: any) {
  const latest = years[years.length - 1];
  const firstActual = years.find((y: any) => y.kind === 'actual');
  return (
    <>
      <section className="pr-full">
        <h4>1. Business Profile</h4>
        <p className="pr-para">
          {cl.name} is a {cl.constitution} engaged in the {cl.industry} sector, operating for {cl.vintage_years} years.
          The entity is registered under GST ({cl.gstin || 'GSTIN on record'}) with a {cl.gst_status} filing status,
          and banks primarily with {cl.current_banker || 'its existing banker'} over a relationship of {cl.banking_vintage} years.
        </p>
        <div className="pr-grid" style={{ marginTop: 8 }}>
          <div>
            <Row k="Constitution" v={cl.constitution} /><Row k="Industry" v={cl.industry} />
            <Row k="Vintage" v={`${cl.vintage_years} years`} /><Row k="PAN" v={cl.pan} />
            <Row k="GSTIN" v={cl.gstin} /><Row k="Udyam" v={cl.udyam} />
          </div>
          <div>
            <Row k="Registered address" v={cl.address} /><Row k="Contact" v={cl.contact_person} />
            <Row k="Mobile" v={cl.mobile} /><Row k="Credit rating" v={cl.credit_rating} />
            <Row k="Commercial CIBIL" v={cl.commercial_cibil} />
          </div>
        </div>
      </section>

      <section className="pr-full">
        <h4>2. Promoters &amp; Management</h4>
        <table className="pr-table">
          <thead><tr><th>Name</th><th>PAN</th><th className="right">Shareholding</th><th className="right">Net Worth</th><th className="right">CIBIL</th><th>Guarantor</th></tr></thead>
          <tbody>
            {c.promoters.map((p: any) => (
              <tr key={p.id}>
                <td>{p.name}</td><td>{p.pan || '—'}</td><td className="right">{p.shareholding_pct ?? '—'}%</td>
                <td className="right">{p.net_worth != null ? inr(p.net_worth) : '—'}</td>
                <td className="right">{p.cibil ?? '—'}</td><td>{p.guarantor ? 'Yes' : 'No'}</td>
              </tr>
            ))}
            {!c.promoters.length && <tr><td colSpan={6} className="faint">None recorded</td></tr>}
          </tbody>
        </table>
      </section>

      <YearTable years={years} title="3. Financial Performance & Projections" rows={[
        ['net_sales', 'Net Sales'], ['sales_growth_pct', 'Growth (%)'], ['ebitda', 'EBITDA'],
        ['ebitda_margin', 'EBITDA Margin (%)'], ['depreciation', 'Depreciation'], ['interest', 'Interest'],
        ['pbt', 'Profit Before Tax'], ['pat', 'Profit After Tax'], ['net_worth', 'Net Worth'],
      ]} />

      <section className="pr-full">
        <h4>4. Fund Requirement &amp; Justification</h4>
        <p className="pr-para">
          A {c.product} facility of {inr(c.amount_sought)} is sought for {String(c.purpose || 'working capital purposes').toLowerCase()}.
          {firstActual && latest && firstActual.fy !== latest.fy && (
            <> Net sales have moved from {n(firstActual.net_sales)} in {firstActual.fy} to {n(latest.net_sales)} in {latest.fy}.</>
          )}
          {a && (
            <> The projected working capital gap for {a.fy} is {n(a.working_capital_gap)}, against which the maximum permissible
            bank finance works out to {n(a.mpbf_method_2)} under Method II, with a computed drawing power of {n(a.drawing_power)}.</>
          )}
        </p>
      </section>

      <div className="pr-grid">
        <section>
          <h4>5. Security Offered</h4>
          <Row k="Primary security" v={cl.security_available} />
          <Row k="Collateral" v={cl.collateral_details} />
          <Row k="Existing exposure" v={inr(cl.existing_exposure)} />
        </section>
        <section>
          <h4>6. Key Indicators</h4>
          {latest && <>
            <Row k="Current Ratio" v={latest.current_ratio} />
            <Row k="TOL / TNW" v={latest.tol_tnw} />
            <Row k="DSCR" v={latest.dscr} />
            <Row k="Interest Coverage" v={latest.interest_coverage} />
          </>}
          <Row k="Internal risk grade" v={c.risk_grade} />
        </section>
      </div>

      <div className="pr-sign">
        <div><div className="pr-sign-line" />Prepared by — {c.ca_name || 'Chartered Accountant'}</div>
        <div><div className="pr-sign-line" />For {cl.name}</div>
      </div>
    </>
  );
}

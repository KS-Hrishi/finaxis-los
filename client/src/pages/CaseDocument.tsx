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
  'one-pager': 'One Pager',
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

export default function CaseDocument({ standalone = false }: { standalone?: boolean }) {
  // standalone = the client-scoped One Pager (no case): /clients/:id/document/one-pager
  const params = useParams();
  const id = params.id;
  const type = standalone ? 'one-pager' : params.type || 'credit-note';
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    setD(null); setErr('');
    const url = standalone ? `/clients/${id}/document/one-pager` : `/cases/${id}/document/${type}`;
    api.get<any>(url).then(setD).catch((e) => setErr(e.message));
  }, [id, type, standalone]);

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
        {standalone ? (
          <Link to={`/one-pager?client=${cl.id}`} className="btn btn-sm">← Back to One Pager tool</Link>
        ) : (
          <>
            <Link to={`/cases/${c.id}`} className="btn btn-sm">← Back to case</Link>
            {Object.entries(TITLES).map(([k, label]) => (
              <Link key={k} to={`/cases/${c.id}/document/${k}`} className={`btn btn-sm ${type === k ? 'btn-primary' : ''}`}>{label}</Link>
            ))}
          </>
        )}
        <div style={{ flex: 1 }} />
        {type === 'cma' && years.length > 0 && <button className="btn btn-sm" onClick={exportCsv}>⬇ CSV</button>}
        {type === 'document-register' && <button className="btn btn-sm" onClick={exportRegisterCsv}>⬇ CSV</button>}
        {type === 'pendency-register' && <button className="btn btn-sm" onClick={exportPendencyCsv}>⬇ CSV</button>}
        <button className="btn btn-sm btn-primary" onClick={() => window.print()}>🖨 Print / Save as PDF</button>
      </div>

      {type !== 'document-register' && type !== 'pendency-register' && !d.has_financials && (
        <div className="no-print" style={{ background: 'var(--l-yellow-bg)', color: 'var(--l-yellow)', padding: 12, borderRadius: 8, fontSize: 13, marginBottom: 16, fontWeight: 500 }}>
          ⚠️ No yearly financials captured for this client, so the financial sections below are empty.
          {standalone
            ? ' Add them under Financials by Year on the One Pager tool.'
            : ' Add them on the case Overview tab (Financials by Year) — a CMA needs at least 2 actual years plus a projection.'}
        </div>
      )}

      {/* letterhead */}
      <div className="pr-head">
        <img src="/favicon.png" alt="FinAxis" className="pr-logo" />
        <div style={{ flex: 1 }}>
          <div className="pr-title">{TITLES[type]}</div>
          <div className="pr-sub">FinAxis Wealth &amp; Finance · Generated {fmtDate(d.generated_at)} by {d.generated_by}</div>
        </div>
        {!standalone && (
          <div style={{ textAlign: 'right' }}>
            <div className="pr-code">{c.code}</div>
            <div className="pr-sub">{c.risk_grade} risk</div>
          </div>
        )}
      </div>

      <div className="pr-client">
        <div>
          <div className="pr-cname">{cl.name}</div>
          <div className="pr-sub">{[cl.constitution, cl.industry, cl.vintage_years ? `${cl.vintage_years} yrs vintage` : ''].filter(Boolean).join(' · ')}</div>
        </div>
        {!standalone && (
          <div style={{ textAlign: 'right' }}>
            <div className="pr-cname">{inr(c.amount_sought)}</div>
            <div className="pr-sub">{c.product} · {c.purpose}</div>
          </div>
        )}
      </div>

      {type === 'credit-note' && <CreditNote c={c} cl={cl} years={years} a={a} />}
      {type === 'cma' && <Cma years={years} a={a} />}
      {type === 'project-report' && <ProjectReport c={c} cl={cl} years={years} a={a} />}
      {type === 'document-register' && <DocumentRegister c={c} />}
      {type === 'pendency-register' && <PendencyRegister pendencies={d.pendencies || []} />}
      {type === 'one-pager' && <OnePager d={d} c={c} cl={cl} years={years} />}

      <div className="pr-foot">
        Prepared by FinAxis Wealth &amp; Finance · Confidential — for internal and lender use only{c.code ? ` · ${c.code}` : ''}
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
  // 'audited' counts as an actual year (it's an audited actual, not a forecast)
  const firstActual = years.find((y: any) => y.kind === 'actual' || y.kind === 'audited');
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

// ---------------- One Pager ----------------
// Lender-facing borrower brief (modelled on the firm's Word template): Brief Profile,
// Key Financial Profile, month-wise GST turnover, collateral, top-5 buyers/suppliers,
// existing loan obligations and the credit-bureau summary. Every figure is staff-entered
// on the case's "One Pager" tab or derived from stored data — nothing is estimated.

const FISCAL_MONTHS = ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'January', 'February', 'March'];
const BUREAUS = ['CIBIL', 'CRIF', 'Experian', 'Equifax'];

// a market value that may be a range: "low – high", a single figure, or —
const rangeVal = (low: any, high: any) => {
  if (low == null && high == null) return '—';
  if (low != null && high != null) return `${n(low)} – ${n(high)}`;
  return n(low ?? high);
};

const EmptyHint = ({ what }: { what: string }) => (
  <div className="no-print faint" style={{ fontSize: 11.5, marginTop: 4 }}>
    No {what} captured yet — add it on the 📄 One Pager data-entry screen (case tab or sidebar tool).
  </div>
);

function OnePager({ d, c, cl, years }: any) {
  const gst: any[] = d.gst_turnover || [];
  const collaterals: any[] = d.collaterals || [];
  const parties: any[] = d.trade_parties || [];
  const loans: any[] = d.loan_obligations || [];
  const bureaus: any[] = d.bureau_reports || [];

  // ----- Brief Profile derivations -----
  // "Mrs. Nisha Anupam Shukla (100% ownership), aged 56 years" — per the sample document
  const promoterLine = (c.promoters as any[])
    .map((p) => `${p.name}${p.shareholding_pct != null ? ` (${p.shareholding_pct}% ownership)` : ''}${p.age != null ? `, aged ${p.age} years` : ''}`)
    .join('; ');
  const loanBanks = [...new Set(loans.map((l) => l.bank).filter(Boolean))];
  const bankers = [...new Set([cl.current_banker, ...loanBanks].filter(Boolean))].join(', ');
  // Composed from the case; with no case (standalone One Pager) the client's own
  // loan_requirement text stands in.
  const loanReq = c.amount_sought != null || c.product
    ? [inr(c.amount_sought), c.product, c.bank ? `proposed with ${c.bank}` : '', c.purpose ? `for ${String(c.purpose).toLowerCase()}` : '']
        .filter(Boolean).join(' · ')
    : (cl.loan_requirement || '—');

  // ----- GST: two most recent FYs side by side, Apr→Mar -----
  const gstFys = [...new Set(gst.map((g) => g.fy))].sort().slice(-2);
  const gstAmt = (fy: string, m: number) => gst.find((g) => g.fy === fy && g.fiscal_month === m)?.amount;
  const gstTotal = (fy: string) => gst.filter((g) => g.fy === fy && g.amount != null).reduce((s, g) => s + Number(g.amount), 0);

  // ----- Top-5 buyers / suppliers by outstanding -----
  const top5 = (kind: string) => [...parties.filter((p) => p.kind === kind)]
    .sort((a, b) => (Number(b.outstanding) || 0) - (Number(a.outstanding) || 0)).slice(0, 5);
  const PartyTable = ({ kind, title }: { kind: string; title: string }) => {
    const rows = top5(kind);
    const total = rows.reduce((s, p) => s + (Number(p.outstanding) || 0), 0);
    const asOn = rows.map((p) => p.as_on).find(Boolean);
    return (
      <section>
        <h4>{title}{asOn ? ` (as on ${fmtDate(asOn)})` : ''}</h4>
        <table className="pr-table">
          <thead><tr><th style={{ width: 24 }}>#</th><th>Name</th><th className="right">Outstanding</th><th className="right" style={{ width: 80 }}>% of Top 5</th></tr></thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={p.id}>
                <td>{i + 1}</td><td>{p.name}</td>
                <td className="right">{n(p.outstanding)}</td>
                <td className="right">{total && p.outstanding != null ? `${((Number(p.outstanding) / total) * 100).toFixed(2)}%` : '—'}</td>
              </tr>
            ))}
            {rows.length > 0 && (
              <tr style={{ fontWeight: 600 }}><td /><td>Total</td><td className="right">{n(total)}</td><td className="right">100.00%</td></tr>
            )}
            {!rows.length && <tr><td colSpan={4} className="muted">— none recorded —</td></tr>}
          </tbody>
        </table>
        {!rows.length && <EmptyHint what={`${kind}s`} />}
      </section>
    );
  };

  // ----- Loan obligation totals -----
  const lTotal = (k: string) => loans.filter((l) => l[k] != null).reduce((s, l) => s + Number(l[k]), 0);

  // ----- Collateral totals (as a range when any high value is set) -----
  const colLow = collaterals.reduce((s, x) => s + (Number(x.value_low) || 0), 0);
  const colHigh = collaterals.reduce((s, x) => s + (Number(x.value_high ?? x.value_low) || 0), 0);

  // One bureau table per person (promoter), like the firm's template; rows not linked
  // to a person get their own unlabelled table.
  const promoterIds = new Set((c.promoters as any[]).map((p) => p.id));
  const unassignedBureaus = bureaus.filter((r) => r.promoter_id == null || !promoterIds.has(r.promoter_id));
  // report_date = when the bureau was pulled (what a lender judges); created_at = when it
  // was keyed in here. Both print under the person's name, never inside it.
  const BureauDates = ({ rows }: { rows: any[] }) => {
    const pulled = rows.map((r) => r.report_date).find(Boolean);
    const keyed = rows.map((r) => r.created_at).filter(Boolean).sort()[0];
    if (!pulled && !keyed) return null;
    return (
      <div className="muted" style={{ fontSize: 10.5, margin: '0 0 3px' }}>
        {[pulled && `Report as on ${fmtDate(pulled)}`, keyed && `Recorded ${fmtDate(keyed)}`].filter(Boolean).join(' · ')}
      </div>
    );
  };
  const BureauTable = ({ rows }: { rows: any[] }) => {
    const canon = BUREAUS.map((b) => rows.find((r) => String(r.bureau).toLowerCase() === b.toLowerCase()) || { bureau: b });
    const extras = rows.filter((r) => !BUREAUS.some((b) => b.toLowerCase() === String(r.bureau).toLowerCase()));
    return (
      <table className="pr-table" style={{ marginBottom: 8 }}>
        <thead>
          <tr><th style={{ width: 110 }}>Bureau</th><th className="right" style={{ width: 70 }}>Score</th><th>DPD &lt; 90 days</th><th>DPD &gt; 90 days</th><th>Remarks</th></tr>
        </thead>
        <tbody>
          {[...canon, ...extras].map((r: any, i) => (
            <tr key={r.id ?? `b${i}`}>
              <td>{r.bureau}</td><td className="right">{r.score ?? '—'}</td>
              <td>{r.dpd_lt_90 ?? '—'}</td><td>{r.dpd_gt_90 ?? '—'}</td><td>{r.remarks ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  return (
    <>
      <section className="pr-full">
        <h4>1. Brief Profile</h4>
        <table className="pr-table">
          <tbody>
            <tr><td style={{ width: 220, fontWeight: 600 }}>Name of the Borrower</td><td>{cl.name}</td></tr>
            <tr><td style={{ fontWeight: 600 }}>Promoters / Proprietor</td><td>{promoterLine || '—'}</td></tr>
            <tr><td style={{ fontWeight: 600 }}>Constitution</td><td>{cl.constitution || '—'}</td></tr>
            <tr><td style={{ fontWeight: 600 }}>Registered Address</td><td>{cl.address || '—'}</td></tr>
            <tr><td style={{ fontWeight: 600 }}>Date of Commencement</td><td>{cl.incorp_date ? fmtDate(cl.incorp_date) : (cl.vintage_years ? `In business ${cl.vintage_years} years` : '—')}</td></tr>
            <tr><td style={{ fontWeight: 600 }}>Nature of Business</td><td>{cl.business_nature || cl.industry || '—'}</td></tr>
            <tr><td style={{ fontWeight: 600 }}>Existing Bankers</td><td>{bankers || '—'}</td></tr>
            <tr><td style={{ fontWeight: 600 }}>Bank Particulars (operating account)</td><td>{cl.operating_account || '—'}</td></tr>
            <tr><td style={{ fontWeight: 600 }}>Loan Requirement</td><td>{loanReq}</td></tr>
          </tbody>
        </table>
      </section>

      <YearTable years={years} title="2. Key Financial Profile" rows={[
        ['net_sales', 'Sales'], ['sales_growth_pct', 'Sales Growth (%)'],
        ['pbt', 'Net Profit Before Tax'], ['pat', 'Profit After Tax'],
        ['depreciation', 'Depreciation'], ['interest', 'Interest'],
        ['inventory', 'Stock'], ['receivables', 'Sundry Debtors'], ['creditors', 'Sundry Creditors'],
      ]} />
      {!years.length && (
        <section className="pr-full">
          <h4>2. Key Financial Profile</h4>
          <div className="no-print faint" style={{ fontSize: 11.5, marginTop: 4 }}>
            No yearly financials captured yet — add them under <b>Financials by Year</b> on the 📄 One Pager data-entry screen (case tab or sidebar tool).
          </div>
        </section>
      )}

      <section className="pr-full">
        <h4>3. GST Turnover (GSTR-3B, month-wise)</h4>
        {gstFys.length > 0 ? (
          <table className="pr-table">
            <thead><tr><th>Month</th>{gstFys.map((fy) => <th key={fy} className="right">FY {fy}</th>)}</tr></thead>
            <tbody>
              {FISCAL_MONTHS.map((m, i) => (
                <tr key={m}>
                  <td>{m}</td>
                  {gstFys.map((fy) => {
                    const v = gstAmt(fy, i + 1);
                    return <td key={fy} className="right">{v == null ? 'Nil' : n(v)}</td>;
                  })}
                </tr>
              ))}
              <tr style={{ fontWeight: 600 }}><td>Total</td>{gstFys.map((fy) => <td key={fy} className="right">{n(gstTotal(fy))}</td>)}</tr>
            </tbody>
          </table>
        ) : (
          <>
            <div className="muted" style={{ fontSize: 12 }}>No month-wise GST turnover captured.</div>
            <EmptyHint what="GST turnover" />
          </>
        )}
      </section>

      <section className="pr-full">
        <h4>4. Collateral</h4>
        <table className="pr-table">
          <thead><tr><th style={{ width: 24 }}>#</th><th>Property Details</th><th style={{ width: 120 }}>Status</th><th className="right" style={{ width: 150 }}>Market Value</th></tr></thead>
          <tbody>
            {collaterals.map((x, i) => (
              <tr key={x.id}><td>{i + 1}</td><td>{x.property_details || '—'}</td><td>{x.status || '—'}</td><td className="right">{rangeVal(x.value_low, x.value_high)}</td></tr>
            ))}
            {collaterals.length > 0 && (
              <tr style={{ fontWeight: 600 }}><td /><td>Total</td><td /><td className="right">{colHigh > colLow ? `${n(colLow)} – ${n(colHigh)}` : n(colLow)}</td></tr>
            )}
            {!collaterals.length && <tr><td colSpan={4} className="muted">— none recorded —</td></tr>}
          </tbody>
        </table>
        {!collaterals.length && <EmptyHint what="collateral" />}
      </section>

      <div className="pr-grid">
        <PartyTable kind="buyer" title="5. Top 5 Buyers" />
        <PartyTable kind="supplier" title="6. Top 5 Suppliers" />
      </div>

      <section className="pr-full">
        <h4>7. Existing Loan Obligations</h4>
        <table className="pr-table">
          <thead>
            <tr>
              <th style={{ width: 24 }}>#</th><th>Bank / Lender</th><th style={{ width: 110 }}>Type of Loan</th>
              <th className="right" style={{ width: 95 }}>Loan Amount</th><th className="right" style={{ width: 95 }}>Outstanding Amt</th><th className="right" style={{ width: 85 }}>EMI</th>
              <th style={{ width: 90 }}>Start Date</th><th className="right" style={{ width: 110 }}>Collateral Value</th>
            </tr>
          </thead>
          <tbody>
            {loans.map((l, i) => (
              <tr key={l.id}>
                <td>{i + 1}</td><td>{l.bank || '—'}</td><td>{l.loan_type || '—'}</td>
                <td className="right">{n(l.amount)}</td><td className="right">{n(l.outstanding_amount)}</td><td className="right">{n(l.emi)}</td>
                <td>{l.start_date ? fmtDate(l.start_date) : '—'}</td><td className="right">{n(l.collateral_value)}</td>
              </tr>
            ))}
            {loans.length > 0 && (
              <tr style={{ fontWeight: 600 }}>
                <td /><td>Total</td><td />
                <td className="right">{n(lTotal('amount'))}</td><td className="right">{n(lTotal('outstanding_amount'))}</td><td className="right">{n(lTotal('emi'))}</td>
                <td /><td className="right">{n(lTotal('collateral_value'))}</td>
              </tr>
            )}
            {!loans.length && <tr><td colSpan={8} className="muted">— none recorded —</td></tr>}
          </tbody>
        </table>
        {!loans.length && <EmptyHint what="loan obligations" />}
      </section>

      <section className="pr-full">
        <h4>8. Credit Bureau Summary (CIBIL / CRIF / Experian / Equifax)</h4>
        {unassignedBureaus.length > 0 && (
          <>
            {(c.promoters as any[]).length > 0 && (
              <div className="muted" style={{ fontSize: 11.5, fontWeight: 600, margin: '4px 0 2px' }}>Not linked to a person</div>
            )}
            <BureauDates rows={unassignedBureaus} />
            <BureauTable rows={unassignedBureaus} />
          </>
        )}
        {(c.promoters as any[]).map((p: any) => {
          const mine = bureaus.filter((r) => r.promoter_id === p.id);
          return (
            <div key={p.id}>
              <div style={{ fontSize: 12, fontWeight: 700, margin: '6px 0 2px' }}>{p.name}</div>
              <BureauDates rows={mine} />
              <BureauTable rows={mine} />
            </div>
          );
        })}
        {!(c.promoters as any[]).length && !unassignedBureaus.length && <BureauTable rows={[]} />}
        {!bureaus.length && <EmptyHint what="bureau data" />}
      </section>
    </>
  );
}

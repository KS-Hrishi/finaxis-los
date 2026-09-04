import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, inr, fmtDate } from '../api';
import { CaseDetail as CD } from '../types';
import { Spinner } from '../components';

// A clean one-page case summary for printing / sharing as PDF.
// Browser chrome (sidebar, topbar, buttons) is hidden via @media print.
export default function CasePrint() {
  const { id } = useParams();
  const [c, setC] = useState<CD | null>(null);
  useEffect(() => { api.get<CD>(`/cases/${id}`).then(setC); }, [id]);
  if (!c) return <Spinner />;
  const cl = c.client;

  const Row = ({ k, v }: { k: string; v: any }) => (
    <div className="pr-row"><span className="pr-k">{k}</span><span className="pr-v">{v ?? '—'}</span></div>
  );

  const docsDone = c.documents.filter((d) => d.status !== 'pending').length;

  return (
    <div className="print-page">
      <div className="no-print flex gap8" style={{ marginBottom: 16 }}>
        <Link to={`/cases/${c.id}`} className="btn btn-sm">← Back to case</Link>
        <button className="btn btn-sm btn-primary" onClick={() => window.print()}>🖨 Print / Save as PDF</button>
        <span className="faint" style={{ fontSize: 12, alignSelf: 'center' }}>Tip: choose "Save as PDF" in the print dialog.</span>
      </div>

      <div className="pr-head">
        <img src="/favicon.png" alt="FinAxis" className="pr-logo" />
        <div style={{ flex: 1 }}>
          <div className="pr-title">Working Capital Loan — Case Summary</div>
          <div className="pr-sub">FinAxis Wealth &amp; Finance · Generated {fmtDate(new Date().toISOString())}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="pr-code">{c.code}</div>
          <div className="pr-sub">{c.risk_grade} risk · {c.urgency}</div>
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

      <div className="pr-status">
        <b>Stage {c.current_stage_seq}/39 — {c.stage_name}</b> ({c.phase}) · owner {c.owner_role} · {c.days_in_stage} days in stage
        {c.outcome ? ` · OUTCOME: ${c.outcome.toUpperCase()}` : ''}
      </div>

      <div className="pr-grid">
        <section>
          <h4>Client & Statutory</h4>
          <Row k="PAN" v={cl.pan} /><Row k="GSTIN" v={cl.gstin} /><Row k="Udyam" v={cl.udyam} />
          <Row k="Contact" v={cl.contact_person} /><Row k="Mobile" v={cl.mobile} /><Row k="Address" v={cl.address} />
          <Row k="GST Status" v={cl.gst_status} /><Row k="ITR Status" v={cl.itr_status} />
        </section>

        <section>
          <h4>Financials</h4>
          <Row k="Annual Turnover" v={inr(cl.turnover)} />
          <Row k="EBITDA" v={`${inr(cl.ebitda)} (${cl.ebitda_margin}%)`} />
          <Row k="Net Worth (TNW)" v={inr(cl.net_worth)} />
          <Row k="Current Ratio" v={cl.current_ratio} /><Row k="TOL / TNW" v={cl.tol_tnw} /><Row k="DSCR" v={cl.dscr} />
          <Row k="Working Capital Gap" v={inr(cl.wc_gap)} /><Row k="MPBF" v={inr(cl.mpbf)} /><Row k="Drawing Power" v={inr(cl.drawing_power)} />
        </section>

        <section>
          <h4>Banking & Credit</h4>
          <Row k="Current Banker" v={cl.current_banker} />
          <Row k="Banking Vintage" v={`${cl.banking_vintage} yrs`} />
          <Row k="Existing CC/OD" v={inr(cl.existing_cc_od)} />
          <Row k="Utilization" v={`${cl.cc_od_utilization}%`} />
          <Row k="Existing Exposure" v={inr(cl.existing_exposure)} />
          <Row k="Commercial CIBIL" v={cl.commercial_cibil} />
          <Row k="Promoter CIBIL" v={cl.promoter_cibil} />
          <Row k="Credit Rating" v={cl.credit_rating} />
        </section>

        <section>
          <h4>Facility & Security</h4>
          <Row k="Fund-based" v={inr(c.fund_based)} /><Row k="Non-fund" v={inr(c.non_fund_based)} />
          <Row k="Target Bank" v={c.bank} />
          <Row k="Sanctioned" v={inr(c.sanctioned_amount)} />
          <Row k="Disbursed" v={inr(c.disbursed_amount)} />
          <Row k="Security" v={cl.security_available} />
          <Row k="Collateral" v={cl.collateral_details} />
        </section>
      </div>

      <section className="pr-full">
        <h4>Promoters</h4>
        <table className="pr-table">
          <thead><tr><th>Name</th><th>PAN</th><th className="right">Share%</th><th className="right">Net Worth</th><th className="right">CIBIL</th><th>Guarantor</th></tr></thead>
          <tbody>
            {c.promoters.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td><td>{p.pan || '—'}</td><td className="right">{p.shareholding_pct ?? '—'}%</td>
                <td className="right">{p.net_worth != null ? inr(p.net_worth) : '—'}</td>
                <td className="right">{p.cibil ?? '—'}</td><td>{p.guarantor ? 'Yes' : 'No'}</td>
              </tr>
            ))}
            {c.promoters.length === 0 && <tr><td colSpan={6} className="faint">None recorded</td></tr>}
          </tbody>
        </table>
      </section>

      <div className="pr-grid">
        <section>
          <h4>Team & Progress</h4>
          <Row k="Relationship Manager" v={c.rm_name} />
          <Row k="Chartered Accountant" v={c.ca_name} />
          <Row k="Credit Manager" v={c.credit_mgr_name} />
          <Row k="Documents" v={`${docsDone}/${c.documents.length} collected (${c.doc_progress}%)`} />
          <Row k="Open queries" v={c.queries.filter((q) => q.status !== 'resolved').length} />
          <Row k="Case age" v={`${c.age_days} days`} />
        </section>
        <section>
          <h4>Commercials</h4>
          <Row k="Fee agreed" v={inr((c as any).fee_amount)} />
          <Row k="Fee received" v={inr((c as any).fee_received)} />
          <Row k="Fee status" v={c.fee_status} />
          <Row k="Sanction date" v={fmtDate((c as any).sanction_date)} />
          <Row k="Disbursed date" v={fmtDate((c as any).disbursed_date)} />
        </section>
      </div>

      {c.remarks && <section className="pr-full"><h4>Remarks</h4><p style={{ margin: 0, fontSize: 12 }}>{c.remarks}</p></section>}

      <div className="pr-foot">
        Prepared by FinAxis Wealth &amp; Finance · Confidential — for internal and lender use only · {c.code}
      </div>
    </div>
  );
}

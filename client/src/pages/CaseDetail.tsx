import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, inr, fmtDate, fmtDateTime, uploadFiles, downloadFile, fmtBytes } from '../api';
import { CaseDetail as CD, Pendency, SharedPartner, Partner } from '../types';
import { Light, Pill, Spinner, PendencyTimeline, SlaLight } from '../components';
import { useAuth } from '../auth';
import { useToast } from '../Toast';
import { useStore } from '../store';
import { EditClientModal, EditCaseModal } from '../EditModals';
import { PromoterEditor } from '../Promoters';
import { FinancialsEditor } from '../Financials';
import { DocumentTriage } from '../DocumentTriage';
import { OnePagerData } from '../OnePagerData';

export default function CaseDetail() {
  const { id } = useParams();
  const [c, setC] = useState<CD | null>(null);
  // tab lives in the URL so a case view can be linked/shared directly
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'overview';
  const setTab = (t: string) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true });
  const [busy, setBusy] = useState(false);
  const { user: currentUser } = useAuth();
  const { success, error, confirm } = useToast(); // shadows window.confirm intentionally
  const nav = useNavigate();

  const load = () => api.get<CD>(`/cases/${id}`).then(setC);
  useEffect(() => { setC(null); load(); }, [id]);
  if (!c) return <Spinner />;

  const needsApproval = !!c.approval_pending;

  const act = async (fn: () => Promise<any>, okMsg?: string) => {
    setBusy(true);
    try { await fn(); await load(); if (okMsg) success(okMsg); }
    catch (e: any) { error(e.message || 'Something went wrong'); }
    finally { setBusy(false); }
  };
  const advance = () => act(
    () => api.post(`/cases/${c.id}/move`, { moved_by: currentUser?.id, note: `Advanced by ${currentUser?.name}` }),
    `Moved to ${c.next_stage?.name}`
  );
  const approve = () => act(() => api.post(`/cases/${c.id}/approve`, {}), 'Approval granted');
  const reject = async () => {
    const ok = await confirm({ title: 'Reject case?', message: `Mark ${c.code} (${c.client.name}) as Rejected / Declined?`, confirmLabel: 'Reject case', danger: true });
    if (ok) act(() => api.post(`/cases/${c.id}/move`, { to_seq: c.current_stage_seq, outcome: 'rejected', moved_by: currentUser?.id, note: 'Case rejected' }), 'Case marked as rejected');
  };
  const remove = async () => {
    const ok = await confirm({
      title: 'Delete this case?',
      message: `Permanently delete ${c.code} (${c.client.name}) and all its documents, queries and history.\n\nThis cannot be undone.`,
      confirmLabel: 'Delete permanently', danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try { await api.del(`/cases/${c.id}`); success(`${c.code} deleted`); nav('/cases'); }
    catch (e: any) { setBusy(false); error(e.message || 'Delete failed'); }
  };

  return (
    <div>
      <Link to="/cases" className="muted" style={{ fontSize: 13 }}>← Back to cases</Link>
      {/* header */}
      <div className="card card-pad mt8" style={{ marginBottom: 18 }}>
        <div className="flex-between wrap">
          <div>
            <div className="flex gap8">
              <span className="code-link" style={{ fontSize: 15 }}>{c.code}</span>
              <Light meta={c.light_meta} />
              <Pill kind="urg" value={c.urgency} />
              <Pill kind="risk" value={c.risk_grade} />
              {c.outcome && <span className="pill" style={{ background: c.outcome === 'disbursed' ? 'var(--l-green-bg)' : 'var(--l-red-bg)', color: c.outcome === 'disbursed' ? 'var(--l-green)' : 'var(--l-red)' }}>{c.outcome}</span>}
            </div>
            <h1 style={{ fontSize: 22, marginTop: 8 }}>{c.client.name}</h1>
            <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>{c.client.constitution} · {c.client.industry} · {inr(c.amount_sought)} {c.product} · {c.purpose}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="faint" style={{ fontSize: 12 }}>Current Stage ({c.current_stage_seq}/39)</div>
            <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--brand)' }}>{c.stage_name}</div>
            <div className="faint" style={{ fontSize: 12, marginTop: 2 }}>{c.days_in_stage}d in stage · owner: {c.owner_role}</div>
          </div>
        </div>
        {/* progress bar */}
        <div className="bar-track mt16" style={{ height: 8 }}><div className="bar-fill" style={{ width: `${c.progress_pct}%` }} /></div>
        {/* actions — note: approval_pending is 0/1 from SQLite, so coerce to a
            real boolean or `&&` chains render a stray "0" in the UI */}
        <div className="flex gap8 mt16 wrap">
          {c.caps.approve && needsApproval && (
            <button className="btn btn-success" disabled={busy} onClick={approve}>🟣 Grant Management Approval</button>
          )}
          {c.caps.advance && !needsApproval && !!c.next_stage && (
            <button className="btn btn-primary" disabled={busy} onClick={advance}>Advance → {c.next_stage!.name}</button>
          )}
          {!c.outcome && needsApproval && !c.caps.approve && (
            <span className="pill" style={{ background: 'var(--l-purple-bg)', color: 'var(--l-purple)' }}>🟣 Awaiting management approval</span>
          )}
          {!c.outcome && !needsApproval && !c.caps.advance && (
            <span className="muted" style={{ fontSize: 12.5 }}>This stage is owned by <b>{c.owner_role}</b> — only that role or a manager can advance it.</span>
          )}
          <Link className="btn" to={`/cases/${c.id}/print`} title="Printable one-page summary">🖨 Print</Link>
          <Link className="btn" to={`/cases/${c.id}/document/credit-note`} title="Generate Credit Note, CMA and Project Report">📄 Documents</Link>
          {c.caps.reject && <button className="btn" disabled={busy} onClick={reject}>Reject Case</button>}
          {c.caps.delete && <button className="btn btn-danger" disabled={busy} onClick={remove} title="Delete this case permanently">🗑 Delete</button>}
          <div style={{ flex: 1 }} />
          <div className="muted" style={{ fontSize: 12.5 }}>RM: <b>{c.rm_name || '—'}</b> · CA: <b>{c.ca_name || '—'}</b> · Credit Mgr: <b>{c.credit_mgr_name || '—'}</b></div>
        </div>
      </div>

      <div className="tabs">
        {[['overview', 'Overview'], ['workflow', `Workflow & Tasks`], ['documents', `Documents (${c.doc_progress}%)`], ['pendencies', `🤝 Pendencies (${c.pendency_count})`], ['queries', `Queries (${c.queries.filter((q) => q.status !== 'resolved').length})`], ['history', 'Audit Trail'], ['onepager', '📄 One Pager']].map(([k, l]) => (
          <div key={k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{l}</div>
        ))}
      </div>

      {tab === 'overview' && <Overview c={c} reload={load} />}
      {tab === 'workflow' && <WorkflowTab c={c} reload={load} />}
      {tab === 'documents' && <Documents c={c} reload={load} />}
      {tab === 'pendencies' && <PartnerPendenciesTab c={c} reload={load} />}
      {tab === 'queries' && <Queries c={c} reload={load} />}
      {tab === 'history' && <History c={c} />}
      {tab === 'onepager' && <OnePagerData client={c.client} caseId={c.id} reload={load} />}
    </div>
  );
}

function Info({ k, v }: { k: string; v: any }) {
  return <div className="info-item"><div className="k">{k}</div><div className="v">{v ?? '—'}</div></div>;
}

const PEND_STATUS: Record<string, { label: string; cls: string }> = {
  open: { label: 'Awaiting docs', cls: 'p-open' },
  submitted: { label: 'Submitted', cls: 'p-submitted' },
  accepted: { label: 'Accepted', cls: 'p-accepted' },
  rejected: { label: 'Rejected', cls: 'p-rejected' },
};

// Internal case tab: share the case with a connector partner, then view the
// pendencies they raise and upload the requested documents.
function PartnerPendenciesTab({ c, reload }: { c: CD; reload: () => Promise<any> }) {
  const [data, setData] = useState<{ shared: SharedPartner[]; pendencies: Pendency[] } | null>(null);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [sharePid, setSharePid] = useState('');
  const [busy, setBusy] = useState(false);
  const { success, error, confirm } = useToast();

  const load = () => api.get<any>(`/cases/${c.id}/pendencies`).then(setData).catch(() => {});
  useEffect(() => { load(); api.get<Partner[]>('/partners').then(setPartners).catch(() => {}); }, [c.id]);

  const share = async () => {
    if (!sharePid) return;
    try { await api.post(`/cases/${c.id}/partners`, { partner_id: Number(sharePid) }); setSharePid(''); await load(); await reload(); success('Case shared with partner'); }
    catch (e: any) { error(e.message); }
  };
  const revoke = async (s: SharedPartner) => {
    if (!await confirm({ message: `Stop sharing this case with ${s.partner_name}? They'll lose access to it.`, confirmLabel: 'Revoke', danger: true })) return;
    try { await api.del(`/case-partners/${s.id}`); await load(); success('Access revoked'); } catch (e: any) { error(e.message); }
  };
  const upload = async (pendencyId: number, files: FileList | null) => {
    if (!files || !files.length) return;
    setBusy(true);
    try { await uploadFiles(`/pendencies/${pendencyId}/files`, files); await load(); await reload(); success('Documents uploaded — partner will be notified'); }
    catch (e: any) { error(e.message); } finally { setBusy(false); }
  };
  const removeFile = async (fileId: number, name: string) => {
    if (!await confirm({ message: `Remove "${name}"?`, confirmLabel: 'Remove', danger: true })) return;
    try { await api.del(`/pendency-files/${fileId}`); await load(); } catch (e: any) { error(e.message); }
  };

  if (!data) return <Spinner />;
  const available = partners.filter((p) => !data.shared.some((s) => s.partner_id === p.id));

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="card">
        <div className="card-head"><h3>Shared with partners</h3></div>
        <div className="card-pad">
          <div className="flex gap8 wrap" style={{ marginBottom: data.shared.length || available.length ? 12 : 0 }}>
            {data.shared.length === 0 && <span className="muted" style={{ fontSize: 13 }}>Not shared with any partner yet — share it so a connector can raise document pendencies.</span>}
            {data.shared.map((s) => (
              <span key={s.id} className="pill" style={{ background: 'var(--brand-light)', color: 'var(--brand)' }}>
                🤝 {s.partner_name}
                {c.caps.edit && <button className="icon-btn" title="Revoke access" onClick={() => revoke(s)} style={{ marginLeft: 6 }}>✕</button>}
              </span>
            ))}
          </div>
          {c.caps.edit && available.length > 0 && (
            <div className="flex gap8">
              <select value={sharePid} onChange={(e) => setSharePid(e.target.value)} style={{ maxWidth: 260 }}>
                <option value="">Select a partner…</option>
                {available.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button className="btn btn-sm btn-primary" disabled={!sharePid} onClick={share}>Share with partner</button>
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-head"><h3>Document Pendencies</h3><span className="hint">{data.pendencies.length} total</span></div>
        <div className="card-pad">
          {data.pendencies.length === 0 && <div className="empty">No pendencies yet — partners raise these from their portal.</div>}
          <div className="grid" style={{ gap: 12 }}>
            {data.pendencies.map((p) => {
              const st = PEND_STATUS[p.status] || { label: p.status, cls: '' };
              return (
                <div key={p.id} className="card card-pad" style={{ background: 'var(--surface-2)' }}>
                  <div className="flex-between" style={{ alignItems: 'flex-start', gap: 10 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{p.title}</div>
                      {p.description && <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>{p.description}</div>}
                      <div className="faint" style={{ fontSize: 11.5, marginTop: 3 }}>Raised by {p.partner_name} · {fmtDateTime(p.raised_at)}</div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 5, flexShrink: 0 }}>
                      <span className={`pend-status ${st.cls}`}>{st.label}</span>
                      <SlaLight light={p.sla_light} meta={p.sla_meta} dueDate={p.due_date} />
                    </div>
                  </div>
                  {p.status === 'rejected' && p.reject_reason && (
                    <div style={{ marginTop: 8, fontSize: 12.5, background: 'var(--l-red-bg)', color: 'var(--l-red)', padding: '6px 10px', borderRadius: 6 }}>
                      ↩️ Rejected: {p.reject_reason} — please re-upload.
                    </div>
                  )}
                  {p.files.length > 0 && (
                    <div className="flex gap8 wrap" style={{ marginTop: 8 }}>
                      {p.files.map((f) => (
                        <span key={f.id} className="doc-file">
                          <button className="link-file" onClick={() => downloadFile(`/pendency-files/${f.id}`, f.file_name)}>📎 {f.file_name} <span className="faint">({fmtBytes(f.file_size)})</span></button>
                          {p.status !== 'accepted' && c.caps.edit && <button className="icon-btn" title="Remove" onClick={() => removeFile(f.id, f.file_name)}>✕</button>}
                        </span>
                      ))}
                    </div>
                  )}
                  {p.old_files && p.old_files.length > 0 && (
                    <div className="pend-old">
                      Previous (rejected):{' '}
                      {p.old_files.map((f) => (
                        <button key={f.id} className="link-file" onClick={() => downloadFile(`/pendency-files/${f.id}`, f.file_name)}>{f.file_name}</button>
                      ))}
                    </div>
                  )}
                  {p.status !== 'accepted' && c.caps.edit && (
                    <div style={{ marginTop: 10 }}>
                      <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                        {busy ? 'Uploading…' : (p.files.length ? '+ Add / re-upload' : '⬆ Upload documents')}
                        <input type="file" multiple hidden disabled={busy} onChange={(e) => { upload(p.id, e.target.files); e.currentTarget.value = ''; }} />
                      </label>
                    </div>
                  )}
                  <PendencyTimeline events={p.events} />
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function Overview({ c, reload }: { c: CD; reload: () => Promise<any> }) {
  const cl = c.client;
  const { users } = useStore();
  const [editClient, setEditClient] = useState(false);
  const [editCase, setEditCase] = useState(false);
  return (
    <div className="grid" style={{ gap: 16 }}>
      {editClient && <EditClientModal client={cl} onClose={() => setEditClient(false)} onSaved={() => { setEditClient(false); reload(); }} />}
      {editCase && <EditCaseModal c={c} users={users} onClose={() => setEditCase(false)} onSaved={() => { setEditCase(false); reload(); }} />}
      <div className="card">
        <div className="card-head">
          <h3>Financials by Year</h3>
          <span className="hint">drives the CMA &amp; generated documents</span>
        </div>
        <div className="card-pad">
          <FinancialsEditor clientId={cl.id} canEdit={c.caps.edit} />
        </div>
      </div>
      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div className="card">
          <div className="card-head">
            <h3>Client Profile</h3>
            {c.caps.edit && <button className="btn btn-sm" onClick={() => setEditClient(true)}>✏️ Edit Client</button>}
          </div>
          <div className="card-pad info-grid">
            <Info k="Constitution" v={cl.constitution} />
            <Info k="Industry" v={cl.industry} />
            <Info k="Business Vintage" v={cl.vintage_years != null ? `${cl.vintage_years} yrs` : null} />
            <Info k="PAN" v={cl.pan} />
            <Info k="GSTIN" v={cl.gstin} />
            <Info k="Udyam" v={cl.udyam} />
            <Info k="Contact" v={cl.contact_person} />
            <Info k="Mobile" v={cl.mobile} />
            <Info k="Address" v={cl.address} />
          </div>
        </div>
        <div className="card">
          <div className="card-head"><h3>Financial Snapshot</h3></div>
          <div className="card-pad info-grid">
            <Info k="Annual Turnover" v={inr(cl.turnover)} />
            <Info k="EBITDA" v={cl.ebitda != null ? `${inr(cl.ebitda)}${cl.ebitda_margin != null ? ` (${cl.ebitda_margin}%)` : ''}` : null} />
            <Info k="Net Worth (TNW)" v={inr(cl.net_worth)} />
            <Info k="Current Ratio" v={cl.current_ratio} />
            <Info k="TOL / TNW" v={cl.tol_tnw} />
            <Info k="DSCR" v={cl.dscr} />
            <Info k="Working Capital Gap" v={inr(cl.wc_gap)} />
            <Info k="MPBF" v={inr(cl.mpbf)} />
            <Info k="Drawing Power" v={inr(cl.drawing_power)} />
          </div>
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div className="card">
          <div className="card-head"><h3>Banking & Credit</h3></div>
          <div className="card-pad info-grid">
            <Info k="GST Status" v={cl.gst_status} />
            <Info k="ITR Status" v={cl.itr_status} />
            <Info k="Credit Rating" v={cl.credit_rating} />
            <Info k="Commercial CIBIL" v={cl.commercial_cibil} />
            <Info k="Promoter CIBIL" v={cl.promoter_cibil} />
            <Info k="Banking Vintage" v={cl.banking_vintage != null ? `${cl.banking_vintage} yrs` : null} />
            <Info k="Existing CC/OD" v={inr(cl.existing_cc_od)} />
            <Info k="Utilization" v={cl.cc_od_utilization != null ? `${cl.cc_od_utilization}%` : null} />
            <Info k="Current Banker" v={cl.current_banker} />
            <Info k="Existing Exposure" v={inr(cl.existing_exposure)} />
            <Info k="Security" v={cl.security_available} />
            <Info k="Collateral" v={cl.collateral_details} />
          </div>
        </div>
        <div className="card">
          <div className="card-head">
            <h3>Promoters & Facility</h3>
            {c.caps.edit && <button className="btn btn-sm" onClick={() => setEditCase(true)}>✏️ Edit Case</button>}
          </div>
          <div className="card-pad">
            <div className="section-title">Facility</div>
            <div className="info-grid" style={{ marginBottom: 16 }}>
              <Info k="Fund-based" v={inr(c.fund_based)} />
              <Info k="Non-fund" v={inr(c.non_fund_based)} />
              <Info k="Target Bank" v={c.bank} />
              <Info k="Sanctioned" v={inr(c.sanctioned_amount)} />
              <Info k="Disbursed" v={inr(c.disbursed_amount)} />
              <Info k="Fee Status" v={c.fee_status} />
              {/* who sourced the case — code and name together, since staff use both */}
              <Info k="Connector" v={c.connector_code ? `${c.connector_code} — ${c.connector_name}` : null} />
            </div>
            <PromoterEditor clientId={cl.id} promoters={c.promoters} canEdit={c.caps.edit} reload={reload} />
          </div>
        </div>
      </div>
    </div>
  );
}

function WorkflowTab({ c, reload }: { c: CD; reload: () => Promise<any> }) {
  const [stages, setStages] = useState<any[]>([]);
  useEffect(() => { api.get<any[]>('/stages').then(setStages); }, []);
  const toggle = async (taskId: number, done: boolean) => { await api.patch(`/tasks/${taskId}`, { done }); reload(); };

  return (
    <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 16 }}>
      <div className="card">
        <div className="card-head"><h3>39-Stage Workflow</h3><span className="hint">seq {c.current_stage_seq} / 39</span></div>
        <div className="card-pad">
          <div className="stepper">
            {stages.map((s, i) => {
              const state = s.seq < c.current_stage_seq ? 'done' : s.seq === c.current_stage_seq ? 'current' : '';
              return (
                <div className={`step ${state}`} key={s.seq}>
                  <div className="rail">
                    <div className="node">{state === 'done' ? '✓' : s.seq}</div>
                    {i < stages.length - 1 && <div className="line" />}
                  </div>
                  <div className="body">
                    <div className="s-name">{s.name}</div>
                    <div className="s-meta">{s.phase} · {s.ownerRole} · SLA {s.slaHours}h{s.approval ? ' · approval' : ''}{s.wait !== 'none' ? ` · ${s.wait} wait` : ''}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="card" style={{ alignSelf: 'start' }}>
        <div className="card-head"><h3>Current Stage Checklist</h3><span className="hint">{c.stage_name}</span></div>
        <div className="card-pad">
          {c.tasks.length === 0 && <div className="empty">No subtasks for this stage.</div>}
          <div className="check-list">
            {c.tasks.map((t) => (
              <label className={`check-item ${t.done ? 'checked' : ''}`} key={t.id}>
                <input type="checkbox" checked={!!t.done} onChange={(e) => toggle(t.id, e.target.checked)} />
                <span className="t" style={{ flex: 1 }}>{t.title}</span>
                <span className="faint" style={{ fontSize: 11 }}>{t.owner_name}</span>
              </label>
            ))}
          </div>
          <div className="mt16 muted" style={{ fontSize: 12.5, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
            <b>Next action:</b> {c.next_action || '—'}
          </div>
        </div>
      </div>
    </div>
  );
}

const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx';

function Documents({ c, reload }: { c: CD; reload: () => Promise<any> }) {
  const [busyId, setBusyId] = useState<number | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [adding, setAdding] = useState('');
  // rows with many files collapse by default so the checklist stays scannable
  const [openFiles, setOpenFiles] = useState<Set<number>>(new Set());
  const toggleFiles = (id: number) => setOpenFiles((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const COLLAPSE_ABOVE = 3;
  const { success, error, confirm } = useToast();
  const setStatus = async (docId: number, status: string) => { await api.patch(`/documents/${docId}`, { status }); reload(); };
  const cycle = { pending: 'received', received: 'verified', verified: 'pending', waived: 'pending' } as any;
  // a row counts as collected once it has files or a non-pending status
  const done = c.documents.filter((d) => d.status !== 'pending' || d.files.length > 0).length;
  const totalFiles = c.documents.reduce((a, d) => a + d.files.length, 0);
  const [zipping, setZipping] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [linking, setLinking] = useState(false);
  const downloadZip = async () => {
    setZipping(true);
    try { await downloadFile(`/cases/${c.id}/documents.zip`, `${c.code}-documents.zip`); }
    catch (e: any) { error(e.message || 'Could not build the ZIP'); }
    finally { setZipping(false); }
  };

  // upload one or more files onto a checklist row
  const attach = async (docId: number, files?: FileList | File[] | null) => {
    if (!files || !files.length) return;
    setBusyId(docId);
    try {
      const r = await uploadFiles<{ added: number }>(`/documents/${docId}/files`, files);
      await reload();
      success(`${r.added} file${r.added === 1 ? '' : 's'} attached`);
    } catch (e: any) { error(e.message); }
    finally { setBusyId(null); }
  };
  const removeFile = async (fileId: number, name: string) => {
    if (!await confirm({ message: `Remove "${name}"?`, confirmLabel: 'Remove', danger: true })) return;
    await api.del(`/document-files/${fileId}`); reload(); success('File removed');
  };
  const addRow = async () => {
    if (!adding.trim()) return;
    await api.post(`/cases/${c.id}/documents`, { doc_type: adding.trim(), mandatory: 0 });
    setAdding(''); reload(); success('Added to checklist');
  };
  const removeRow = async (docId: number, docType: string, fileCount: number) => {
    const msg = fileCount
      ? `Remove "${docType}" and its ${fileCount} file${fileCount === 1 ? '' : 's'} from the checklist?`
      : `Remove "${docType}" from the checklist?`;
    if (!await confirm({ message: msg, confirmLabel: 'Remove', danger: true })) return;
    await api.del(`/documents/${docId}`); reload(); success('Removed from checklist');
  };
  const onDrop = (e: React.DragEvent, docId: number) => {
    e.preventDefault(); setDragId(null);
    if (e.dataTransfer.files?.length) attach(docId, e.dataTransfer.files);
  };

  return (
    <div className="card">
      <div className="card-head">
        <h3>Document Checklist</h3>
        <div className="flex gap8">
          <span className="hint">{done}/{c.documents.length} collected · {c.doc_progress}%</span>
          {totalFiles > 0 && (
            <button className="btn btn-sm" disabled={zipping} onClick={downloadZip} title="Download every uploaded file as a ZIP">
              {zipping ? 'Zipping…' : `⬇ Download all (${totalFiles})`}
            </button>
          )}
          <button className="btn btn-sm" onClick={() => setLinking(true)} title="Generate a secure link for the client to upload documents themselves">🔗 Client link</button>
          <button className="btn btn-sm btn-primary" onClick={() => setSorting(true)} title="Upload many files, a folder or a ZIP at once, then assign each to a checklist folder">⬆ Bulk upload</button>
        </div>
      </div>
      {sorting && <DocumentTriage caseId={c.id} docTypes={c.documents.map((d) => d.doc_type)} onClose={() => setSorting(false)} onDone={async () => { setSorting(false); await reload(); }} />}
      {linking && <ClientLinkModal c={c} onClose={() => { setLinking(false); reload(); }} />}
      <div className="bar-track" style={{ height: 6, margin: '0 18px', borderRadius: 0 }}><div className="bar-fill green" style={{ width: `${c.doc_progress}%` }} /></div>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Document</th><th>Type</th><th>Status</th><th>Attachments</th><th className="right">Actions</th></tr></thead>
          <tbody>
            {c.documents.map((d) => (
              <tr key={d.id}
                  className={dragId === d.id ? 'row-drop' : ''}
                  onDragOver={(e) => { e.preventDefault(); setDragId(d.id); }}
                  onDragLeave={() => setDragId((x) => (x === d.id ? null : x))}
                  onDrop={(e) => onDrop(e, d.id)}>
                <td style={{ fontWeight: 550 }}>{d.doc_type}</td>
                <td className="faint">{d.mandatory ? 'Mandatory' : 'Optional'}</td>
                <td><span className={`doc-status ${d.status}`}>{d.status}</span></td>
                <td>
                  {(() => {
                    const many = d.files.length > COLLAPSE_ABOVE;
                    const open = !many || openFiles.has(d.id);
                    return (
                      <div className="doc-files">
                        {many && (
                          <button className="doc-files-toggle" onClick={() => toggleFiles(d.id)}>
                            📎 {d.files.length} files {open ? '▲ hide' : '▾ show'}
                          </button>
                        )}
                        {open && (
                          <div className={`doc-files-list ${many ? 'scroll' : ''}`}>
                            {d.files.map((f) => (
                              <span key={f.id} className="doc-file">
                                <button className="link-file" title={`Download · ${f.uploaded_by_name || ''} ${fmtDate(f.uploaded_at)}`} onClick={() => downloadFile(`/document-files/${f.id}`, f.file_name)}>
                                  📎 {f.file_name} <span className="faint">({fmtBytes(f.file_size)})</span>
                                </button>
                                <button className="icon-btn" title="Remove file" onClick={() => removeFile(f.id, f.file_name)}>✕</button>
                              </span>
                            ))}
                          </div>
                        )}
                        <label className={`btn btn-sm ${busyId === d.id ? 'is-busy' : ''}`} style={{ cursor: 'pointer', alignSelf: 'flex-start' }}>
                          {busyId === d.id ? 'Uploading…' : d.files.length ? '+ Add more' : '+ Attach files'}
                          <input type="file" hidden multiple accept={ACCEPT} disabled={busyId === d.id}
                                 onChange={(e) => { attach(d.id, e.target.files); e.currentTarget.value = ''; }} />
                        </label>
                      </div>
                    );
                  })()}
                </td>
                <td className="right nowrap">
                  <button className="btn btn-sm" onClick={() => setStatus(d.id, cycle[d.status])}>Mark {cycle[d.status]}</button>{' '}
                  {!d.mandatory && <button className="icon-btn" title="Remove from checklist" onClick={() => removeRow(d.id, d.doc_type, d.files.length)}>🗑</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card-pad flex gap8" style={{ borderTop: '1px solid var(--border)' }}>
        <input placeholder="Add another document to the checklist…" value={adding} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addRow()} style={{ flex: 1, maxWidth: 380 }} />
        <button className="btn btn-sm" onClick={addRow} disabled={!adding.trim()}>+ Add</button>
        <span className="faint" style={{ fontSize: 11.5 }}>Attach several at once, or drag files onto a row · PDF, JPG, PNG, Word, Excel</span>
      </div>
    </div>
  );
}

function Queries({ c, reload }: { c: CD; reload: () => Promise<any> }) {
  const [show, setShow] = useState(false);
  const [form, setForm] = useState<any>({ type: 'Bank', category: 'Clarification', description: '', priority: 'Medium' });
  const { user: currentUser } = useAuth();
  const add = async () => {
    if (!form.description) return;
    await api.post(`/cases/${c.id}/queries`, { ...form, responsible_id: currentUser?.id, raised_by: form.type });
    setShow(false); setForm({ type: 'Bank', category: 'Clarification', description: '', priority: 'Medium' }); reload();
  };
  const resolve = async (qid: number) => { await api.patch(`/queries/${qid}`, { status: 'resolved', resolution_notes: 'Resolved' }); reload(); };
  return (
    <div className="card">
      <div className="card-head"><h3>Queries</h3><button className="btn btn-sm btn-primary" onClick={() => setShow(!show)}>+ Add Query</button></div>
      {show && (
        <div className="card-pad" style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--border)' }}>
          <div className="form-grid">
            <div className="form-row"><label>Type</label><select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}><option>Bank</option><option>Client</option><option>Internal</option></select></div>
            <div className="form-row"><label>Category</label><select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}><option>Document</option><option>Financial</option><option>Legal</option><option>Clarification</option><option>Compliance</option></select></div>
          </div>
          <div className="form-row"><label>Description</label><textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <div className="flex" style={{ justifyContent: 'flex-end' }}><button className="btn btn-primary btn-sm" onClick={add}>Save Query</button></div>
        </div>
      )}
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Code</th><th>Type</th><th>Description</th><th>Priority</th><th>Status</th><th className="right">Action</th></tr></thead>
          <tbody>
            {c.queries.map((q) => (
              <tr key={q.id}>
                <td className="mono">{q.code}</td>
                <td><span className="pill">{q.type}</span></td>
                <td style={{ maxWidth: 340 }}>{q.description}</td>
                <td>{q.priority}</td>
                <td><span className={`doc-status ${q.status === 'resolved' ? 'verified' : 'pending'}`}>{q.status}</span></td>
                <td className="right">{q.status !== 'resolved' && <button className="btn btn-sm" onClick={() => resolve(q.id)}>Resolve</button>}</td>
              </tr>
            ))}
            {c.queries.length === 0 && <tr><td colSpan={6} className="empty">No queries logged.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function History({ c }: { c: CD }) {
  return (
    <div className="card">
      <div className="card-head"><h3>Audit Trail — Stage Transitions</h3><span className="hint">{c.history.length} events</span></div>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>When</th><th>From</th><th>To</th><th>By</th><th>SLA</th><th>Note</th></tr></thead>
          <tbody>
            {[...c.history].reverse().map((h) => (
              <tr key={h.id}>
                <td className="faint nowrap">{fmtDateTime(h.created_at)}</td>
                <td className="faint">{h.from_name || 'Lead'}</td>
                <td style={{ fontWeight: 550 }}>{h.to_name}</td>
                <td>{h.moved_by_name || 'System'}</td>
                <td>{h.sla_met === null ? '—' : h.sla_met ? <span className="doc-status verified">met</span> : <span className="doc-status pending">breached</span>}</td>
                <td className="faint">{h.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface UL {
  id: number; token: string; note: string | null; created_by_name: string; created_at: string;
  expires_at: string | null; revoked_at: string | null; last_used_at: string | null;
  upload_count: number; active: boolean; expired: boolean; url: string | null;
  docs: { id: number; doc_type: string; status: string }[];
}

// Staff-only: generate a no-login link for the client to upload the requested documents.
function ClientLinkModal({ c, onClose }: { c: CD; onClose: () => void }) {
  const { success, error, confirm } = useToast();
  const [links, setLinks] = useState<UL[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set(c.documents.filter((d) => d.status === 'pending').map((d) => d.id)));
  const [newTypes, setNewTypes] = useState('');
  const [days, setDays] = useState(14);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [madeUrl, setMadeUrl] = useState('');

  const load = () => api.get<UL[]>(`/cases/${c.id}/upload-links`).then(setLinks).catch(() => setLinks([]));
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const fullUrl = (tok: string) => `${window.location.origin}/upload/${tok}`;
  const copy = async (url: string) => { try { await navigator.clipboard.writeText(url); success('Link copied'); } catch { error('Copy failed — select and copy manually'); } };

  const generate = async () => {
    const new_doc_types = newTypes.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
    if (!selected.size && !new_doc_types.length) { error('Pick at least one document to request'); return; }
    setBusy(true);
    try {
      const l = await api.post<UL>(`/cases/${c.id}/upload-links`, { document_ids: [...selected], new_doc_types, note: note.trim(), expires_in_days: days });
      setMadeUrl(fullUrl(l.token));
      setNewTypes(''); setNote('');
      await load();
      success('Link generated');
    } catch (e: any) { error(e.message); }
    finally { setBusy(false); }
  };
  const revoke = async (id: number) => {
    if (!await confirm({ message: 'Revoke this link? The client can no longer use it.', confirmLabel: 'Revoke', danger: true })) return;
    try { await api.post(`/upload-links/${id}/revoke`, {}); await load(); success('Link revoked'); } catch (e: any) { error(e.message); }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640 }}>
        <div className="modal-head"><h3>Client upload link</h3><button className="btn btn-sm" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          <div className="muted" style={{ fontSize: 13, marginBottom: 8 }}>Generate a secure link the client can open (no login) to upload the documents you request. Uploads land in this case's checklist.</div>

          <label style={{ fontWeight: 600, fontSize: 13 }}>Documents to request</label>
          <div className="ul-pick">
            {c.documents.map((d) => (
              <label key={d.id} className="ul-pick-row">
                <input type="checkbox" checked={selected.has(d.id)} onChange={() => toggle(d.id)} />
                <span>{d.doc_type}</span>
                {d.files.length > 0 && <span className="faint" style={{ fontSize: 11 }}>· {d.files.length} file{d.files.length === 1 ? '' : 's'}</span>}
              </label>
            ))}
            {c.documents.length === 0 && <div className="muted" style={{ fontSize: 12.5 }}>No checklist items yet — add some below.</div>}
          </div>
          <div className="form-row"><label>Add new documents (one per line)</label>
            <textarea rows={2} value={newTypes} onChange={(e) => setNewTypes(e.target.value)} placeholder="e.g. Latest electricity bill" />
          </div>
          <div className="flex gap8 wrap" style={{ alignItems: 'flex-end' }}>
            <div className="form-row" style={{ margin: 0 }}><label>Expires in (days)</label>
              <input type="number" min={1} max={90} value={days} onChange={(e) => setDays(Number(e.target.value) || 14)} style={{ width: 90 }} />
            </div>
            <div className="form-row" style={{ margin: 0, flex: 1, minWidth: 180 }}><label>Note (optional)</label>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. sent to Mr. Sharma" />
            </div>
            <button className="btn btn-primary" disabled={busy} onClick={generate}>{busy ? 'Generating…' : '🔗 Generate link'}</button>
          </div>

          {madeUrl && (
            <div className="ul-made">
              <div className="faint" style={{ fontSize: 11.5, marginBottom: 4 }}>Share this link with the client:</div>
              <div className="flex gap8 wrap">
                <input readOnly value={madeUrl} onFocus={(e) => e.currentTarget.select()} style={{ flex: 1, minWidth: 220, fontSize: 12.5 }} />
                <button className="btn btn-sm btn-primary" onClick={() => copy(madeUrl)}>Copy</button>
              </div>
            </div>
          )}

          {links && links.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <label style={{ fontWeight: 600, fontSize: 13 }}>Links for this case</label>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Status</th><th>Docs</th><th className="num">Uploads</th><th>Expires</th><th className="right"></th></tr></thead>
                  <tbody>
                    {links.map((l) => (
                      <tr key={l.id}>
                        <td>{l.revoked_at ? <span className="doc-status pending">Revoked</span> : l.expired ? <span className="doc-status pending">Expired</span> : <span className="doc-status verified">Active</span>}</td>
                        <td className="faint">{l.docs.length}</td>
                        <td className="num">{l.upload_count}</td>
                        <td className="faint nowrap">{l.expires_at ? fmtDate(l.expires_at) : '—'}</td>
                        <td className="right nowrap">
                          {l.active && <button className="btn btn-sm" onClick={() => copy(fullUrl(l.token))}>Copy</button>}{' '}
                          {l.active && <button className="btn btn-sm btn-danger" onClick={() => revoke(l.id)}>Revoke</button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

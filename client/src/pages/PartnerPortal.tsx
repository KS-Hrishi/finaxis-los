import { useEffect, useState } from 'react';
import { api, downloadFile, fmtDateTime, fmtBytes, uploadFiles } from '../api';
import { useAuth } from '../auth';
import { useToast } from '../Toast';
import { Spinner, PendencyTimeline, SlaLight } from '../components';
import { Pendency, PartnerCase, PartnerAgreement } from '../types';
import { fmtDate } from '../api';

// Scoped external surface for connector-firm users. It only ever talks to the
// /api/partner/* endpoints, which the server hard-scopes to this user's partner.
const STATUS: Record<string, { label: string; cls: string; note: string }> = {
  open: { label: 'Awaiting documents', cls: 'p-open', note: 'Waiting for FinAxis to upload the requested documents.' },
  submitted: { label: 'Ready for review', cls: 'p-submitted', note: '' },
  accepted: { label: 'Accepted', cls: 'p-accepted', note: 'You accepted these documents.' },
  rejected: { label: 'Rejected', cls: 'p-rejected', note: 'Sent back — FinAxis will re-upload.' },
};

export default function PartnerPortal() {
  const { user, logout } = useAuth();
  const { success, error, confirm } = useToast();
  const [me, setMe] = useState<any>(null);
  const [items, setItems] = useState<Pendency[] | null>(null);
  const [filter, setFilter] = useState('');
  const [raising, setRaising] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [agreement, setAgreement] = useState<PartnerAgreement | null>(null);
  const [viewingDsa, setViewingDsa] = useState(false);
  const [openCases, setOpenCases] = useState<Set<number>>(() => new Set()); // empty = all collapsed on load
  const [zippingCase, setZippingCase] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [dark, setDark] = useState(() => document.documentElement.getAttribute('data-theme') === 'dark');
  const toggleTheme = () => { const n = dark ? 'light' : 'dark'; setDark(!dark); document.documentElement.setAttribute('data-theme', n); try { localStorage.setItem('wc-theme', n); } catch { /* private mode */ } };

  const load = () => api.get<Pendency[]>('/partner/pendencies').then(setItems).catch(() => setItems([]));
  const loadAgreement = () => api.get<PartnerAgreement>('/partner/agreement').then(setAgreement).catch(() => {});
  useEffect(() => { api.get<any>('/partner/me').then(setMe).catch(() => {}); loadAgreement(); load(); }, []);

  const totalFiles = (items || []).reduce((a, p) => a + p.files.length, 0);
  const downloadZip = async () => {
    setZipping(true);
    try { await downloadFile('/partner/documents.zip', `${(me?.partner?.name || 'partner').replace(/\W+/g, '-')}-documents.zip`); }
    catch (e: any) { error(e.message || 'Could not build the ZIP'); }
    finally { setZipping(false); }
  };
  const downloadCaseZip = async (caseId: number, code: string) => { 
    setZippingCase(caseId);
    try { await downloadFile(`/partner/cases/${caseId}/documents.zip`, `${(code || 'case').replace(/\W+/g, '-')}-documents.zip`); }
    catch (e: any) { error(e.message || 'Could not build the ZIP'); }
    finally { setZippingCase(null); }
  };

  const act = async (id: number, action: 'accept' | 'reject', reason?: string) => {
    try {
      await api.post(`/partner/pendencies/${id}/${action}`, action === 'reject' ? { reason } : {});
      await load();
      success(action === 'accept' ? 'Accepted' : 'Sent back to FinAxis');
    } catch (e: any) { error(e.message); }
  };

  const del = async (id: number) => {
    const ok = await confirm({ message: 'Delete this request? It is removed for FinAxis too and can’t be undone.', confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    try { await api.del(`/partner/pendencies/${id}`); await load(); success('Request deleted'); }
    catch (e: any) { error(e.message); }
  };

  const counts = (items || []).reduce((a, p) => { a[p.status] = (a[p.status] || 0) + 1; return a; }, {} as Record<string, number>);
  const overdueCount = (items || []).filter((p) => p.sla_light === 'overdue').length;
  // Whole-case rollups (unfiltered) — the per-case ZIP downloads the entire case and the case-row
  // badges describe the whole case, so these must not shrink under a search/tab filter.
  const caseFileTotals = (items || []).reduce((m, p) => { m[p.case_id] = (m[p.case_id] || 0) + p.files.length; return m; }, {} as Record<number, number>);
  const caseReview = (items || []).reduce((m, p) => { if (p.status === 'submitted') m[p.case_id] = (m[p.case_id] || 0) + 1; return m; }, {} as Record<number, number>);
  const caseOverdue = (items || []).reduce((m, p) => { if (p.sla_light === 'overdue') m[p.case_id] = (m[p.case_id] || 0) + 1; return m; }, {} as Record<number, number>);
  const q = query.trim().toLowerCase();
  const shown = (items || [])
    .filter((p) => !filter || (filter === 'overdue' ? p.sla_light === 'overdue' : p.status === filter))
    .filter((p) => !q || `${p.case_code || ''} ${p.client_name || ''} ${p.title} ${p.description || ''}`.toLowerCase().includes(q));

  // Group the visible pendencies by case so different clients never blur together.
  const groups: { key: number; code: string; client: string; items: Pendency[] }[] = [];
  const gIndex = new Map<number, number>();
  for (const p of shown) {
    let gi = gIndex.get(p.case_id);
    if (gi === undefined) { gi = groups.length; gIndex.set(p.case_id, gi); groups.push({ key: p.case_id, code: p.case_code || '', client: p.client_name || '', items: [] }); }
    groups[gi].items.push(p);
  }
  // Within each case float the ones that need the partner's action to the top
  // (submitted → awaiting → rejected → done); stable, so recency order is kept within a status.
  const PRI: Record<string, number> = { submitted: 0, open: 1, rejected: 2, accepted: 3 };
  for (const g of groups) g.items.sort((a, b) => (PRI[a.status] ?? 9) - (PRI[b.status] ?? 9));
  const toggleCase = (id: number) => setOpenCases((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const initials = (s?: string) => (s || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '·';
  const header = (
    <header className="pp-top">
      <div className="pp-brand">
        <span className="pp-logo">Fin<span className="pp-axis">Axis</span></span>
        <span className="pp-divider" aria-hidden="true"></span>
        <span className="pp-sub">Partner Portal</span>
      </div>
      <div className="pp-user">
        <span className="pp-avatar" title={me?.partner?.name || ''}>{initials(me?.partner?.name)}</span>
        <div className="pp-ident">
          <span className="pp-firm">{me?.partner?.name || 'Partner'}</span>
          {user?.name && <span className="pp-name">{user.name}</span>}
        </div>
        <button className="pp-theme" onClick={toggleTheme} title={dark ? 'Switch to light mode' : 'Switch to dark mode'} aria-label="Toggle dark mode">{dark ? '☀' : '☾'}</button>
        <button className="btn btn-sm pp-signout" onClick={logout}>Sign out</button>
      </div>
    </header>
  );

  // DSA gate: until the firm has accepted the current Data Sharing Agreement, this is
  // the ONLY thing a partner sees (the data APIs also refuse until then).     
  if (agreement && !agreement.accepted) {
    return (
      <div className="partner-portal">
        {header}
        <div className="pp-body">
          <AgreementGate agreement={agreement} firm={me?.partner?.name} onAccepted={() => { loadAgreement(); load(); }} />
        </div>
      </div>
    );
  }

  return (
    <div className="partner-portal">
      {header}
      {viewingDsa && agreement && <DsaModal agreement={agreement} onClose={() => setViewingDsa(false)} />}

      <div className="pp-body">
        <div className="flex-between wrap" style={{ marginBottom: 16, gap: 10 }}>
          <div>
            <h2 style={{ margin: 0 }}>Document Pendencies</h2>
            <div className="muted" style={{ fontSize: 13 }}>Request documents on your cases and review what FinAxis uploads.</div>
          </div>
          <div className="flex gap8">
            {totalFiles > 0 && <button className="btn" disabled={zipping} onClick={downloadZip} title="Download every document uploaded to your pendencies">{zipping ? 'Zipping…' : `⬇ Download all (${totalFiles})`}</button>}
            <button className="btn btn-primary" onClick={() => setRaising(true)}>+ Raise a pendency</button>
          </div>
        </div>

        {items && items.length > 0 && (
          <div className="pp-stats">
            {([
              ['', 'All', items.length, ''],
              ['submitted', 'To review', counts.submitted || 0, 'review'],
              ['open', 'Awaiting', counts.open || 0, ''],
              ['overdue', 'Overdue', overdueCount, 'over'],
              ['rejected', 'Rejected', counts.rejected || 0, ''],
              ['accepted', 'Accepted', counts.accepted || 0, 'done'],
            ] as [string, string, number, string][]).map(([k, l, n, tone]) => (
              <button key={k} className={`pp-stat ${filter === k ? 'active' : ''} ${n > 0 ? tone : ''}`} onClick={() => setFilter(k)}>
                <span className="pp-stat-n">{n}</span>
                <span className="pp-stat-l">{l}</span>
              </button>
            ))}
          </div>
        )}

        {items && items.length > 0 && (
          <div className="pp-search-wrap">
            <span className="pp-search-ico">🔍</span>
            <input className="pp-search" placeholder="Search by case, client or document…" value={query} onChange={(e) => setQuery(e.target.value)} />
            {query && <button className="pp-search-clear" title="Clear" onClick={() => setQuery('')}>✕</button>}
          </div>
        )}

        {!items ? <Spinner /> : items.length === 0 ? (
          <FirstRun onRaise={() => setRaising(true)} />
        ) : shown.length === 0 ? (
          <div className="empty" style={{ padding: 40 }}>{q ? `No cases or documents match “${query.trim()}”.` : 'Nothing in this filter.'}</div>
        ) : (
          <div className="grid" style={{ gap: 12 }}>
            {groups.map((g) => {
              const open = q ? true : openCases.has(g.key); // an active search reveals its matches
              const review = caseReview[g.key] || 0;
              const overdue = caseOverdue[g.key] || 0;
              const caseFiles = caseFileTotals[g.key] || 0;
              return (
                <div key={g.key} className={`pp-case ${open ? 'open' : ''} ${review > 0 ? 'has-review' : ''} ${overdue > 0 ? 'has-overdue' : ''}`}>
                  <div className="pp-case-head" onClick={() => toggleCase(g.key)}>
                    <span className="pend-caret">▸</span>
                    <span className="pp-case-code">{g.code}</span>
                    <span className="pp-case-client">{g.client}</span>
                    <div className="pp-case-meta">
                      {overdue > 0 && <span className="pp-case-overdue" title="Documents overdue on FinAxis's side">⚠ {overdue} overdue</span>}
                      {review > 0 && <span className="pp-case-review">{review} to review</span>}
                      <span className="pp-case-count">{g.items.length} pendenc{g.items.length === 1 ? 'y' : 'ies'}</span>
                      {caseFiles > 0 && (
                        <button className="btn btn-sm pp-case-zip" disabled={zippingCase === g.key}
                          onClick={(e) => { e.stopPropagation(); downloadCaseZip(g.key, g.code); }}
                          title={`Download all ${caseFiles} document${caseFiles > 1 ? 's' : ''} for this case`}>
                          {zippingCase === g.key ? 'Zipping…' : `⬇ ZIP (${caseFiles})`}
                        </button>
                      )}
                    </div>
                  </div>
                  {open && (
                    <div className="pp-case-items">
                      {g.items.map((p) => <PendencyCard key={p.id} p={p} onAct={act} onDelete={del} hideCase defaultOpen={p.status === 'submitted'} />)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {agreement && (
          <div className="pp-foot">
            <button className="linklike" onClick={() => setViewingDsa(true)}>Data Sharing Agreement</button>
            <span> · v{agreement.version}{agreement.accepted_at ? ` · accepted ${fmtDate(agreement.accepted_at)}` : ''}</span>
          </div>
        )}
      </div>

      {raising && <RaiseModal onClose={() => setRaising(false)} onDone={() => { setRaising(false); load(); }} />}
    </div>
  );
}

// Friendly first-run state: a partner firm with no pendencies yet.
function FirstRun({ onRaise }: { onRaise: () => void }) {
  return (
    <div className="pp-firstrun">
      <div className="pp-firstrun-ico">🤝</div>
      <h3>No document requests yet</h3>
      <p>When you need a document on one of your shared cases, raise a request here and FinAxis will
        upload it for you to review — no more chasing over email or WhatsApp.</p>
      <button className="btn btn-primary" onClick={onRaise}>+ Raise a document request</button>
    </div>
  );
}

// The full text of the Data Sharing Agreement, reused by the gate and the read-only modal.
function DsaBody({ agreement }: { agreement: PartnerAgreement }) {
  return (
    <div className="dsa-body">
      <p className="dsa-intro">{agreement.intro}</p>
      {agreement.sections.map((s) => (
        <div key={s.heading} className="dsa-sec">
          <h4>{s.heading}</h4>
          <p>{s.body}</p>
        </div>
      ))}
    </div>
  );
}

// First-run gate: the firm must read + accept before anything else in the portal loads.
function AgreementGate({ agreement, firm, onAccepted }: { agreement: PartnerAgreement; firm?: string; onAccepted: () => void }) {
  const { error } = useToast();
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const accept = async () => {
    if (!agreed) return;
    setSaving(true);
    try { await api.post('/partner/agreement/accept', {}); onAccepted(); }
    catch (e: any) { error(e.message || 'Could not record acceptance'); setSaving(false); }
  };
  return (
    <div className="dsa-gate">
      <div className="card dsa-card">
        <div className="dsa-head">
          <h2>{agreement.title}</h2>
          <div className="muted" style={{ fontSize: 12.5 }}>Version {agreement.version} · effective {fmtDate(agreement.effectiveDate)}</div>
        </div>
        <div className="dsa-scroll">
          <DsaBody agreement={agreement} />
        </div>
        <label className="dsa-check">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>{agreement.acknowledgement}{firm ? ` (${firm})` : ''}</span>
        </label>
        <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button className="btn btn-primary" disabled={!agreed || saving} onClick={accept}>{saving ? 'Recording…' : 'Accept & continue'}</button>
        </div>
      </div>
    </div>
  );
}

// Read-only view of the agreement for a firm that has already accepted it.
function DsaModal({ agreement, onClose }: { agreement: PartnerAgreement; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 620 }}>
        <div className="modal-head">
          <h3>{agreement.title} <span className="faint" style={{ fontWeight: 400, fontSize: 12.5 }}>· v{agreement.version}</span></h3>
          <button className="btn btn-sm" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          {agreement.accepted_at && (
            <div className="muted" style={{ fontSize: 12.5, marginBottom: 8 }}>
              Accepted {fmtDate(agreement.accepted_at)}{agreement.accepted_by_name ? ` by ${agreement.accepted_by_name}` : ''}.
            </div>
          )}
          <div className="dsa-scroll" style={{ maxHeight: '60vh' }}>
            <DsaBody agreement={agreement} />
          </div>
        </div>
      </div>
    </div>
  );
}

function PendencyCard({ p, onAct, onDelete, hideCase, defaultOpen }: { p: Pendency; onAct: (id: number, a: 'accept' | 'reject', reason?: string) => void; onDelete?: (id: number) => void; hideCase?: boolean; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const st = STATUS[p.status] || { label: p.status, cls: '', note: '' };
  const meta = [
    hideCase ? null : `${p.case_code} · ${p.client_name}`,
    `raised ${fmtDateTime(p.raised_at)}`,
    p.due_date ? `needed by ${fmtDateTime(p.due_date)}` : null,
    !open && p.files.length ? `${p.files.length} file${p.files.length > 1 ? 's' : ''}` : null,
  ].filter(Boolean).join(' · ');
  return (
    <div className={`card card-pad pend-card ${open ? 'open' : ''}`}>
      {/* Header doubles as the collapse toggle — one line when collapsed, full detail below when open */}
      <div className="pend-head" onClick={() => setOpen((o) => !o)}>
        <div style={{ minWidth: 0 }}>
          <div className="pend-head-title">
            <span className="pend-caret">{open ? '▾' : '▸'}</span>
            <span style={{ fontWeight: 600 }}>{p.title}</span>
          </div>
          {open && p.description && <div className="muted" style={{ fontSize: 12.5, marginTop: 2, marginLeft: 18 }}>{p.description}</div>}
          <div className="faint" style={{ fontSize: 11.5, marginTop: 3, marginLeft: 18 }}>{meta}</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 5, flexShrink: 0 }}>
          <span className={`pend-status ${st.cls}`}>{st.label}</span>
          <SlaLight light={p.sla_light} meta={p.sla_meta} dueDate={p.due_date} />
        </div>
      </div>

      {!open ? null : (<div className="pend-body">

      {p.status === 'rejected' && p.reject_reason && (
        <div style={{ marginTop: 8, fontSize: 12.5, background: 'var(--l-red-bg)', color: 'var(--l-red)', padding: '6px 10px', borderRadius: 6 }}>You rejected this: {p.reject_reason}</div>
      )}

      {p.files.length > 0 ? (
        <div className="flex gap8 wrap" style={{ marginTop: 8 }}>
          {p.files.map((f) => (
            <button key={f.id} className="link-file" onClick={() => downloadFile(`/partner/pendency-files/${f.id}`, f.file_name)}>📎 {f.file_name} <span className="faint">({fmtBytes(f.file_size)})</span></button>
          ))}
        </div>
      ) : st.note ? (
        <div className="faint" style={{ fontSize: 12, marginTop: 8 }}>{st.note}</div>
      ) : null}

      {p.status === 'submitted' && (
        <div style={{ marginTop: 10 }}>
          {!rejecting ? (
            <div className="flex gap8">
              <button className="btn btn-sm btn-success" onClick={() => onAct(p.id, 'accept')}>✅ Accept</button>
              <button className="btn btn-sm" onClick={() => setRejecting(true)}>↩️ Reject</button>
            </div>
          ) : (
            <div className="flex gap8 wrap">
              <input className="search" style={{ flex: 1, minWidth: 220 }} placeholder="Reason, so FinAxis can fix it…" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
              <button className="btn btn-sm btn-danger" disabled={!reason.trim()} onClick={() => { onAct(p.id, 'reject', reason.trim()); setRejecting(false); setReason(''); }}>Send back</button>
              <button className="btn btn-sm" onClick={() => { setRejecting(false); setReason(''); }}>Cancel</button>
            </div>
          )}
        </div>
      )}

      {p.old_files && p.old_files.length > 0 && (
        <div className="pend-old">
          Previous (rejected):{' '}
          {p.old_files.map((f) => (
            <button key={f.id} className="link-file" onClick={() => downloadFile(`/partner/pendency-files/${f.id}`, f.file_name)}>{f.file_name}</button>
          ))}
        </div>
      )}
      <PendencyTimeline events={p.events} />

      {onDelete && (p.status === 'open' || p.status === 'rejected') && (
        <div style={{ marginTop: 10 }}>
          <button className="btn btn-sm btn-danger" onClick={() => onDelete(p.id)} title="Remove this request (it disappears for FinAxis too)">🗑 Delete request</button>
        </div>
      )}

      </div>)}
    </div>
  );
}

interface RaiseRow { title: string; desc: string; dueDate: string }

function RaiseModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { error, success } = useToast();
  const [cases, setCases] = useState<PartnerCase[]>([]);
  const [caseId, setCaseId] = useState('');
  const [rows, setRows] = useState<RaiseRow[]>([{ title: '', desc: '', dueDate: '' }]);
  const [saving, setSaving] = useState(false);
  const [parsing, setParsing] = useState(false);
  useEffect(() => { api.get<PartnerCase[]>('/partner/cases').then(setCases).catch(() => {}); }, []);

  // upload a list file (Excel/CSV/PDF/Word/scan) → server parses it → pre-fill the rows for review
  const parseList = async (file: File | null | undefined) => {
    if (!file) return;
    setParsing(true);
    try {
      const r = await uploadFiles<{ items: { title: string; description?: string; due_date?: string | null }[]; count: number; note?: string }>('/partner/pendencies/parse-list', [file]);
      if (r.count > 0) {
        const parsed = r.items.map((it) => ({ title: it.title || '', desc: it.description || '', dueDate: it.due_date || '' }));
        setRows((cur) => cur.every((x) => !x.title.trim() && !x.desc.trim()) ? parsed : [...cur.filter((x) => x.title.trim()), ...parsed]);
        success(`Found ${r.count} document${r.count === 1 ? '' : 's'} — review and raise`);
      } else { error(r.note || 'No document list found in that file'); }
    } catch (e: any) { error(e.message || 'Could not read that file'); }
    finally { setParsing(false); }
  };

  const addRow = () => setRows((r) => [...r, { title: '', desc: '', dueDate: '' }]);
  const removeRow = (i: number) => setRows((r) => r.filter((_, idx) => idx !== i));
  const patchRow = (i: number, field: keyof RaiseRow, val: string) => setRows((r) => r.map((row, idx) => idx === i ? { ...row, [field]: val } : row));
  const validCount = rows.filter((r) => r.title.trim()).length;

  const submit = async () => {
    const items = rows.filter((r) => r.title.trim()).map((r) => ({ title: r.title.trim(), description: r.desc.trim(), due_date: r.dueDate || null }));
    if (!caseId || !items.length) { error('Pick a case and add at least one document'); return; }
    setSaving(true);
    try {
      const r = await api.post<{ count: number }>('/partner/pendencies/bulk', { case_id: Number(caseId), items });
      success(`Raised ${r.count} pendenc${r.count === 1 ? 'y' : 'ies'}`);
      onDone();
    } catch (e: any) { error(e.message); setSaving(false); }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 620 }}>
        <div className="modal-head"><h3>Raise document pendencies</h3><button className="btn btn-sm" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          <div className="form-row"><label>Case *</label>
            <select value={caseId} onChange={(e) => setCaseId(e.target.value)}>
              <option value="">Select a case…</option>
              {cases.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.client_name}</option>)}
            </select>
          </div>
          <div className="flex" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <label style={{ fontWeight: 600, fontSize: 13 }}>Documents you need *</label>
            <label className="btn btn-sm" style={{ cursor: parsing ? 'default' : 'pointer', margin: 0 }} title="Excel, CSV, PDF, Word, or a scan">
              <input type="file" accept=".xlsx,.csv,.txt,.pdf,.docx,image/*" hidden disabled={parsing}
                onChange={(e) => { parseList(e.target.files?.[0]); e.currentTarget.value = ''; }} />
              {parsing ? 'Reading…' : '⬆ Upload a list'}
            </label>
          </div>
          {rows.map((row, i) => (
            <div className="pp-raise-row" key={i}>
              <div className="pp-raise-top">
                <input className="pp-raise-title" value={row.title} onChange={(e) => patchRow(i, 'title', e.target.value)} placeholder="e.g. Latest 6-month bank statement" autoFocus={i === 0} />
                <input className="pp-raise-date" type="date" value={row.dueDate} onChange={(e) => patchRow(i, 'dueDate', e.target.value)} title="Needed by (optional)" />
                {rows.length > 1 && <button className="btn btn-sm pp-raise-rm" onClick={() => removeRow(i)} title="Remove this document" aria-label="Remove">✕</button>}
              </div>
              <textarea rows={2} value={row.desc} onChange={(e) => patchRow(i, 'desc', e.target.value)} placeholder="Details — account, period, format… (optional)" />
            </div>
          ))}
          <button className="btn btn-sm" onClick={addRow} style={{ marginTop: 2 }}>+ Add another document</button>
          <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>A per-document “Needed by” date sets its SLA deadline; otherwise FinAxis has 48h to respond.</div>
          {cases.length === 0 && <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>No cases have been shared with you yet. FinAxis must share a case before you can raise a pendency on it.</div>}
          <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={saving} onClick={submit}>{saving ? 'Raising…' : `Raise ${validCount || ''} pendenc${validCount === 1 ? 'y' : 'ies'}`.replace('  ', ' ')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

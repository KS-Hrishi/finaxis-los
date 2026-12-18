import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, downloadFile } from '../api';
import { Spinner } from '../components';
import { useToast } from '../Toast';
import { OnePagerData } from '../OnePagerData';

// Standalone One Pager generator (sidebar → One Pager). Creates a lender-facing One Pager
// for a client WITHOUT needing a case — pick (or add) a client, fill the sections, print.
// All data is client-scoped, so anything entered here carries over automatically if the
// client later gets a real case.

export default function OnePagerTool() {
  const [clients, setClients] = useState<any[] | null>(null);
  const [done, setDone] = useState<any[] | null>(null); // clients that already have One Pager data
  const [params, setParams] = useSearchParams();
  const clientId = Number(params.get('client')) || 0;
  const [client, setClient] = useState<any>(null);
  const [showNew, setShowNew] = useState(false);
  const [q, setQ] = useState('');
  const { error } = useToast();

  const downloadWord = (id: number, name: string) =>
    downloadFile(`/clients/${id}/one-pager.docx`, `One Pager - ${name}.docx`)
      .catch(() => error('Could not generate the Word file'));

  const loadList = () => Promise.all([
    api.get<any[]>('/clients').then(setClients),
    api.get<any[]>('/one-pagers').then(setDone).catch(() => setDone([])),
  ]);
  useEffect(() => { loadList(); }, []);

  const loadClient = () => {
    if (!clientId) { setClient(null); return; }
    setClient(null);
    api.get<any>(`/clients/${clientId}`).then(setClient).catch(() => setClient(null));
  };
  useEffect(() => { loadClient(); }, [clientId]);

  if (!clients) return <Spinner />;

  const pick = (id: number) => setParams(id ? { client: String(id) } : {});
  const newestCase = client?.cases?.length ? client.cases[client.cases.length - 1] : null;

  // One search filters both the dropdown and the in-progress list (name / industry / constitution).
  const term = q.trim().toLowerCase();
  const matches = (r: any) => !term ||
    [r.name, r.industry, r.constitution].some((s: any) => (s || '').toLowerCase().includes(term));
  const options = clients.filter((cl) => matches(cl) || cl.id === clientId); // never hide the picked one
  const doneRows = (done || []).filter(matches);

  return (
    <div>
      <div className="card card-pad" style={{ marginBottom: 18 }}>
        <div className="flex-between wrap">
          <div style={{ flex: 1, minWidth: 260 }}>
            <div className="section-title" style={{ margin: 0 }}>One Pager Generator</div>
            <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>
              Build a lender-facing One Pager for any client — no case needed. Everything you enter is
              saved on the client and carries over if a case is opened later.
            </div>
            <div className="flex gap8 wrap" style={{ marginTop: 12 }}>
              <div className="form-row" style={{ flex: '1 1 280px', maxWidth: 480, margin: 0 }}>
                <label>Client</label>
                <select value={clientId || ''} onChange={(e) => pick(Number(e.target.value))}>
                  <option value="">{term && !options.length ? '— no clients match —' : '— select a client —'}</option>
                  {options.map((cl) => (
                    <option key={cl.id} value={cl.id}>
                      {cl.name}{cl.industry ? ` — ${cl.industry}` : ''}{cl.case_count ? ` (${cl.case_count} case${cl.case_count > 1 ? 's' : ''})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-row" style={{ flex: '1 1 220px', maxWidth: 340, margin: 0 }}>
                <label>Search</label>
                <input
                  type="search" value={q} onChange={(e) => setQ(e.target.value)}
                  placeholder="Filter by name / industry…"
                />
                {!!term && (
                  <div className="faint" style={{ fontSize: 11.5, marginTop: 4 }}>
                    {options.length} of {clients.length} client{clients.length === 1 ? '' : 's'} match
                  </div>
                )}
              </div>
            </div>
          </div>
          <button className="btn" onClick={() => setShowNew(true)}>+ New client</button>
        </div>
        {newestCase && (
          <div className="muted" style={{ fontSize: 12, marginTop: 10 }}>
            This client already has case <Link to={`/cases/${newestCase.id}?tab=onepager`}>{newestCase.code}</Link> —
            its 📄 One Pager tab edits the same data and composes the loan requirement from the case.
          </div>
        )}
      </div>

      {!clientId && done && done.length > 0 && (
        <div className="card card-pad" style={{ marginBottom: 18 }}>
          <div className="section-title">One Pagers already in progress</div>
          <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
            Clients with One Pager data captured. Open to continue editing, or print the document directly.
          </div>
          {!doneRows.length && (
            <div className="muted" style={{ fontSize: 12.5 }}>No One Pager in progress matches “{q.trim()}”.</div>
          )}
          {!!doneRows.length && (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Client</th><th>Sections filled</th><th className="num">Last entry</th><th></th>
                </tr>
              </thead>
              <tbody>
                {doneRows.map((r) => (
                  <tr key={r.id}>
                    <td style={{ fontWeight: 550 }}>
                      {r.name}
                      <div className="faint" style={{ fontSize: 11.5 }}>{[r.constitution, r.industry].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td>
                      <div className="flex gap8 wrap" style={{ fontSize: 11.5 }}>
                        {!!r.profile_bits && <span className="ul-chip ok">Profile</span>}
                        {!!r.fin_years && <span className="ul-chip ok">Financials ({r.fin_years} FY)</span>}
                        {!!r.gst_fys && <span className="ul-chip ok">GST ({r.gst_fys} FY)</span>}
                        {!!r.collaterals && <span className="ul-chip ok">Collateral ({r.collaterals})</span>}
                        {!!r.buyers && <span className="ul-chip ok">Buyers ({r.buyers})</span>}
                        {!!r.suppliers && <span className="ul-chip ok">Suppliers ({r.suppliers})</span>}
                        {!!r.loans && <span className="ul-chip ok">Loans ({r.loans})</span>}
                        {!!r.bureaus && <span className="ul-chip ok">Bureau ({r.bureaus})</span>}
                      </div>
                    </td>
                    <td className="num">{r.last_entry_at ? new Date(r.last_entry_at).toLocaleDateString('en-IN') : '—'}</td>
                    <td className="right nowrap">
                      <button className="btn btn-sm" onClick={() => pick(r.id)}>Open</button>{' '}
                      <button className="btn btn-sm" title="Download as an editable Word (.docx) file"
                        onClick={() => downloadWord(r.id, r.name)}>⬇ Word</button>{' '}
                      <Link className="btn btn-sm btn-primary" to={`/clients/${r.id}/document/one-pager`}>🖨 Print</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </div>
      )}
      {!clientId && done && done.length === 0 && (
        <div className="empty">Pick a client above (or add a new one) to start their One Pager.</div>
      )}
      {!!clientId && !client && <Spinner />}
      {!!clientId && client && <OnePagerData client={client} reload={loadClient} />}

      {showNew && (
        <NewClientModal
          onClose={() => setShowNew(false)}
          onCreated={(cl) => { setShowNew(false); loadList().then(() => pick(cl.id)); }}
        />
      )}
    </div>
  );
}

function NewClientModal({ onClose, onCreated }: { onClose: () => void; onCreated: (cl: any) => void }) {
  const [f, setF] = useState<any>({ name: '', constitution: 'Pvt Ltd', industry: '', contact_person: '', mobile: '' });
  const [saving, setSaving] = useState(false);
  const { success, error } = useToast();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    if (!f.name.trim()) { error('Client name is required'); return; }
    setSaving(true);
    try {
      const cl = await api.post<any>('/clients', f);
      success(`${cl.name} created`);
      onCreated(cl);
    } catch (e: any) { error(e.message); setSaving(false); }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
        <div className="modal-head"><h3>New client</h3><button className="btn btn-sm" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          <div className="form-row" style={{ marginBottom: 10 }}>
            <label>Client / firm name *</label>
            <input value={f.name} onChange={set('name')} placeholder="e.g. Shree Ganesh Polymers Pvt Ltd" autoFocus />
          </div>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div className="form-row">
              <label>Constitution</label>
              <select value={f.constitution} onChange={set('constitution')}>
                {['Pvt Ltd', 'LLP', 'Partnership', 'Proprietorship', 'Public Ltd'].map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="form-row">
              <label>Industry</label>
              <input value={f.industry} onChange={set('industry')} placeholder="e.g. Plastics" />
            </div>
            <div className="form-row">
              <label>Contact person</label>
              <input value={f.contact_person} onChange={set('contact_person')} />
            </div>
            <div className="form-row">
              <label>Mobile</label>
              <input value={f.mobile} onChange={set('mobile')} />
            </div>
          </div>
          <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? 'Creating…' : 'Create client'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

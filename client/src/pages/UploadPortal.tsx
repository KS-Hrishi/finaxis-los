import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, uploadFiles, fmtBytes, fmtDate } from '../api';
import { useToast } from '../Toast';

// A standalone, NO-LOGIN page. A client opens a staff-generated link and uploads documents
// straight into the case checklist. It only ever talks to /api/public/upload/:token, which the
// server scopes to this link's case + requested rows and the client's own files.
interface PFile { id: number; file_name: string; file_size: number; uploaded_at: string }
interface PItem { document_id: number; doc_type: string; files: PFile[] }
interface PView { firm: string; client_name: string; note: string | null; expires_at: string | null; items: PItem[] }

export default function UploadPortal() {
  const { token = '' } = useParams();
  const { success, error, confirm } = useToast();
  const [data, setData] = useState<PView | null>(null);
  const [loading, setLoading] = useState(true);
  const [gone, setGone] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const inputs = useRef<Record<number, HTMLInputElement | null>>({});

  const load = async () => {
    try { setData(await api.get<PView>(`/public/upload/${token}`)); setGone(''); }
    catch (e: any) { setGone(e.message || 'This upload link is no longer active.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [token]);

  const upload = async (docId: number, files: FileList | null) => {
    if (!files || !files.length) return;
    setBusy(docId);
    try {
      const v = await uploadFiles<PView>(`/public/upload/${token}/documents/${docId}/files`, files);
      setData(v);
      success(`Uploaded ${files.length} file${files.length === 1 ? '' : 's'}`);
    } catch (e: any) { error(e.message || 'Upload failed'); }
    finally { setBusy(null); if (inputs.current[docId]) inputs.current[docId]!.value = ''; }
  };

  const removeFile = async (docId: number, fileId: number) => {
    const ok = await confirm({ message: 'Remove this file?', confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    try { await api.del(`/public/upload/${token}/files/${fileId}`); await load(); success('File removed'); }
    catch (e: any) { error(e.message || 'Could not remove the file'); }
  };

  if (loading) return <div className="app-loading"><div className="spinner" /></div>;

  if (gone) return (
    <div className="ul-wrap">
      <div className="ul-card ul-center">
        <div className="ul-logo">FinAxis</div>
        <h2>Link unavailable</h2>
        <p className="muted">{gone}</p>
        <p className="muted" style={{ fontSize: 13 }}>Please contact FinAxis for a new upload link.</p>
      </div>
    </div>
  );

  const done = data!.items.filter((i) => i.files.length > 0).length;
  return (
    <div className="ul-wrap">
      <header className="ul-head">
        <div className="ul-logo">{data!.firm}</div>
        <div className="ul-sub">Secure document upload</div>
      </header>

      <div className="ul-card">
        <h2 style={{ margin: '0 0 2px' }}>Documents for {data!.client_name}</h2>
        <p className="muted" style={{ marginTop: 0, fontSize: 13.5 }}>
          Please upload the documents requested below. {data!.expires_at && <>This link is valid until <b>{fmtDate(data!.expires_at)}</b>.</>}
        </p>
        {data!.note && <div className="ul-note">{data!.note}</div>}
        <div className="ul-progress">{done} of {data!.items.length} uploaded</div>
      </div>

      {data!.items.map((it) => (
        <div className="ul-card ul-item" key={it.document_id}>
          <div className="ul-item-head">
            <div style={{ fontWeight: 600 }}>{it.doc_type}</div>
            <span className={`ul-chip ${it.files.length ? 'ok' : 'need'}`}>{it.files.length ? '✅ Uploaded' : '⏳ Needed'}</span>
          </div>

          {it.files.length > 0 && (
            <div className="ul-files">
              {it.files.map((f) => (
                <div className="ul-file" key={f.id}>
                  <a href={`/api/public/upload/${token}/files/${f.id}`}>📎 {f.file_name}</a>
                  <span className="faint">({fmtBytes(f.file_size)})</span>
                  <button className="ul-x" title="Remove" onClick={() => removeFile(it.document_id, f.id)}>✕</button>
                </div>
              ))}
            </div>
          )}

          <label className="btn btn-sm ul-upload">
            <input type="file" multiple hidden ref={(el) => { inputs.current[it.document_id] = el; }}
              accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx" disabled={busy === it.document_id}
              onChange={(e) => upload(it.document_id, e.target.files)} />
            {busy === it.document_id ? 'Uploading…' : it.files.length ? '+ Add more files' : '⬆ Upload files'}
          </label>
        </div>
      ))}

      <footer className="ul-foot">Your files are sent securely to {data!.firm}. Only the requested documents are shared.</footer>
    </div>
  );
}

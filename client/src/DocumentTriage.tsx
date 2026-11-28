import { useEffect, useRef, useState } from 'react';
import { api, uploadFiles } from './api';
import { useToast } from './Toast';

// A staged file awaiting the user's confirmation of its detected type.
interface StItem {
  staging_id: number; file_name: string; source: string;
  suggested_canonical: string | null; suggested_doc_type: string | null;
  confidence: number; band: 'high' | 'medium' | 'low'; signals: string[];
  readable: number; reason: string | null;
}

const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.tif,.tiff,.doc,.docx,.xls,.xlsx,.txt,.csv,.zip';
const ALLOWED_EXT = /\.(pdf|jpe?g|png|webp|tiff?|bmp|gif|docx?|xlsx?|txt|csv|zip)$/i;
const MAX_BATCH = 150;
const PENDING = '__PENDING__';
const UNCLASSIFIED = 'Needs review / Unclassified';

// Re-wrap a File so its name carries the relative folder path (a strong classification signal).
const withPath = (f: File, path: string) => {
  try { return new File([f], path || f.name, { type: f.type, lastModified: f.lastModified }); } catch { return f; }
};

// Gather every file from a drop — including the contents of dropped folders (recursively).
async function collectFiles(dt: DataTransfer): Promise<File[]> {
  const items = dt.items;
  const entries: any[] = [];
  if (items && items.length && (items[0] as any).webkitGetAsEntry) {
    for (let i = 0; i < items.length; i++) { const e = (items[i] as any).webkitGetAsEntry?.(); if (e) entries.push(e); }
  }
  if (!entries.length) return Array.from(dt.files || []);   // browser without the entry API → loose files only
  const out: File[] = [];
  const walk = async (entry: any): Promise<void> => {
    if (entry.isFile) {
      await new Promise<void>((res) => entry.file((f: File) => { out.push(withPath(f, (entry.fullPath || '').replace(/^\//, ''))); res(); }, () => res()));
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      let batch: any[];
      do {
        batch = await new Promise<any[]>((res) => reader.readEntries((e: any[]) => res(e), () => res([])));
        for (const child of batch) await walk(child);
      } while (batch.length > 0);
    }
  };
  for (const e of entries) await walk(e);
  return out;
}

// Upload any files / a ZIP → the system suggests a folder for each → the user confirms → files.
export function DocumentTriage({ caseId, docTypes, onClose, onDone }: {
  caseId: number; docTypes: string[]; onClose: () => void; onDone: () => Promise<void> | void;
}) {
  const { success, error } = useToast();
  const [phase, setPhase] = useState<'pick' | 'reading' | 'review'>('pick');
  const [batchId, setBatchId] = useState('');
  const [items, setItems] = useState<StItem[]>([]);
  const [choice, setChoice] = useState<Record<number, string>>({});
  const [filing, setFiling] = useState(false);
  const [dragging, setDragging] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const initialChoice = (it: StItem) => (it.reason === 'ocr_pending' ? PENDING : it.suggested_doc_type || '__UNCLASSIFIED__');

  const upload = async (files: FileList | File[] | null) => {
    if (!files || !files.length) return;
    setPhase('reading');
    try {
      const r = await uploadFiles<{ batch_id: string; items: StItem[]; ocr: boolean }>(`/cases/${caseId}/documents/classify`, files);
      setBatchId(r.batch_id);
      setItems(r.items);
      setChoice(Object.fromEntries(r.items.map((it) => [it.staging_id, initialChoice(it)])));
      setPhase('review');
      if (r.ocr) startPolling(r.batch_id);
    } catch (e: any) { error(e.message || 'Could not read the files'); setPhase('pick'); }
  };

  // a hidden folder picker (webkitdirectory set via ref — React has no typed prop)
  const folderInput = useRef<HTMLInputElement | null>(null);
  const setFolderRef = (el: HTMLInputElement | null) => { folderInput.current = el; if (el) { el.setAttribute('webkitdirectory', ''); el.setAttribute('directory', ''); } };

  // keep only documents (drop videos/junk/hidden) + cap the batch, then classify
  const uploadFiltered = async (files: File[]) => {
    let docs = files.filter((f) => ALLOWED_EXT.test(f.name) && !f.name.startsWith('.') && f.size > 0);
    if (!docs.length) { error('No supported documents found. Add PDF, images, Word, Excel, txt, or a ZIP.'); return; }
    if (docs.length > MAX_BATCH) { error(`Found ${docs.length} files — sorting the first ${MAX_BATCH}; add the rest in another batch.`); docs = docs.slice(0, MAX_BATCH); }
    // carry the folder path into the filename (folder-picker files have webkitRelativePath)
    docs = docs.map((f) => { const rel = (f as any).webkitRelativePath as string; return rel ? withPath(f, rel) : f; });
    await upload(docs);
  };

  const startPolling = (bid: string) => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      try {
        const r = await api.get<{ items: StItem[] }>(`/cases/${caseId}/documents/staging/${bid}`);
        setItems(r.items);
        setChoice((prev) => {
          const next = { ...prev };
          for (const it of r.items) if (it.reason !== 'ocr_pending' && next[it.staging_id] === PENDING) next[it.staging_id] = it.suggested_doc_type || '__UNCLASSIFIED__';
          return next;
        });
        if (!r.items.some((it) => it.reason === 'ocr_pending') && pollRef.current) clearInterval(pollRef.current);
      } catch { /* keep polling */ }
    }, 1500);
  };
  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  const confirm = async () => {
    setFiling(true);
    try {
      const decisions = items.map((it) => ({ staging_id: it.staging_id, doc_type: choice[it.staging_id] === PENDING ? '__UNCLASSIFIED__' : choice[it.staging_id] }));
      const r = await api.post<{ filed: number; rows_created: number }>(`/cases/${caseId}/documents/file-batch`, { batch_id: batchId, decisions });
      success(`Filed ${r.filed} document${r.filed === 1 ? '' : 's'}${r.rows_created ? ` · ${r.rows_created} new folder${r.rows_created === 1 ? '' : 's'}` : ''}`);
      await onDone();
    } catch (e: any) { error(e.message); setFiling(false); }
  };

  const cancel = async () => {
    if (batchId) { try { await api.del(`/cases/${caseId}/documents/staging/${batchId}`); } catch { /* best effort */ } }
    onClose();
  };

  const options = (it: StItem) => {
    const extra = it.suggested_doc_type && !docTypes.includes(it.suggested_doc_type) ? [it.suggested_doc_type] : [];
    return [...new Set([...docTypes, ...extra])];
  };
  const pending = items.filter((it) => it.reason === 'ocr_pending').length;
  const reasonText = (r: string | null) => r === 'image' ? 'Scan — couldn’t read' : r === 'office' ? 'Word/Excel — pick manually' : r === 'unreadable' ? 'Unreadable — pick manually' : '';

  return (
    <div className="modal-backdrop" onClick={cancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 720 }}>
        <div className="modal-head">
          <h3>Upload &amp; auto-sort documents</h3>
          <button className="btn btn-sm" onClick={cancel}>✕</button>
        </div>
        <div className="modal-body">
          {phase === 'pick' && (
            <>
              <label className={`dt-drop ${dragging ? 'over' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={async (e) => { e.preventDefault(); setDragging(false); uploadFiltered(await collectFiles(e.dataTransfer)); }}>
                <input type="file" multiple accept={ACCEPT} hidden onChange={(e) => { uploadFiltered(Array.from(e.target.files || [])); e.currentTarget.value = ''; }} />
                <div className="dt-drop-ico">📥</div>
                <div style={{ fontWeight: 600 }}>Drop files, a folder, or a .zip here — or click to choose files</div>
                <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>PDF, images, Word, Excel, txt, a ZIP, or a whole folder. We’ll detect each document’s type and suggest where it goes — you confirm before anything is filed.</div>
              </label>
              <input type="file" multiple hidden ref={setFolderRef} onChange={(e) => { uploadFiltered(Array.from(e.target.files || [])); e.currentTarget.value = ''; }} />
              <div className="dt-or">or <button type="button" className="linklike" onClick={() => folderInput.current?.click()}>choose a whole folder</button></div>
            </>
          )}

          {phase === 'reading' && (
            <div className="dt-reading"><div className="spinner" /><div style={{ marginTop: 10 }}>Reading your documents…</div></div>
          )}

          {phase === 'review' && (
            <>
              <div className="muted" style={{ fontSize: 13, marginBottom: 10 }}>
                Review the detected type for each file, then file them. {pending > 0 && <b>{pending} still being read…</b>} Nothing is saved until you click <b>File documents</b>.
              </div>
              <div className="table-wrap">
                <table className="data dt-table">
                  <thead><tr><th>File</th><th>Confidence</th><th>File into…</th></tr></thead>
                  <tbody>
                    {items.map((it) => {
                      const isPending = it.reason === 'ocr_pending';
                      return (
                        <tr key={it.staging_id}> 
                          <td>
                            <div style={{ fontWeight: 550, wordBreak: 'break-word' }}>{it.file_name}</div>
                            {it.source?.startsWith('zip:') && <span className="dt-badge">zip</span>}
                            {!isPending && it.reason && <span className="faint" style={{ fontSize: 11 }}> {reasonText(it.reason)}</span>}
                          </td>
                          <td>
                            {isPending ? <span className="faint" style={{ fontSize: 12 }}>⏳ Reading…</span>
                              : it.readable ? <span className={`dt-conf ${it.band}`} title={it.signals?.join(', ')}>{it.band}</span>
                              : <span className="faint" style={{ fontSize: 12 }}>—</span>}
                          </td>
                          <td>
                            <select className="dt-select" disabled={isPending} value={choice[it.staging_id] ?? '__UNCLASSIFIED__'}
                              onChange={(e) => setChoice((c) => ({ ...c, [it.staging_id]: e.target.value }))}>
                              {isPending && <option value={PENDING}>Reading…</option>}
                              {options(it).map((o) => (
                                <option key={o} value={o}>{o}{docTypes.includes(o) ? '' : '  (new folder)'}</option>
                              ))}
                              <option value="__UNCLASSIFIED__">{UNCLASSIFIED}</option>
                              <option value="__SKIP__">— Skip this file —</option>
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody> 
                </table>
              </div>
              <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
                <button className="btn" onClick={cancel}>Cancel</button>
                <button className="btn btn-primary" disabled={filing} onClick={confirm}>
                  {filing ? 'Filing…' : `File ${items.length} document${items.length === 1 ? '' : 's'}`}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

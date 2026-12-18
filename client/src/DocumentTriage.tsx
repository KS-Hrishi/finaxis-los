import { useState, useRef } from 'react';
import { api, uploadFiles } from './api';
import { useToast } from './Toast';

// Bulk upload: drop files / a folder / a ZIP → everything is staged → the user assigns
// each file to a checklist folder → File documents. Auto-classification was removed on
// request — the person sorting is the person who knows the documents.

interface StItem {
  staging_id: number; file_name: string; source: string;
}

const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.tif,.tiff,.doc,.docx,.xls,.xlsx,.txt,.csv,.zip';
const ALLOWED_EXT = /\.(pdf|jpe?g|png|webp|tiff?|bmp|gif|docx?|xlsx?|txt|csv|zip)$/i;
const MAX_BATCH = 150;
const UNCLASSIFIED = 'Needs review / Unclassified';

// Re-wrap a File so its name carries the relative folder path (kept visible to the user).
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

  const upload = async (files: FileList | File[] | null) => {
    if (!files || !files.length) return;
    setPhase('reading');
    try {
      const r = await uploadFiles<{ batch_id: string; items: StItem[] }>(`/cases/${caseId}/documents/classify`, files);
      setBatchId(r.batch_id);
      setItems(r.items);
      setChoice(Object.fromEntries(r.items.map((it) => [it.staging_id, '__UNCLASSIFIED__'])));
      setPhase('review');
    } catch (e: any) { error(e.message || 'Could not upload the files'); setPhase('pick'); }
  };

  // a hidden folder picker (webkitdirectory set via ref — React has no typed prop)
  const folderInput = useRef<HTMLInputElement | null>(null);
  const setFolderRef = (el: HTMLInputElement | null) => { folderInput.current = el; if (el) { el.setAttribute('webkitdirectory', ''); el.setAttribute('directory', ''); } };

  // keep only documents (drop videos/junk/hidden) + cap the batch
  const uploadFiltered = async (files: File[]) => {
    let docs = files.filter((f) => ALLOWED_EXT.test(f.name) && !f.name.startsWith('.') && f.size > 0);
    if (!docs.length) { error('No supported documents found. Add PDF, images, Word, Excel, txt, or a ZIP.'); return; }
    if (docs.length > MAX_BATCH) { error(`Found ${docs.length} files — taking the first ${MAX_BATCH}; add the rest in another batch.`); docs = docs.slice(0, MAX_BATCH); }
    // carry the folder path into the filename (folder-picker files have webkitRelativePath)
    docs = docs.map((f) => { const rel = (f as any).webkitRelativePath as string; return rel ? withPath(f, rel) : f; });
    await upload(docs);
  };

  const confirm = async () => {
    setFiling(true);
    try {
      const decisions = items.map((it) => ({ staging_id: it.staging_id, doc_type: choice[it.staging_id] || '__UNCLASSIFIED__' }));
      const r = await api.post<{ filed: number; rows_created: number }>(`/cases/${caseId}/documents/file-batch`, { batch_id: batchId, decisions });
      success(`Filed ${r.filed} document${r.filed === 1 ? '' : 's'}${r.rows_created ? ` · ${r.rows_created} new folder${r.rows_created === 1 ? '' : 's'}` : ''}`);
      await onDone();
    } catch (e: any) { error(e.message); setFiling(false); }
  };

  const cancel = async () => {
    if (batchId) { try { await api.del(`/cases/${caseId}/documents/staging/${batchId}`); } catch { /* best effort */ } }
    onClose();
  };

  // bulk helper: point every still-unassigned file at one folder in a click
  const assignAll = (label: string) => {
    if (!label) return;
    setChoice((c) => {
      const next = { ...c };
      for (const it of items) if (next[it.staging_id] === '__UNCLASSIFIED__') next[it.staging_id] = label;
      return next;
    });
  };

  return (
    <div className="modal-backdrop" onClick={cancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 720 }}>
        <div className="modal-head">
          <h3>Bulk upload documents</h3>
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
                <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>PDF, images, Word, Excel, txt, a ZIP, or a whole folder. You’ll assign each file to a checklist folder before anything is filed.</div>
              </label>
              <input type="file" multiple hidden ref={setFolderRef} onChange={(e) => { uploadFiltered(Array.from(e.target.files || [])); e.currentTarget.value = ''; }} />
              <div className="dt-or">or <button type="button" className="linklike" onClick={() => folderInput.current?.click()}>choose a whole folder</button></div>
            </>
          )}

          {phase === 'reading' && (
            <div className="dt-reading"><div className="spinner" /><div style={{ marginTop: 10 }}>Uploading…</div></div>
          )}

          {phase === 'review' && (
            <>
              <div className="muted" style={{ fontSize: 13, marginBottom: 10 }}>
                Pick a folder for each file. Nothing is saved until you click <b>File documents</b>.
              </div>
              <div className="flex gap8 wrap" style={{ alignItems: 'center', marginBottom: 10, fontSize: 12.5 }}>
                <span className="muted">Put all unassigned files into:</span>
                <select className="dt-select" defaultValue="" onChange={(e) => { assignAll(e.target.value); e.currentTarget.value = ''; }}>
                  <option value="">— choose a folder —</option>
                  {docTypes.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              </div>
              <div className="table-wrap">
                <table className="data dt-table">
                  <thead><tr><th>File</th><th>File into…</th></tr></thead>
                  <tbody>
                    {items.map((it) => (
                      <tr key={it.staging_id}>
                        <td>
                          <div style={{ fontWeight: 550, wordBreak: 'break-word' }}>{it.file_name}</div>
                          {it.source?.startsWith('zip:') && <span className="dt-badge">zip</span>}
                        </td>
                        <td>
                          <select className="dt-select" value={choice[it.staging_id] ?? '__UNCLASSIFIED__'}
                            onChange={(e) => setChoice((c) => ({ ...c, [it.staging_id]: e.target.value }))}>
                            {docTypes.map((o) => <option key={o} value={o}>{o}</option>)}
                            <option value="__UNCLASSIFIED__">{UNCLASSIFIED}</option>
                            <option value="__SKIP__">— Skip this file —</option>
                          </select>
                        </td>
                      </tr>
                    ))}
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

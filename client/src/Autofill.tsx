import { useRef, useState } from 'react';
import { uploadFile } from './api';

// KYC autofill. Upload a text-based PDF (GST certificate, incorporation certificate,
// Udyam, ITR…) → the server reads its text and suggests field values. Nothing is
// applied automatically — the user picks which suggestions to accept.

interface Field { value: string; confidence: string; note: string; }
interface Result { ok: boolean; fields?: Record<string, Field>; detected_count?: number; message?: string; snippet?: string; }

// which detected keys map onto which form field, and a friendly label
const MAP: { key: string; label: string }[] = [
  { key: 'name', label: 'Client name' },
  { key: 'constitution', label: 'Constitution' },
  { key: 'pan', label: 'PAN' },
  { key: 'gstin', label: 'GSTIN' },
  { key: 'udyam', label: 'Udyam' },
  { key: 'cin', label: 'CIN' },
  { key: 'address', label: 'Address' },
];

const CONF_COLOR: Record<string, string> = { high: 'var(--l-green)', medium: 'var(--l-orange)', low: 'var(--text-faint)' };

// `onApply` receives {formKey: value} the parent merges into its form.
export function AutofillPanel({ onApply, applicable }: { onApply: (values: Record<string, string>) => void; applicable: string[] }) {
  const [state, setState] = useState<'idle' | 'reading' | 'done'>('idle');
  const [result, setResult] = useState<Result | null>(null);
  const [fileName, setFileName] = useState('');
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const inputRef = useRef<HTMLInputElement>(null);

  const onFile = async (file?: File | null) => {
    if (!file) return;
    setFileName(file.name); setState('reading'); setResult(null);
    try {
      const r = await uploadFile<Result>('/extract', file);
      setResult(r);
      // pre-tick every detected field that this form can actually use
      const initial: Record<string, boolean> = {};
      for (const m of MAP) if (r.fields?.[m.key] && applicable.includes(m.key)) initial[m.key] = true;
      setPicked(initial);
      setState('done');
    } catch (e: any) {
      setResult({ ok: false, message: e.message || 'Could not read the document' });
      setState('done');
    }
  };

  const apply = () => {
    if (!result?.fields) return;
    const values: Record<string, string> = {};
    for (const m of MAP) if (picked[m.key] && result.fields[m.key]) values[m.key] = result.fields[m.key].value;
    onApply(values);
    reset();
  };
  const reset = () => { setState('idle'); setResult(null); setFileName(''); setPicked({}); if (inputRef.current) inputRef.current.value = ''; };

  const usable = MAP.filter((m) => result?.fields?.[m.key] && applicable.includes(m.key));

  return (
    <div className="autofill">
      <input ref={inputRef} type="file" hidden accept=".pdf" onChange={(e) => onFile(e.target.files?.[0])} />

      {state === 'idle' && (
        <button type="button" className="autofill-drop" onClick={() => inputRef.current?.click()}>
          <span className="af-icon">📄</span>
          <span><b>Autofill from a document</b><br />
            <span className="faint">Upload a GST certificate, incorporation certificate or Udyam — we'll read the details</span>
          </span>
        </button>
      )}

      {state === 'reading' && <div className="autofill-status">Reading <b>{fileName}</b>…</div>}

      {state === 'done' && result && (
        <div className="autofill-result">
          {!result.ok || !usable.length ? (
            <div className="autofill-msg">
              {result.message || 'No usable details found in this document.'}
              <button type="button" className="btn btn-sm" style={{ marginLeft: 8 }} onClick={reset}>Try another</button>
            </div>
          ) : (
            <>
              <div className="af-head">
                <b>Found in {fileName}</b>
                <span className="faint">tick what to fill in — always review before saving</span>
              </div>
              <div className="af-list">
                {usable.map((m) => {
                  const f = result.fields![m.key];
                  return (
                    <label key={m.key} className="af-row">
                      <input type="checkbox" checked={!!picked[m.key]} onChange={(e) => setPicked((p) => ({ ...p, [m.key]: e.target.checked }))} />
                      <span className="af-label">{m.label}</span>
                      <span className="af-value">{f.value}</span>
                      <span className="af-conf" style={{ color: CONF_COLOR[f.confidence] }} title={f.note}>{f.confidence}</span>
                    </label>
                  );
                })}
              </div>
              <div className="af-actions">
                <button type="button" className="btn btn-sm" onClick={reset}>Cancel</button>
                <button type="button" className="btn btn-sm btn-primary" onClick={apply} disabled={!Object.values(picked).some(Boolean)}>
                  Fill selected ({Object.values(picked).filter(Boolean).length})
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

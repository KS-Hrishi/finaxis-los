import { useState } from 'react';
import { api } from './api';

// `forced` = the user was given a temporary password and must set their own.
// In that mode the modal cannot be dismissed and there is no way past it.
export function ChangePasswordModal({ onClose, forced = false }: { onClose: () => void; forced?: boolean }) {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (next !== confirm) { setErr('The two new passwords do not match'); return; }
    if (next.length < 8) { setErr('New password must be at least 8 characters'); return; }
    setSaving(true);
    try {
      await api.post('/auth/change-password', { current_password: cur, new_password: next });
      setDone(true);
    } catch (e: any) { setErr(e.message); setSaving(false); }
  };

  return (
    <div className="modal-backdrop" onClick={forced ? undefined : onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
        <div className="modal-head">
          <h3>{forced ? 'Set your password' : 'Change password'}</h3>
          {!forced && <button className="btn btn-sm" onClick={onClose}>✕</button>}
        </div>
        <div className="modal-body">
          {done ? (
            <>
              <div style={{ background: 'var(--l-green-bg)', color: 'var(--l-green)', padding: 12, borderRadius: 8, fontSize: 13.5, fontWeight: 500 }}>
                ✅ Password updated. Use your new password next time you sign in.
              </div>
              <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
                <button className="btn btn-primary" onClick={onClose}>Done</button>
              </div>
            </>
          ) : (
            <form onSubmit={submit}>
              {forced && (
                <div style={{ background: 'var(--l-yellow-bg)', color: 'var(--l-yellow)', padding: 11, borderRadius: 8, fontSize: 13, marginBottom: 14, fontWeight: 500 }}>
                  🔑 You're signed in with a temporary password. Please choose your own before continuing.
                </div>
              )}
              {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
              <div className="form-row"><label>{forced ? 'Temporary password' : 'Current password'}</label>
                <input type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoFocus />
              </div>
              <div className="form-row"><label>New password <span className="faint">(min 8 characters)</span></label>
                <input type="password" value={next} onChange={(e) => setNext(e.target.value)} />
              </div>
              <div className="form-row"><label>Confirm new password</label>
                <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              </div>
              <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
                {!forced && <button type="button" className="btn" onClick={onClose}>Cancel</button>}
                <button className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : forced ? 'Set password & continue' : 'Change password'}</button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

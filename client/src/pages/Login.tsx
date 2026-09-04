import { useState } from 'react';
import { useAuth } from '../auth';

export default function Login() {
  const { login, error } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try { await login(email, password); } catch { /* handled in context */ } finally { setBusy(false); }
  };

  return (
    <div className="login-wrap">
      <div className="login-brand">
        <div className="login-brand-inner">
          <div style={{ marginBottom: 30 }}>
            <img src="/finaxis-logo.png" alt="FinAxis — Wealth & Finance" className="login-logo" />
            <div style={{ fontSize: 11, letterSpacing: '.12em', opacity: .55, textTransform: 'uppercase', marginTop: 12 , marginLeft: 35}}>Loan Origination System</div>
          </div>
          <h1 style={{ fontSize: 30, lineHeight: 1.25, fontWeight: 700, marginBottom: 16 }}>Working Capital<br />Case Management</h1>
          <p style={{ opacity: .7, fontSize: 15, maxWidth: 360, lineHeight: 1.6 }}>
            Track every loan case from lead to disbursement across a 39-stage workflow — with SLA traffic-lights, and complete pipeline visibility.
          </p>
          <div className="login-stats">
            <div><div className="n">39</div><div className="l">Workflow stages</div></div>
            <div><div className="n">7</div><div className="l">SLA statuses</div></div>
            <div><div className="n">100%</div><div className="l">Audit trail</div></div>
          </div>
        </div>
      </div>

      <div className="login-form-side">
        <form className="login-card" onSubmit={submit}>
          {/* the branded pane is hidden on phones — show the logo here instead */}
          <div className="login-mobile-brand">
            <img src="/finaxis-logo.png" alt="FinAxis — Wealth & Finance" />
          </div> 
          <h2 style={{ fontSize: 22, marginBottom: 4 }}>Sign in</h2>
          <p className="muted" style={{ marginBottom: 22, fontSize: 13.5 }}>Access your loan case dashboard</p>

          {error && <div className="login-error">{error}</div>}

          <div className="form-row"><label>Email</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@finaxis.co.in" autoFocus />
          </div>
          <div className="form-row"><label>Password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password" />
          </div>

          <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', padding: 11, marginTop: 4 }} disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>

          <div className="login-demo faint" style={{ fontSize: 12.5, textAlign: 'center' }}>
            Forgotten your password? Ask your administrator to reset it.
          </div>
        </form>
      </div>
    </div>
  );
}

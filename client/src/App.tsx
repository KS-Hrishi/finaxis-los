import { useEffect, useState } from 'react';
import { Routes, Route, NavLink, useLocation, Navigate } from 'react-router-dom';
import { StoreProvider } from './store';
import { AuthProvider, useAuth } from './auth';
import { ToastProvider } from './Toast';
import { NotificationBell } from './Notifications';
import { ChangePasswordModal } from './ChangePassword';
import { api } from './api';
import Login from './pages/Login';
import UploadPortal from './pages/UploadPortal';
import Dashboard from './pages/Dashboard';
import Cases from './pages/Cases';
import Kanban from './pages/Kanban';
import CaseDetail from './pages/CaseDetail';
import CasePrint from './pages/CasePrint';
import CaseDocument from './pages/CaseDocument';
import Clients from './pages/Clients';
import Queries from './pages/Queries';
import Reports from './pages/Reports';
import Workflow from './pages/Workflow';
import Users from './pages/Users';
import Connectors from './pages/Connectors';
import PartnerPortal from './pages/PartnerPortal';
import PartnerInbox from './pages/PartnerInbox';
import OnePagerTool from './pages/OnePagerTool';

// Inline Bootstrap Icons (MIT) — kept as inline SVG (not the npm package or a CDN link)
// so the sidebar icons stay dependency-free and work offline on-prem. currentColor lets
// them inherit the nav link colour (muted / white / active) automatically.
const ICONS: Record<string, JSX.Element> = {
  dashboard: (<>
    <path d="M8 4a.5.5 0 0 1 .5.5V6a.5.5 0 0 1-1 0V4.5A.5.5 0 0 1 8 4M3.732 5.732a.5.5 0 0 1 .707 0l.915.914a.5.5 0 1 1-.708.708l-.914-.915a.5.5 0 0 1 0-.707M2 10a.5.5 0 0 1 .5-.5h1.586a.5.5 0 0 1 0 1H2.5A.5.5 0 0 1 2 10m9.5 0a.5.5 0 0 1 .5-.5h1.5a.5.5 0 0 1 0 1H12a.5.5 0 0 1-.5-.5m.754-4.246a.39.39 0 0 0-.527-.02L7.547 9.31a.91.91 0 1 0 1.302 1.258l3.434-4.297a.39.39 0 0 0-.029-.518z" />
    <path fillRule="evenodd" d="M0 10a8 8 0 1 1 15.547 2.661c-.442 1.253-1.845 1.602-2.932 1.25C11.309 13.488 9.475 13 8 13c-1.474 0-3.31.488-4.615.911-1.087.352-2.49.003-2.932-1.25A8 8 0 0 1 0 10m8-7a7 7 0 0 0-6.603 9.329c.203.575.923.876 1.68.63C4.397 12.533 6.358 12 8 12s3.604.532 4.923.96c.757.245 1.477-.056 1.68-.631A7 7 0 0 0 8 3" />
  </>),
  cases: (<path d="M1 3.5A1.5 1.5 0 0 1 2.5 2h2.764c.958 0 1.76.56 2.311 1.184C7.985 3.648 8.48 4 9 4h4.5A1.5 1.5 0 0 1 15 5.5v7a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 1 12.5zM2.5 3a.5.5 0 0 0-.5.5V6h12v-.5a.5.5 0 0 0-.5-.5H9c-.964 0-1.71-.629-2.174-1.154C6.374 3.334 5.82 3 5.264 3zM14 7H2v5.5a.5.5 0 0 0 .5.5h11a.5.5 0 0 0 .5-.5z" />),
  kanban: (<>
    <path d="M13.5 1a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1zm-11-1a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V2a2 2 0 0 0-2-2z" />
    <path d="M6.5 3a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1zm-4 0a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1zm8 0a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1z" />
  </>),
  clients: (<>
    <path d="M4 2.5a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5zm3 0a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5zm3.5-.5a.5.5 0 0 0-.5.5v1a.5.5 0 0 0 .5.5h1a.5.5 0 0 0 .5-.5v-1a.5.5 0 0 0-.5-.5zM4 5.5a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5zM7.5 5a.5.5 0 0 0-.5.5v1a.5.5 0 0 0 .5.5h1a.5.5 0 0 0 .5-.5v-1a.5.5 0 0 0-.5-.5zm2.5.5a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5zM4.5 8a.5.5 0 0 0-.5.5v1a.5.5 0 0 0 .5.5h1a.5.5 0 0 0 .5-.5v-1a.5.5 0 0 0-.5-.5zm2.5.5a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5zm3.5-.5a.5.5 0 0 0-.5.5v1a.5.5 0 0 0 .5.5h1a.5.5 0 0 0 .5-.5v-1a.5.5 0 0 0-.5-.5z" />
    <path d="M2 1a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1zm11 0H3v14h3v-2.5a.5.5 0 0 1 .5-.5h3a.5.5 0 0 1 .5.5V15h3z" />
  </>),
  queries: (<>
    <path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14m0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16" />
    <path d="M5.255 5.786a.237.237 0 0 0 .241.247h.825c.138 0 .248-.113.266-.25.09-.656.54-1.134 1.342-1.134.686 0 1.314.343 1.314 1.168 0 .635-.374.927-.965 1.371-.673.489-1.206 1.06-1.168 1.987l.003.217a.25.25 0 0 0 .25.246h.811a.25.25 0 0 0 .25-.25v-.105c0-.718.273-.927 1.01-1.486.609-.463 1.244-.977 1.244-2.056 0-1.511-1.276-2.241-2.673-2.241-1.267 0-2.655.59-2.75 2.286m1.557 5.763c0 .533.425.927 1.01.927.609 0 1.028-.394 1.028-.927 0-.552-.42-.94-1.029-.94-.584 0-1.009.388-1.009.94" />
  </>),
  reports: (<path fillRule="evenodd" d="M0 0h1v15h15v1H0zm10 3.5a.5.5 0 0 1 .5-.5h4a.5.5 0 0 1 .5.5v4a.5.5 0 0 1-1 0V4.9l-3.613 4.417a.5.5 0 0 1-.74.037L7.06 6.767l-3.656 5.027a.5.5 0 0 1-.808-.588l4-5.5a.5.5 0 0 1 .758-.06l2.609 2.61L13.445 4H10.5a.5.5 0 0 1-.5-.5" />),
  workflow: (<>
    <path d="M8 4.754a3.246 3.246 0 1 0 0 6.492 3.246 3.246 0 0 0 0-6.492M5.754 8a2.246 2.246 0 1 1 4.492 0 2.246 2.246 0 0 1-4.492 0" />
    <path d="M9.796 1.343c-.527-1.79-3.065-1.79-3.592 0l-.094.319a.873.873 0 0 1-1.255.52l-.292-.16c-1.64-.892-3.433.902-2.54 2.541l.159.292a.873.873 0 0 1-.52 1.255l-.319.094c-1.79.527-1.79 3.065 0 3.592l.319.094a.873.873 0 0 1 .52 1.255l-.16.292c-.892 1.64.901 3.434 2.541 2.54l.292-.159a.873.873 0 0 1 1.255.52l.094.319c.527 1.79 3.065 1.79 3.592 0l.094-.319a.873.873 0 0 1 1.255-.52l.292.16c1.64.893 3.434-.902 2.54-2.541l-.159-.292a.873.873 0 0 1 .52-1.255l.319-.094c1.79-.527 1.79-3.065 0-3.592l-.319-.094a.873.873 0 0 1-.52-1.255l.16-.292c.893-1.64-.902-3.433-2.541-2.54l-.292.159a.873.873 0 0 1-1.255-.52zm-2.633.283c.246-.835 1.428-.835 1.674 0l.094.319a1.873 1.873 0 0 0 2.693 1.115l.291-.16c.764-.415 1.6.42 1.184 1.185l-.159.292a1.873 1.873 0 0 0 1.116 2.692l.318.094c.835.246.835 1.428 0 1.674l-.319.094a1.873 1.873 0 0 0-1.115 2.693l.16.291c.415.764-.42 1.6-1.185 1.184l-.291-.159a1.873 1.873 0 0 0-2.693 1.116l-.094.318c-.246.835-1.428.835-1.674 0l-.094-.319a1.873 1.873 0 0 0-2.692-1.115l-.292.16c-.764.415-1.6-.42-1.184-1.185l.159-.291A1.873 1.873 0 0 0 1.945 8.93l-.319-.094c-.835-.246-.835-1.428 0-1.674l.319-.094A1.873 1.873 0 0 0 3.06 4.377l-.16-.292c-.415-.764.42-1.6 1.185-1.184l.292.159a1.873 1.873 0 0 0 2.692-1.115z" />
  </>),
  users: (<path d="M15 14s1 0 1-1-1-4-5-4-5 3-5 4 1 1 1 1zm-7.978-1L7 12.996c.001-.264.167-1.03.76-1.72C8.312 10.629 9.282 10 11 10c1.717 0 2.687.63 3.24 1.276.593.69.758 1.457.76 1.72l-.008.002-.014.002zM11 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4m3-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0M6.936 9.28a6 6 0 0 0-1.23-.247A7 7 0 0 0 5 9c-4 0-5 3-5 4q0 1 1 1h4.216A2.24 2.24 0 0 1 5 13c0-1.01.377-2.042 1.09-2.904.243-.294.526-.569.846-.816M4.92 10A5.5 5.5 0 0 0 4 13H1c0-.26.164-1.03.76-1.724.545-.636 1.492-1.256 3.16-1.275ZM1.5 5.5a3 3 0 1 1 6 0 3 3 0 0 1-6 0m3-2a2 2 0 1 0 0 4 2 2 0 0 0 0-4" />),
  inbox: (<path d="M4.98 1a.5.5 0 0 0-.39.188L1.54 5H6a.5.5 0 0 1 .5.5 1.5 1.5 0 0 0 3 0A.5.5 0 0 1 10 5h4.46l-3.05-3.812A.5.5 0 0 0 11.02 1zm9.954 5H10.45a2.5 2.5 0 0 1-4.9 0H1.066l.32 2.562A.5.5 0 0 0 1.884 9h12.234a.5.5 0 0 0 .496-.438zM3.809.563A1.5 1.5 0 0 1 4.981 0h6.038a1.5 1.5 0 0 1 1.172.563l3.7 4.625a.5.5 0 0 1 .105.374l-.39 3.124A1.5 1.5 0 0 1 14.117 10H1.883A1.5 1.5 0 0 1 .394 8.686l-.39-3.124a.5.5 0 0 1 .106-.374zM.125 11.17A.5.5 0 0 1 .5 11H6a.5.5 0 0 1 .5.5 1.5 1.5 0 0 0 3 0 .5.5 0 0 1 .5-.5h5.5a.5.5 0 0 1 .496.562l-.39 3.124A1.5 1.5 0 0 1 14.117 16H1.883a1.5 1.5 0 0 1-1.489-1.314l-.39-3.124a.5.5 0 0 1 .121-.393zm.941.83.32 2.562a.5.5 0 0 0 .497.438h12.234a.5.5 0 0 0 .496-.438l.32-2.562H10.45a2.5 2.5 0 0 1-4.9 0z" />),
  connectors: (<>
    <path d="M4.715 6.542 3.343 7.914a3 3 0 1 0 4.243 4.243l1.828-1.829A3 3 0 0 0 8.586 5.5L8 6.086a1 1 0 0 0-.154.199 2 2 0 0 1 .861 3.337L6.88 11.45a2 2 0 1 1-2.83-2.83l.793-.792a4 4 0 0 1-.128-1.287z" />
    <path d="M6.586 4.672A3 3 0 0 0 7.414 9.5l.775-.776a2 2 0 0 1-.896-3.346L9.12 3.55a2 2 0 1 1 2.83 2.83l-.793.792c.112.42.155.855.128 1.287l1.372-1.372a3 3 0 1 0-4.243-4.243z" />
  </>),
  onepager: (<>
    <path d="M5.5 7a.5.5 0 0 0 0 1h5a.5.5 0 0 0 0-1zM5 9.5a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 0 1h-5a.5.5 0 0 1-.5-.5m0 2a.5.5 0 0 1 .5-.5h2a.5.5 0 0 1 0 1h-2a.5.5 0 0 1-.5-.5" />
    <path d="M9.5 0H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V4.5zm0 1v2A1.5 1.5 0 0 0 11 4.5h2V14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1z" />
  </>),
};

function Icon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 16 16" width="17" height="17" fill="currentColor" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

const NAV = [
  { section: 'Overview' },
  { to: '/', label: 'Dashboard', icon: 'dashboard', end: true },
  { to: '/cases', label: 'Cases', icon: 'cases' },
  { to: '/kanban', label: 'Kanban Board', icon: 'kanban' },
  { section: 'Operations' },
  { to: '/clients', label: 'Clients', icon: 'clients' },
  { to: '/queries', label: 'Query Management', icon: 'queries', badgeKey: 'queries' },
  { to: '/partner-inbox', label: 'Partner Inbox', icon: 'inbox', badgeKey: 'pendencies' },
  { to: '/reports', label: 'Reports & MIS', icon: 'reports' },
  { to: '/workflow', label: 'Workflow & SLA', icon: 'workflow' },
  { to: '/one-pager', label: 'One Pager', icon: 'onepager' },
  { section: 'Administration', perm: 'manageUsers' },
  { to: '/admin/users', label: 'User Management', icon: 'users', perm: 'manageUsers' },
  { to: '/admin/connectors', label: 'Connectors', icon: 'connectors', perm: 'manageUsers' },
];

const titles: Record<string, string> = {
  '/': 'CEO Dashboard', '/cases': 'Case Management', '/kanban': 'Kanban Board',
  '/clients': 'Client Profiles', '/queries': 'Query Management', '/partner-inbox': 'Partner Inbox', '/reports': 'Reports & MIS', '/workflow': 'Workflow & SLA Configuration',
  '/one-pager': 'One Pager Generator',
  '/admin/users': 'User Management',
  '/admin/connectors': 'Connectors',
};

function Sidebar({ open, onNavigate }: { open: boolean; onNavigate: () => void }) {
  const [openQueries, setOpenQueries] = useState<number>(0);
  const [inboxCount, setInboxCount] = useState<number>(0);
  const { perms } = useAuth();
  useEffect(() => {
    api.get<any[]>('/queries?status=open').then((q) => setOpenQueries(q.length)).catch(() => {});
    api.get<any>('/pendencies/inbox').then((r) => setInboxCount(r.needs_action || 0)).catch(() => {});
  }, []);
  const visible = NAV.filter((item: any) => !item.perm || (perms as any)[item.perm]);
  return (
    <aside className={`sidebar ${open ? 'open' : ''}`}>
      <div className="brand">
        <img src="/finaxis-logo.png" alt="FinAxis — Wealth & Finance" className="brand-logo" />
      </div>
      <nav className="nav">
        {visible.map((item, i) =>
          item.section ? (
            <div key={i} className="nav-section">{item.section}</div>
          ) : (
            <NavLink key={item.to} to={item.to!} end={item.end} onClick={onNavigate}>
              <span className="ico"><Icon name={item.icon!} /></span>
              <span>{item.label}</span>
              {item.badgeKey === 'queries' && openQueries > 0 && <span className="badge">{openQueries}</span>}
              {item.badgeKey === 'pendencies' && inboxCount > 0 && <span className="badge">{inboxCount}</span>}
            </NavLink>
          )
        )}
      </nav>
    </aside>
  );
}

// Light/dark toggle. The initial data-theme is set before paint by a script in index.html;
// this just flips it and remembers the choice.
function ThemeToggle() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'));
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('wc-theme', next); } catch { /* private mode */ }
  };
  return (
    <button className="btn btn-sm" onClick={toggle} title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} aria-label="Toggle dark mode">
      {theme === 'dark' ? '☀' : '☾'}
    </button>
  );
}

function Topbar({ onMenu }: { onMenu: () => void }) {
  const { user, logout } = useAuth();
  const [pwOpen, setPwOpen] = useState(false);
  const loc = useLocation();
  const title = loc.pathname.startsWith('/cases/') ? 'Case File' : titles[loc.pathname] || 'FinAxis LOS';
  const initials = user ? user.name.split(' ').map((n: string) => n[0]).slice(0, 2).join('') : '—';
  const allRoles = user?.roles?.length ? user.roles.join(' · ') : user?.role;
  return (
    <header className="topbar">
      <button className="hamburger" onClick={onMenu} aria-label="Open menu">☰</button>
      <div className="page-title">{title}</div>
      <div className="spacer" />
      <div className="role-switcher">
        <ThemeToggle />
        <NotificationBell />
        <div className="user-meta" style={{ textAlign: 'right' }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>{user?.name}</div>
          <div className="faint" style={{ fontSize: 11.5, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={allRoles}>{allRoles}</div>
        </div>
        <div className="avatar" title={allRoles}>{initials}</div>
        <button className="btn btn-sm" onClick={() => setPwOpen(true)} title="Change password">🔑</button>
        <button className="btn btn-sm sign-out" onClick={logout} title="Sign out">Sign out</button>
      </div>
      {pwOpen && <ChangePasswordModal onClose={() => setPwOpen(false)} />}
    </header>
  );
}

function Shell() {
  const { perms } = useAuth();
  const [navOpen, setNavOpen] = useState(false);
  const loc = useLocation();
  // close the mobile drawer whenever the route changes
  useEffect(() => { setNavOpen(false); }, [loc.pathname]);
  return (
    <div className={`app ${navOpen ? 'nav-open' : ''}`}>
      <Sidebar open={navOpen} onNavigate={() => setNavOpen(false)} />
      {navOpen && <div className="nav-backdrop" onClick={() => setNavOpen(false)} />}
      <div className="main">
        <Topbar onMenu={() => setNavOpen(true)} />
        <div className="content">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/cases" element={<Cases />} />
            <Route path="/cases/:id" element={<CaseDetail />} />
            <Route path="/cases/:id/print" element={<CasePrint />} />
            <Route path="/cases/:id/document/:type" element={<CaseDocument />} />
            <Route path="/kanban" element={<Kanban />} />
            <Route path="/clients" element={<Clients />} />
            <Route path="/clients/:id" element={<Clients />} />
            {/* standalone One Pager: client-scoped document (no case) + the generator tool */}
            <Route path="/clients/:id/document/one-pager" element={<CaseDocument standalone />} />
            <Route path="/one-pager" element={<OnePagerTool />} />
            <Route path="/queries" element={<Queries />} />
            <Route path="/partner-inbox" element={<PartnerInbox />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/workflow" element={<Workflow />} />
            {/* hiding the nav item isn't enough — guard the route itself so a
                direct URL can't render an admin screen for a non-admin */}
            <Route path="/admin/users" element={perms.manageUsers ? <Users /> : <Navigate to="/" replace />} />
            <Route path="/admin/connectors" element={perms.manageUsers ? <Connectors /> : <Navigate to="/" replace />} />
          </Routes>
        </div>
      </div>
    </div>
  );
}

function Gate() {
  const { user, ready, refresh } = useAuth();
  if (!ready) return <div className="app-loading"><div className="spinner" /></div>;
  if (!user) return <Login />;
  // Signed in with an admin-issued temporary password → nothing else until it's changed.
  if (user.must_change_password) {
    return (
      <div className="app-loading">
        <ChangePasswordModal forced onClose={() => { refresh(); }} />
      </div>
    );
  }
  // External connector-firm users get the scoped Partner Portal, never the internal app.
  if (user.roles?.includes('Partner')) return <PartnerPortal />;
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Routes>
        {/* Public, no-login client upload portal — sits outside AuthProvider/StoreProvider. */}
        <Route path="/upload/:token" element={<UploadPortal />} />
        <Route path="*" element={<AuthProvider><Gate /></AuthProvider>} />
      </Routes>
    </ToastProvider>
  );
}

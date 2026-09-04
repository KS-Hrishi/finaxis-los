import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, fmtDateTime } from './api';

export interface Notif {
  id: number; user_id: number; case_id: number | null; case_code?: string | null;
  type: string; severity: string; title: string; body: string; read: number; created_at: string;
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notif[]>([]);
  const [unread, setUnread] = useState(0);
  const nav = useNavigate();
  const ref = useRef<HTMLDivElement>(null);

  const load = () =>
    api.get<{ unread: number; items: Notif[] }>('/notifications')
      .then((r) => { setItems(r.items); setUnread(r.unread); })
      .catch(() => {});

  useEffect(() => {
    load();
    const t = setInterval(load, 60000); // poll every minute
    return () => clearInterval(t);
  }, []);

  // close when clicking outside
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const openItem = async (n: Notif) => {
    if (!n.read) { await api.patch(`/notifications/${n.id}`, { read: true }); load(); }
    if (n.case_id) { setOpen(false); nav(`/cases/${n.case_id}`); }
  };
  const markAll = async () => { await api.post('/notifications/read-all'); load(); };

  return (
    <div className="notif" ref={ref}>
      <button className="notif-btn" onClick={() => setOpen(!open)} title="Alerts">
        🔔
        {unread > 0 && <span className="notif-dot">{unread > 99 ? '99+' : unread}</span>}
      </button>

      {open && (
        <div className="notif-panel">
          <div className="notif-head">
            <b style={{ fontSize: 13.5 }}>Alerts</b>
            <div className="flex gap8">
              {unread > 0 && <button className="btn btn-sm" onClick={markAll}>Mark all read</button>}
            </div>
          </div>
          <div className="notif-list">
            {items.length === 0 && <div className="empty" style={{ padding: 28, fontSize: 13 }}>No alerts yet 🎉</div>}
            {items.map((n) => (
              <div key={n.id} className={`notif-item ${n.read ? '' : 'unread'} sev-${n.severity}`} onClick={() => openItem(n)}>
                {/* no icon column: rule titles already start with a contextual emoji
                    (kept there because titles double as email subjects) */}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="notif-title">{n.title}</div>
                  <div className="notif-body">{n.body}</div>
                  <div className="notif-time">{fmtDateTime(n.created_at)}{n.case_code ? ` · ${n.case_code}` : ''}</div>
                </div>
                {!n.read && <span className="notif-unread-dot" />}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

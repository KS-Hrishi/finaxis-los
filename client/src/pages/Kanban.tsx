import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, inrShort } from '../api';
import { KanbanColumn } from '../types';
import { LightDot, Spinner } from '../components';

export default function Kanban() {
  const [cols, setCols] = useState<KanbanColumn[] | null>(null);
  const nav = useNavigate();
  useEffect(() => { api.get<KanbanColumn[]>('/kanban').then(setCols); }, []);
  if (!cols) return <Spinner />;
  const total = cols.reduce((a, c) => a + c.cases.length, 0);

  return (
    <div>
      <div className="flex-between mb0" style={{ marginBottom: 16 }}>
        <div className="muted" style={{ fontSize: 13 }}>{total} active cases across 8 lanes · click a card to open the case file</div>
      </div>
      <div className="kanban">
        {cols.map((col) => {
          const value = col.cases.reduce((a, c) => a + (c.amount_sought || 0), 0);
          return (
            <div className="kanban-col" key={col.key}>
              <div className="kanban-col-head">
                <div>
                  <div className="t">{col.label}</div>
                  <div className="faint" style={{ fontSize: 11 }}>{inrShort(value)}</div>
                </div>
                <span className="c">{col.cases.length}</span>
              </div>
              <div className="kanban-body">
                {col.cases.map((c) => (
                  <div className="kanban-card" key={c.id} onClick={() => nav(`/cases/${c.id}`)} style={{ borderLeftColor: lightColor(c.light) }}>
                    <div className="kc-top">
                      <span className="code-link" style={{ fontSize: 12 }}>{c.code}</span>
                      <LightDot meta={c.light_meta} />
                    </div>
                    <div className="kc-client">{c.client_name}</div>
                    <div className="kc-stage">{c.stage_name}</div>
                    <div className="kc-foot">
                      <span>{inrShort(c.amount_sought)}</span>
                      <span>{c.rm_name || '—'} · {c.days_in_stage}d</span>
                    </div>
                  </div>
                ))}
                {col.cases.length === 0 && <div className="faint" style={{ textAlign: 'center', padding: 16, fontSize: 12 }}>Empty</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function lightColor(l: string) {
  return ({ critical: '#dc2626', delayed: '#ea580c', due_today: '#ca8a04', on_time: '#16a34a', client: '#374151', bank: '#2563eb', approval: '#9333ea', done: '#0891b2' } as any)[l] || '#0b5cad';
}

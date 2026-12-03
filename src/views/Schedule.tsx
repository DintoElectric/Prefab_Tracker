import { useState } from 'react';
import { mondayOf, iso, weekLabel } from '../data/model';
import { kindLabel, nextStatus, type QueueItem } from '../data/queue';
import { StatusTag } from '../lib/ui';
import '../styles/queue.css';
import { usePeople, Submitter } from '../lib/people';

// Every kind of ticket is dragged onto a build week the same way.
export function Schedule({ items, onSchedule, onAdvance, onOpen }: {
  items: QueueItem[];
  onSchedule: (item: QueueItem, week: string | null) => void;
  onAdvance: (item: QueueItem) => void;
  onOpen: (item: QueueItem) => void;
}) {
  const [dragOver, setDragOver] = useState<string | null>(null);
  const people = usePeople();
  const mon = mondayOf(new Date());
  const weeks = [0, 1, 2, 3].map(k => {
    const d = new Date(mon); d.setDate(d.getDate() + k * 7);
    const key = iso(d);
    return { key, label: (k === 0 ? 'This week · ' : k === 1 ? 'Next week · ' : '') + weekLabel(key) };
  });
  const weekKeys = weeks.map(w => w.key);
  const unscheduled = items.filter(r => r.status !== 'Closed' && (!r.week || !weekKeys.includes(r.week)));
  const keyOf = (r: QueueItem) => `${r.kind}:${r.id}`;

  const card = (r: QueueItem) => (
    <div key={keyOf(r)} className="sched-card" draggable data-kind={r.kind} data-id={r.id}
      style={{ borderLeft: `4px solid ${r.priority === 'Hot' ? 'var(--color-accent)' : 'var(--color-neutral-700)'}` }}
      onDragStart={e => { e.dataTransfer.setData('text/plain', keyOf(r)); e.dataTransfer.effectAllowed = 'move'; }}>
      <div className="row1">
        <span className="mono" style={{ fontSize: 12 }}>{r.id}</span>
        <span className={'kind-tag kind-' + r.kind}>{kindLabel(r.kind)}</span>
        <StatusTag s={r.status} />
      </div>
      <div className="job">{r.job}</div>
      <div className="meta">{r.size} · <Submitter people={people} name={r.by} username={r.byUser} subject={`${r.id} — ${r.job}`} compact /></div>
      <div className="acts">
        <button className="btn btn-secondary btn-xs" onClick={() => onOpen(r)}>{r.kind === 'request' ? 'Ticket' : 'Open'}</button>
        {r.status !== 'Closed' && (
          <button className="btn btn-primary btn-xs" onClick={() => onAdvance(r)}>→ {nextStatus(r.status)}</button>
        )}
      </div>
    </div>
  );

  const dropProps = (key: string | null) => ({
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); if (dragOver !== (key ?? 'unsched')) setDragOver(key ?? 'unsched'); },
    onDragLeave: () => { if (dragOver === (key ?? 'unsched')) setDragOver(null); },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(null);
      const k = e.dataTransfer.getData('text/plain');
      const item = items.find(r => keyOf(r) === k);
      if (item) onSchedule(item, key);
    }
  });

  // A week's load: how many tickets, and the catalog pieces among them.
  const load = (list: QueueItem[]) => {
    const pcs = list.reduce((a, r) => a + r.pcs, 0);
    return { pcs, text: `${list.length} ticket${list.length === 1 ? '' : 's'}${pcs ? ` · ${pcs} pcs` : ''}` };
  };

  return (
    <div className="cat-main">
      <div className="sched-hdr">
        <h2>Build schedule</h2>
        <span className="hint">Drag a request, pull sheet, wiremold or bend ticket onto a build week</span>
      </div>
      <div className="sched-row">
        <div className={'sched-col unsched' + (dragOver === 'unsched' ? ' over' : '')} data-week="unscheduled" {...dropProps(null)}>
          <div className="sched-col-hdr">
            <span className="t">Unscheduled</span>
            <span className="load">{load(unscheduled).text}</span>
          </div>
          <div className="sched-cards">{unscheduled.map(card)}</div>
        </div>
        {weeks.map(w => {
          const list = items.filter(r => r.week === w.key && r.status !== 'Closed');
          const l = load(list);
          return (
            <div key={w.key} className={'sched-col week' + (dragOver === w.key ? ' over' : '')} data-week={w.key} {...dropProps(w.key)}>
              <div className="sched-col-hdr">
                <span className="t">{w.label}</span>
                <span className={'load' + (l.pcs > 120 ? ' hotload' : '')}>{l.text}</span>
              </div>
              <div className="sched-cards">{list.map(card)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

import { useState } from 'react';
import { fmtDate } from '../data/model';
import { KINDS, kindLabel, nextStatus, type Kind, type QueueItem } from '../data/queue';
import { StatusTag, PrioTag } from '../lib/ui';
import '../styles/queue.css';
import { usePeople, Submitter } from '../lib/people';

// Every ticket prefab works from — catalog requests, wire pull sheets, wiremold
// and bend tickets — in one list, newest first, with a filter for one kind.
export function Queue({ items, isAdmin, onAdvance, onDelete, onOpen }: {
  items: QueueItem[];
  isAdmin: boolean;
  onAdvance: (item: QueueItem) => void;
  onDelete: (item: QueueItem) => void;
  onOpen: (item: QueueItem) => void;
}) {
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const people = usePeople();
  const [only, setOnly] = useState<Kind | 'all'>('all');
  const shown = only === 'all' ? items : items.filter(i => i.kind === only);
  const open = shown.filter(r => r.status !== 'Closed').length;
  const count = (k: Kind) => items.filter(i => i.kind === k && i.status !== 'Closed').length;

  return (
    <div className="queue-col">
      <div className="page-title-row">
        <h1 className="page-title">Incoming queue</h1>
        <span className="page-cap">{open} open · {shown.length} total</span>
      </div>

      <div className="q-filter noprint" role="group" aria-label="Show">
        <button type="button" className={'chip' + (only === 'all' ? ' sel' : '')} aria-pressed={only === 'all'}
          onClick={() => setOnly('all')}>All ({items.filter(i => i.status !== 'Closed').length} open)</button>
        {KINDS.map(k => (
          <button key={k.v} type="button" className={'chip' + (only === k.v ? ' sel' : '')} aria-pressed={only === k.v}
            onClick={() => setOnly(k.v)}>{k.label} ({count(k.v)})</button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="empty-card">
          <div className="t">The queue is clear</div>
          <div className="s">
            {only === 'all'
              ? 'Requests, wire pull sheets, wiremold and bend tickets from the field land here.'
              : `No ${KINDS.find(k => k.v === only)!.label.toLowerCase()} tickets yet.`}
          </div>
        </div>
      ) : (
        <div className="tbl-scroll">
          <table className="queue-table">
            <thead>
              <tr>
                <th style={{ width: 104 }}>Ticket</th>
                <th style={{ width: 96 }}>Type</th>
                <th style={{ minWidth: 260 }}>Job</th>
                <th style={{ width: 170 }}>Submitted by</th>
                <th style={{ width: 92 }}>Needed</th>
                <th style={{ width: 132 }}>Size</th>
                <th style={{ width: 100 }}>Priority</th>
                <th style={{ width: 116 }}>Status</th>
                <th style={{ width: 226 }} />
              </tr>
            </thead>
            <tbody>
              {shown.map(r => {
                const key = `${r.kind}:${r.id}`;
                const closed = r.status === 'Closed';
                return (
                  <tr key={key} data-kind={r.kind}>
                    <td className="mono">{r.id}</td>
                    <td><span className={'kind-tag kind-' + r.kind}>{kindLabel(r.kind)}</span></td>
                    <td className="job">
                      <div className="n">{r.job}</div>
                      {r.spec && <div className="spec-tag">Spec: {r.spec}</div>}
                      <div className="s">{r.summary}</div>
                    </td>
                    <td><Submitter people={people} name={r.by} username={r.byUser} subject={`${r.id} — ${r.job}`} stacked /></td>
                    <td>{fmtDate(r.needBy)}</td>
                    <td>{r.size}</td>
                    <td><PrioTag p={r.priority} /></td>
                    <td><StatusTag s={r.status} /></td>
                    <td>
                      <div className="q-actions">
                        <button className="btn btn-secondary btn-sm" onClick={() => onOpen(r)}>
                          {r.kind === 'request' ? 'Build ticket' : 'Open'}
                        </button>
                        {closed
                          ? <span className="q-complete">Complete</span>
                          : <button className="btn btn-primary btn-sm btn-adv" onClick={() => onAdvance(r)}>→ {nextStatus(r.status)}</button>}
                        {isAdmin && (
                          <button
                            className={'btn btn-secondary btn-sm btn-del' + (confirmDel === key ? ' confirm' : '')}
                            onClick={() => {
                              if (confirmDel === key) { setConfirmDel(null); onDelete(r); }
                              else setConfirmDel(key);
                            }}
                            onBlur={() => { if (confirmDel === key) setConfirmDel(null); }}>
                            {confirmDel === key ? 'Confirm' : 'Delete'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

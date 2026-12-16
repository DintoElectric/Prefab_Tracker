import { useState } from 'react';
import { mondayOf, iso, weekLabel } from '../data/model';
import { kindLabel, type QueueItem } from '../data/queue';
import { fulfilledAt, weeksOf, weekEntry, predatesHistory } from '../data/history';
import { StatusTag } from '../lib/ui';
import { TicketHistory, fmtShort } from '../lib/History';
import '../styles/queue.css';
import '../styles/history.css';

const WEEKS = 4;
const addWeeks = (mondayIso: string, n: number) => {
  const d = new Date(mondayIso + 'T00:00:00');
  d.setDate(d.getDate() + n * 7);
  return iso(d);
};

// The schedule looking backwards: every ticket on every week it was ever
// scheduled for, including the weeks it was moved off.
export function History({ items, onOpen }: {
  items: QueueItem[];
  onOpen: (item: QueueItem) => void;
}) {
  const thisWeek = iso(mondayOf(new Date()));
  const latestFirst = addWeeks(thisWeek, 1 - WEEKS);   // this week in the right-hand column
  const [first, setFirst] = useState(latestFirst);
  const [find, setFind] = useState('');
  const [openKey, setOpenKey] = useState<string | null>(null);

  const q = find.trim().toLowerCase();
  const shown = q ? items.filter(i => `${i.id} ${i.job} ${i.by}`.toLowerCase().includes(q)) : items;
  const weeks = Array.from({ length: WEEKS }, (_, i) => addWeeks(first, i));

  const card = (r: QueueItem, week: string) => {
    const e = weekEntry(r, week);
    const key = `${week}:${r.kind}:${r.id}`;
    const done = fulfilledAt(r);
    const open = openKey === key;
    return (
      <div key={key} className={'hs-card' + (e.here ? '' : ' gone')} data-kind={r.kind} data-id={r.id}>
        <div className="row1">
          <span className="mono">{r.id}</span>
          <span className={'kind-tag kind-' + r.kind}>{kindLabel(r.kind)}</span>
          {e.here && <StatusTag s={r.status} />}
        </div>
        <div className="job">{r.job}</div>
        <div className="meta">{r.size} · {r.by}</div>

        {!e.here && (
          <div className="hs-flag moved">
            {e.movedTo ? `Moved to ${weekLabel(e.movedTo)}` : e.unscheduled ? 'Taken off the schedule' : 'Moved'}
            {e.changedAt && <span> on {fmtShort(e.changedAt)}</span>}
          </div>
        )}
        {e.here && e.movedFrom && (
          <div className="hs-flag from">
            Moved from {weekLabel(e.movedFrom)}{e.changedAt && <span> on {fmtShort(e.changedAt)}</span>}
          </div>
        )}
        {e.here && (done
          ? <div className="hs-flag done">Fulfilled {fmtShort(done)}</div>
          : r.status === 'Ready' || r.status === 'Closed'
            ? <div className="hs-flag done">Fulfilled · date not recorded</div>
            : <div className={'hs-flag ' + (week < thisWeek ? 'late' : 'open')}>{week < thisWeek ? 'Not fulfilled' : 'Open'}</div>)}

        <div className="acts">
          <button className="btn btn-secondary btn-xs" aria-expanded={open} onClick={() => setOpenKey(open ? null : key)}>
            {open ? 'Hide history' : 'History'}
          </button>
          <button className="btn btn-secondary btn-xs" onClick={() => onOpen(r)}>{r.kind === 'request' ? 'Ticket' : 'Open'}</button>
        </div>
        {open && <TicketHistory ticket={r} />}
      </div>
    );
  };

  const older = shown.some(predatesHistory);

  return (
    <div className="cat-main">
      <div className="sched-hdr">
        <h2>Schedule history</h2>
        <div className="hs-nav">
          <button className="btn btn-secondary btn-sm" onClick={() => setFirst(addWeeks(first, -WEEKS))}>← Earlier</button>
          <button className="btn btn-secondary btn-sm" onClick={() => setFirst(latestFirst)} disabled={first === latestFirst}>Current</button>
          <button className="btn btn-secondary btn-sm" onClick={() => setFirst(addWeeks(first, WEEKS))}>Later →</button>
          <input className="input" type="date" aria-label="Go to the week of" value={first}
            onChange={ev => { if (ev.target.value) setFirst(iso(mondayOf(new Date(ev.target.value + 'T00:00:00')))); }} />
          <input className="input hs-find" type="search" placeholder="Find ticket, job or name" value={find}
            onChange={ev => setFind(ev.target.value)} />
        </div>
        {older && <span className="hint">Tickets sent before history was kept show only the week they are on now.</span>}
      </div>
      <div className="sched-row">
        {weeks.map(week => {
          const list = shown.filter(r => weeksOf(r).includes(week));
          const here = list.filter(r => r.week === week);
          const done = here.filter(r => r.status === 'Ready' || r.status === 'Closed').length;
          const moved = list.length - here.length;
          return (
            <div key={week} className={'sched-col week' + (week === thisWeek ? ' now' : '')} data-week={week}>
              <div className="sched-col-hdr">
                <span className="t">{week === thisWeek ? 'This week · ' : ''}{weekLabel(week)}, {week.slice(0, 4)}</span>
                <span className="load">{done}/{here.length} fulfilled{moved ? ` · ${moved} moved` : ''}</span>
              </div>
              <div className="sched-cards">
                {list.length === 0 && <div className="hs-empty">{q ? 'No matches' : 'Nothing scheduled'}</div>}
                {list.map(r => card(r, week))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

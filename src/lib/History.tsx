import { weekLabel } from '../data/model';
import { historyOf, predatesHistory, fulfilledAt, type HistoryEvent, type Tracked } from '../data/history';
import '../styles/history.css';

export const fmtStamp = (s: string) =>
  new Date(s).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
export const fmtShort = (s: string) => new Date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

const wk = (w: string) => `week of ${weekLabel(w)}`;

export function eventText(e: HistoryEvent): string {
  if (e.type === 'submitted') return 'Submitted';
  if (e.type === 'status') return `Status: ${e.from} → ${e.to}`;
  if (!e.from) return `Scheduled for ${wk(e.to!)}`;
  if (!e.to) return `Taken off the schedule (was ${wk(e.from)})`;
  return `Moved from ${wk(e.from)} to ${wk(e.to)}`;
}

// The ticket's own record of every step, oldest first.
export function TicketHistory({ ticket }: { ticket: Tracked }) {
  const events = historyOf(ticket);
  const done = fulfilledAt(ticket);
  return (
    <div className="th">
      <div className="th-hd">
        <span className="t">History</span>
        {done && <span className="f">Fulfilled {fmtStamp(done)}</span>}
      </div>
      <ol>
        {events.map((e, i) => (
          <li key={i} className={'th-' + e.type}>
            <span className="d">{fmtStamp(e.at)}</span>
            <span className="x">{eventText(e)}</span>
            <span className="w">{e.by}</span>
          </li>
        ))}
      </ol>
      {predatesHistory(ticket) && (
        <div className="th-note">Sent before history was kept, so earlier schedule changes are not listed.</div>
      )}
    </div>
  );
}

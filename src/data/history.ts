// The dated history of a ticket: submitted, scheduled, moved, built. Written by
// the server on every change (netlify/functions), read by the ticket screens and
// the History calendar. Pure functions, so both sides share the same rules.

export interface HistoryEvent {
  at: string;                 // ISO date and time of the change
  by: string;                 // display name of whoever made it
  type: 'submitted' | 'week' | 'status';
  from?: string | null;       // previous week (Monday) or status
  to?: string | null;         // new week (Monday) or status
}

// What every kind of ticket has in common, as far as history goes.
export interface Tracked {
  status: string;
  week?: string | null;
  createdAt?: string;
  by?: string;
  history?: HistoryEvent[];
}

const DONE = ['Ready', 'Closed'];   // fulfilled once it reaches Ready

// Appends what changed between `before` and the record as it is now. A change
// that changes nothing (a card dropped back on its own week) records nothing.
export function logChange(rec: Tracked, before: { status: string; week?: string | null }, by: string, at = new Date().toISOString()) {
  const events: HistoryEvent[] = [];
  const was = before.week || null, now = rec.week || null;
  if (was !== now) events.push({ at, by, type: 'week', from: was, to: now });
  if (before.status !== rec.status) events.push({ at, by, type: 'status', from: before.status, to: rec.status });
  if (events.length) rec.history = [...(rec.history || []), ...events];
}

export const submittedEvent = (by: string, at: string): HistoryEvent => ({ at, by, type: 'submitted' });

// The history to show. Tickets sent before history was kept have no
// "submitted" entry, but they do know when they were sent.
export function historyOf(t: Tracked): HistoryEvent[] {
  const events = t.history || [];
  if (events.some(e => e.type === 'submitted') || !t.createdAt) return events;
  return [submittedEvent(t.by || '', t.createdAt), ...events];
}

export const predatesHistory = (t: Tracked) => !(t.history || []).some(e => e.type === 'submitted');

// When the ticket was fulfilled: the last time it went from not done to done.
// Null if it is not done now (including one stepped back from Ready).
export function fulfilledAt(t: Tracked): string | null {
  if (!DONE.includes(t.status)) return null;
  const hit = [...(t.history || [])].reverse()
    .find(e => e.type === 'status' && DONE.includes(e.to || '') && !DONE.includes(e.from || ''));
  return hit ? hit.at : null;
}

// Every week this ticket has ever been on the schedule.
export function weeksOf(t: Tracked): string[] {
  const set = new Set<string>();
  if (t.week) set.add(t.week);
  for (const e of t.history || []) {
    if (e.type !== 'week') continue;
    if (e.from) set.add(e.from);
    if (e.to) set.add(e.to);
  }
  return [...set].sort();
}

// How the ticket stands as seen from one week it has been on.
export interface WeekEntry {
  here: boolean;                  // still on this week
  movedFrom: string | null;       // the week it came from, if it was moved in
  movedTo: string | null;         // the week it went to, if it was moved out
  unscheduled: boolean;           // taken off the schedule from this week
  changedAt: string | null;       // when it moved in (here) or out (not here)
}

export function weekEntry(t: Tracked, week: string): WeekEntry {
  const moves = (t.history || []).filter(e => e.type === 'week');
  const here = (t.week || null) === week;
  const last = [...moves].reverse().find(e => (here ? e.to : e.from) === week);
  return {
    here,
    movedFrom: here ? last?.from || null : null,
    movedTo: here ? null : t.week && last?.to ? last.to : null,
    unscheduled: !here && !!last && !last.to,
    changedAt: last?.at || null
  };
}

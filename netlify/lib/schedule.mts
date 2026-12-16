// Status and build-week rules shared by wire pull sheets, wiremold tickets and
// bend tickets — the same rules catalog requests have always used, so every
// kind of ticket moves through the queue and the schedule the same way.
//
//   • Marking a ticket Scheduled puts it in this week if it has no week yet.
//   • Dragging a ticket onto a week sets that week; a Submitted ticket becomes Scheduled.
//   • Dragging it back to Unscheduled clears the week and returns it to Submitted.

export const TICKET_STATUSES = ['Submitted', 'Scheduled', 'In Build', 'Ready', 'Closed'];

// Monday of this week, as a calendar date in the shop's time zone (the server's
// own clock is UTC, which is already next week on a Sunday evening here).
export const isoMonday = (now = new Date()) => {
  const x = new Date(now.toLocaleDateString('en-US', { timeZone: 'America/New_York' }));
  const day = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - day);
  const y = x.getFullYear(), m = String(x.getMonth() + 1).padStart(2, '0'), d = String(x.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

// Applies { status } or { week } from a PATCH body. Returns an error message,
// or null when the record was changed.
export function applyPatch(rec: any, body: any): string | null {
  if ('status' in body) {
    if (!TICKET_STATUSES.includes(body.status)) return 'Unknown status';
    rec.status = body.status;
    if (rec.status === 'Scheduled' && !rec.week) rec.week = isoMonday();
    return null;
  }
  if ('week' in body) {
    if (body.week === null) {
      rec.week = null;
      rec.status = 'Submitted';
      return null;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.week))) return 'Bad week';
    rec.week = body.week;
    if (rec.status === 'Submitted') rec.status = 'Scheduled';
    return null;
  }
  return 'Nothing to update';
}

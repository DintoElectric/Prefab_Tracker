// Email notifications, sent through Postmark.
//
// What sends:
//   • a NEW request, wire pull sheet, wiremold or bend ticket → everyone with "New tickets"
//     on (by default the prefab accounts) — the person who submitted it included —
//     flagged HOT in the subject when it is
//   • a ticket marked SCHEDULED or READY → the person who submitted it, whoever marked it
//
// What it needs before anything goes out:
//   • POSTMARK_SERVER_TOKEN in the site's environment variables (Netlify)
//   • a From address that is confirmed in Postmark   (set on the Users tab)
//   • the master switch turned on                    (Users tab; it starts OFF)
//   • an email address on the account being notified (Users tab)
//
// One rule above all: a notification can never block or fail the thing it is
// about. Every entry point here catches its own errors — a ticket is always
// saved first, and whatever happens to its email is only recorded.
import { configStore, usersStore, type UserRecord } from './store.mts';

const POSTMARK_URL = 'https://api.postmarkapp.com/email';
const TIMEOUT_MS = 6000;            // Postmark normally answers in well under a second
const SETTINGS_KEY = 'notify';
const LAST_KEY = 'notify-last';
const FROM_NAME = 'Dinto Prefab';

// ── settings (kept in the config store; edited by an admin on the Users tab) ──
export interface NotifySettings {
  enabled: boolean;   // the master switch
  from: string;       // the From address — must be a confirmed sender in Postmark
}
export interface NotifyLast {
  at: string;         // ISO time
  what: string;       // 'New wiremold ticket WM-1023', 'Test email', …
  to: string[];       // addresses it went to
  sent: number;
  failed: number;
  error?: string;     // the first failure, in Postmark's own words
}

export const tokenSet = () => Boolean((process.env.POSTMARK_SERVER_TOKEN || '').trim());
export const isEmail = (s: unknown): s is string =>
  typeof s === 'string' && s.length <= 254 && /^[^\s@<>,;:"()]+@[^\s@<>,;:"()]+\.[^\s@<>,;:"()]{2,}$/.test(s);

export async function loadSettings(): Promise<NotifySettings> {
  let raw: any = null;
  try { raw = await configStore().get(SETTINGS_KEY, { type: 'json' }); } catch { /* treated as never set */ }
  const from = isEmail(raw?.from) ? raw.from : '';
  return { enabled: raw?.enabled === true && Boolean(from), from };
}
export async function saveSettings(s: NotifySettings) {
  await configStore().setJSON(SETTINGS_KEY, { enabled: Boolean(s.enabled), from: s.from });
}
export async function lastResult(): Promise<NotifyLast | null> {
  try { return ((await configStore().get(LAST_KEY, { type: 'json' })) as NotifyLast | null) || null; } catch { return null; }
}

// ── who gets what ──
// A box on the Users tab stores a plain yes/no. Until someone touches it, the
// answer follows the role: prefab accounts get new tickets, everyone gets word
// on their own.
export const wantsNew = (u: UserRecord) => (typeof u.notifyNew === 'boolean' ? u.notifyNew : u.role === 'prefab');
export const wantsStatus = (u: UserRecord) => (typeof u.notifyStatus === 'boolean' ? u.notifyStatus : true);
const reachable = (u: UserRecord) => u.active && isEmail(u.email);

async function loadUsers(): Promise<UserRecord[]> {
  const store = usersStore();
  const { blobs } = await store.list();
  const out: UserRecord[] = [];
  for (const b of blobs) {
    const rec = (await store.get(b.key, { type: 'json' })) as UserRecord | null;
    if (rec) out.push(rec);
  }
  return out;
}

// The account that submitted a ticket. New tickets carry the username
// (`byUser`). Older ones only have the display name, so match on that — and
// only when exactly one account has it, so a shared name never sends a
// stranger someone else's update.
function ownerOf(rec: any, users: UserRecord[]): UserRecord | null {
  if (typeof rec?.byUser === 'string' && rec.byUser) return users.find(u => u.username === rec.byUser) || null;
  const same = users.filter(u => u.name === rec?.by);
  return same.length === 1 ? same[0] : null;
}

// ── the email itself ──
export type Kind = 'request' | 'wirepull' | 'wiremold' | 'bend';
const NOUN: Record<Kind, string> = { request: 'prefab request', wirepull: 'wire pull sheet', wiremold: 'wiremold ticket', bend: 'bend ticket' };
export type Detail = [label: string, value: string];

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Keep whatever a person typed from breaking out of a subject line.
const oneLine = (s: unknown, max = 120) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);

// '2026-12-10' → 'Thu, Dec 10, 2026'. Read as a plain calendar date so it can't
// slip a day in the server's time zone.
export function fmtDay(s: unknown): string {
  const m = typeof s === 'string' ? s.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

interface Mail { subject: string; lead: string; rows: Detail[]; notes?: string; link: string; why: string; tag: string; }

function textBody(m: Mail) {
  const width = Math.max(0, ...m.rows.map(r => r[0].length));
  return [
    m.lead,
    '',
    ...m.rows.map(([k, v]) => `${(k + ':').padEnd(width + 2)}${v}`),
    ...(m.notes ? ['', 'Notes:', m.notes] : []),
    '',
    `Open the Prefabrication Book: ${m.link}`,
    '',
    m.why
  ].join('\n');
}
function htmlBody(m: Mail) {
  const row = ([k, v]: Detail) =>
    `<tr><td style="padding:4px 18px 4px 0;color:#6f6a69;white-space:nowrap;vertical-align:top">${esc(k)}</td>` +
    `<td style="padding:4px 0;font-weight:bold;vertical-align:top">${esc(v)}</td></tr>`;
  return (
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.45;color:#201e1d;max-width:560px">` +
    `<p style="margin:0 0 14px;font-size:16px"><strong>${esc(m.lead)}</strong></p>` +
    `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">${m.rows.map(row).join('')}</table>` +
    (m.notes ? `<p style="margin:14px 0 0;font-size:14px"><span style="color:#6f6a69">Notes</span><br>${esc(m.notes).replace(/\n/g, '<br>')}</p>` : '') +
    `<p style="margin:20px 0 0"><a href="${esc(m.link)}" style="display:inline-block;background:#ec3013;color:#ffffff;text-decoration:none;font-weight:bold;padding:11px 18px">Open the Prefabrication Book</a></p>` +
    `<p style="margin:20px 0 0;font-size:12px;color:#6f6a69">${esc(m.why)}</p>` +
    `</div>`
  );
}

// The rows every ticket email starts with; the caller adds its own after these.
function baseRows(rec: any, extra: Detail[]): Detail[] {
  const rows: Detail[] = [['Job', oneLine(rec.job, 200) || '—']];
  rows.push(['Submitted by', oneLine(rec.by, 120) || '—']);
  rows.push(['Needed by', fmtDay(rec.needBy) || 'No date given']);
  rows.push(['Priority', rec.priority === 'Hot' ? 'HOT' : 'Standard']);
  return [...rows, ...extra.filter(r => r && r[1] !== '' && r[1] != null).map(([k, v]) => [oneLine(k, 40), oneLine(v, 300)] as Detail)];
}

// The address people click through to: the site this very request came in on.
function siteLink(req: Request): string {
  try { const o = new URL(req.url).origin; if (/^https?:/.test(o)) return o + '/'; } catch { /* fall through */ }
  return (process.env.URL || '').replace(/\/+$/, '') + '/';
}

// ── sending ──
async function postmark(from: string, to: string, m: Mail): Promise<string | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(POSTMARK_URL, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'X-Postmark-Server-Token': (process.env.POSTMARK_SERVER_TOKEN || '').trim()
      },
      body: JSON.stringify({
        From: `${FROM_NAME} <${from}>`, To: to, Subject: m.subject,
        TextBody: textBody(m), HtmlBody: htmlBody(m), MessageStream: 'outbound', Tag: m.tag
      }),
      signal: ctl.signal
    });
    let data: any = {};
    try { data = await res.json(); } catch { /* no JSON in the answer */ }
    if (res.ok && data?.ErrorCode === 0) return null;
    return data?.Message ? `${data.Message} (Postmark error ${data.ErrorCode})` : `Postmark answered ${res.status}`;
  } catch (e: any) {
    return e?.name === 'AbortError' ? 'Postmark did not answer in time' : `Could not reach Postmark (${e?.message || e})`;
  } finally {
    clearTimeout(timer);
  }
}

// The settings, if mail can go out right now: token in place, a From address,
// and the master switch on. Checked before any account is read, so a site that
// has not set notifications up does no extra work on a submit.
async function live(): Promise<NotifySettings | null> {
  if (!tokenSet()) return null;
  const settings = await loadSettings();
  return settings.from && settings.enabled ? settings : null;
}

// Sends one message to each address and records how it went.
async function deliver(from: string, what: string, addresses: string[], mail: Mail): Promise<NotifyLast | null> {
  const to = Array.from(new Set(addresses.map(a => a.trim().toLowerCase()).filter(isEmail)));
  if (!to.length) return null;

  const errors = await Promise.all(to.map(addr => postmark(from, addr, mail)));
  const failed = errors.filter(Boolean) as string[];
  const last: NotifyLast = {
    at: new Date().toISOString(), what, to, sent: to.length - failed.length, failed: failed.length,
    ...(failed.length ? { error: failed[0] } : {})
  };
  if (failed.length) console.error(`[notify] ${what}: ${failed.length} of ${to.length} failed — ${failed[0]}`);
  try { await configStore().setJSON(LAST_KEY, last); } catch { /* the record is a convenience */ }
  return last;
}

// A new ticket was saved. `details` builds the rows that are particular to
// its kind (panel, wire footage, …); it runs inside the try so a slip there
// costs the email its extra rows, never the ticket.
export async function notifyNew(req: Request, kind: Kind, rec: any, actor: UserRecord, details: () => Detail[]): Promise<void> {
  try {
    const settings = await live();
    if (!settings) return;
    const users = await loadUsers();
    const to = users.filter(u => reachable(u) && wantsNew(u)).map(u => u.email as string);
    if (!to.length) return;
    let extra: Detail[] = [];
    try { extra = details(); } catch (e) { console.error('[notify] could not summarize the ticket', e); }
    const hot = rec.priority === 'Hot';
    const noun = NOUN[kind];
    await deliver(settings.from, `New ${noun} ${rec.id}`, to, {
      subject: oneLine(`${hot ? 'HOT: ' : ''}New ${noun} ${rec.id} — ${oneLine(rec.job, 80)}`, 160),
      lead: `${oneLine(rec.by)} submitted ${noun} ${rec.id}.${hot ? ' It is marked HOT.' : ''}`,
      rows: baseRows(rec, extra),
      notes: String(rec.notes || '').trim().slice(0, 2000) || undefined,
      link: siteLink(req),
      why: 'You get an email for each new ticket in the Dinto Prefabrication Book. An admin can change that on the Users tab.',
      tag: 'prefab-new'
    });
  } catch (e) {
    console.error('[notify] new-ticket email failed', e);
  }
}

// A ticket's status was just changed from `before` to rec.status. Only
// Scheduled and Ready are worth an email, and only when the status really
// moved — setting Ready on a ticket that is already Ready says nothing new.
export const STATUS_EMAILS = ['Scheduled', 'Ready'];
export async function notifyStatus(req: Request, kind: Kind, rec: any, before: unknown, actor: UserRecord, details: () => Detail[]): Promise<void> {
  try {
    if (rec.status === before || !STATUS_EMAILS.includes(rec.status)) return;
    const settings = await live();
    if (!settings) return;
    const owner = ownerOf(rec, await loadUsers());
    if (!owner || !reachable(owner) || !wantsStatus(owner)) return;
    let extra: Detail[] = [];
    try { extra = details(); } catch (e) { console.error('[notify] could not summarize the ticket', e); }
    const noun = NOUN[kind];
    await deliver(settings.from, `${rec.id} is ${rec.status}`, [owner.email as string], {
      subject: oneLine(`${rec.id} is ${rec.status} — ${oneLine(rec.job, 80)}`, 160),
      lead: `Your ${noun} ${rec.id} was marked ${rec.status} by ${oneLine(actor.name)}.`,
      rows: baseRows(rec, extra),
      link: siteLink(req),
      why: 'You get an email when a ticket you submitted is scheduled or ready. An admin can change that on the Users tab.',
      tag: 'prefab-status'
    });
  } catch (e) {
    console.error('[notify] status email failed', e);
  }
}

// The admin's "send a test email" button. It works while the master switch is
// still off (that is when it is most useful), and unlike the two above it
// reports back, because the person pressing it is waiting to hear how it went.
export async function sendTest(req: Request, admin: UserRecord): Promise<{ ok: boolean; error?: string; to?: string }> {
  if (!tokenSet()) return { ok: false, error: 'The Postmark token is not set. Add POSTMARK_SERVER_TOKEN to this site in Netlify, then redeploy.' };
  const settings = await loadSettings();
  if (!settings.from) return { ok: false, error: 'Enter the From address first.' };
  if (!isEmail(admin.email)) return { ok: false, error: 'Add your own email address in the list below first — the test is sent to you.' };
  try {
    const last = await deliver(settings.from, 'Test email', [admin.email], {
      subject: 'Test email from the Dinto Prefabrication Book',
      lead: 'Email notifications are set up correctly.',
      rows: [['Sent to', admin.email], ['Sent from', settings.from], ['Notifications', settings.enabled ? 'On' : 'Off — turn them on when you are ready']],
      link: siteLink(req),
      why: `Sent because ${oneLine(admin.name)} pressed "Send a test email" on the Users tab.`,
      tag: 'prefab-test'
    });
    if (!last) return { ok: false, error: 'Nothing was sent.' };
    return last.failed ? { ok: false, error: last.error, to: admin.email } : { ok: true, to: admin.email };
  } catch (e: any) {
    return { ok: false, error: `The test could not be sent (${e?.message || e})` };
  }
}

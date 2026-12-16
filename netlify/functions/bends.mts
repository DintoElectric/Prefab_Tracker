import { getStore } from '@netlify/blobs';
import { configStore, currentUser, json, unauthorized, forbidden } from '../lib/store.mts';
import { notifyNew, notifyStatus, fmtDay, type Detail } from '../lib/notify.mts';
import { applyPatch } from '../lib/schedule.mts';
import { logChange, submittedEvent } from '../../src/data/history.ts';
import { cleanBendTicketInput, fillTicket, pieceCount, BD_STATUSES } from '../../src/data/bendtickets.ts';

// One blob per bend ticket, keyed by its BD- number. A ticket holds a list of
// bends made with the bend calculator.
const ticketsStore = () => getStore('bends');

// Own counter so bend numbers never collide with PR-, WP- or WM- numbers.
async function nextTicketId(): Promise<string> {
  const cfg = configStore();
  const raw = await cfg.get('seq-bd');
  const n = Number(raw) || 1001;
  await cfg.set('seq-bd', String(n + 1));
  return 'BD-' + n;
}

const idNum = (id: unknown) => Number(String(id).replace(/\D/g, ''));

async function loadAll() {
  const store = ticketsStore();
  const { blobs } = await store.list();
  const all: any[] = [];
  for (const b of blobs) {
    const t: any = await store.get(b.key, { type: 'json' });
    if (t && Array.isArray(t.items)) all.push(fillTicket(t));
  }
  all.sort((a, b) => idNum(b.id) - idNum(a.id)); // newest first
  return all;
}

// Foremen only ever touch their own tickets; prefab and admin see them all.
const canSee = (user: any, rec: any) => user.role !== 'foreman' || rec.by === user.name;

// The rows a bend ticket adds to its email.
function emailDetails(rec: any): Detail[] {
  const items: any[] = rec.items || [];
  const pcs = pieceCount(items);
  return [
    ['Bends', `${items.length} bend${items.length === 1 ? '' : 's'} · ${pcs} piece${pcs === 1 ? '' : 's'}`],
    ['Build week', rec.week ? `Week of ${fmtDay(rec.week) || rec.week}` : '']
  ];
}

export default async function handler(req: Request, _context: any) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  const store = ticketsStore();

  // /api/bends[/:id]
  const parts = new URL(req.url).pathname.split('/').filter(Boolean);
  const id = parts[2] as string | undefined;

  // GET /api/bends — foremen see only their own tickets.
  if (req.method === 'GET' && !id) {
    let all = await loadAll();
    if (user.role === 'foreman') all = all.filter(t => t.by === user.name);
    return json({ tickets: all });
  }

  // POST /api/bends — submit a ticket (foreman or admin).
  if (req.method === 'POST' && !id) {
    if (user.role === 'prefab') return forbidden();
    let body: any;
    try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
    const clean = cleanBendTicketInput(body);
    if (!clean.ok) return json({ error: clean.error }, 400);

    const ticketId = await nextTicketId();
    const record = {
      id: ticketId,
      ...clean.value,
      by: user.name, // the signed-in account, never client-supplied
      byUser: user.username,
      status: 'Submitted',
      week: null,
      createdAt: new Date().toISOString()
    } as any;
    record.history = [submittedEvent(user.name, record.createdAt)];
    await store.setJSON(ticketId, record);
    await notifyNew(req, 'bend', record, user, () => emailDetails(record));
    return json({ ticket: record }, 201);
  }

  if (id) {
    const raw: any = await store.get(id, { type: 'json' });
    if (!raw) return json({ error: 'Bend ticket not found' }, 404);
    const rec: any = raw;

    // PATCH /api/bends/:id — { status } or { week }, prefab & admin. Same rules
    // as catalog requests: a week makes it Scheduled, no week puts it back.
    if (req.method === 'PATCH') {
      if (user.role === 'foreman') return forbidden();
      let body: any;
      try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
      if ('status' in body && !BD_STATUSES.includes(body.status)) return json({ error: 'Unknown status' }, 400);
      const before = rec.status, weekBefore = rec.week;
      const bad = applyPatch(rec, body);
      if (bad) return json({ error: bad }, 400);
      logChange(rec, { status: before, week: weekBefore }, user.name);
      await store.setJSON(id, rec);
      await notifyStatus(req, 'bend', rec, before, user, () => emailDetails(rec));
      return json({ ticket: fillTicket(rec) });
    }

    // DELETE /api/bends/:id — admin only.
    if (req.method === 'DELETE') {
      if (user.role !== 'admin') return forbidden();
      await store.delete(id);
      return json({ ok: true });
    }

    // GET one — role-scoped like the list.
    if (req.method === 'GET') {
      if (!canSee(user, rec)) return forbidden();
      return json({ ticket: fillTicket(rec) });
    }
  }

  return json({ error: 'Not found' }, 404);
}

export const config = { path: ['/api/bends', '/api/bends/:id'] };

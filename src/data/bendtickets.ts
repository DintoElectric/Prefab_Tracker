// Bend tickets — a foreman's list of conduit bends for prefab to make, built
// with the bend calculator. A ticket holds many bends the way a wiremold ticket
// holds many builds. Each bend keeps the calculator's inputs (type, size,
// material, angle, measurements); the marks and steps are worked out again
// from those inputs wherever the ticket is shown, so they always come from the
// same tables the calculator uses.
//
// Shared by the Bends screen and the bends Netlify function, so the screen and
// the server always agree on what a valid ticket is.
import type { HistoryEvent } from './history';
import {
  computeBend, bendSummary, emptyInput, BEND_TYPES, BEND_SIZES, BEND_MATERIALS,
  type BendInput, type BendType, type ConduitSize, type BendMaterial
} from './bends';

export type BendStatus = 'Submitted' | 'Scheduled' | 'In Build' | 'Ready' | 'Closed';
// The same steps catalog requests go through, so every ticket is queued and scheduled alike.
export const BD_STATUSES: BendStatus[] = ['Submitted', 'Scheduled', 'In Build', 'Ready', 'Closed'];

export const MAX_BENDS = 40;          // bends on one ticket
export const MAX_BEND_QTY = 99;       // pieces of one bend
export const MAX_INCHES = 1200;       // 100 ft — any measurement past this is a typo

export interface BendItem {
  label: string;         // what it is for — 'Run to LP-2', '' if not given
  qty: number;           // how many identical pieces
  input: BendInput;      // the calculator's inputs, notes included
}

export interface BendTicket {
  id: string;            // 'BD-1001'
  job: string;
  by: string;            // display name of whoever submitted it, set from the session
  byUser?: string;       // their username
  needBy: string;        // ISO date or ''
  priority: 'Standard' | 'Hot';
  notes: string;
  status: BendStatus;
  week?: string | null;  // build week (its Monday) once it is on the schedule
  items: BendItem[];
  createdAt: string;
  history?: HistoryEvent[]; // dated record of every schedule and status change
}

export const pieceCount = (items: { qty: number }[]) => items.reduce((n, b) => n + (Number(b.qty) || 0), 0);
export const itemSummary = (b: BendItem) => bendSummary(b.input);

// A bend read back from storage or sent by a browser, made safe to use: every
// field present and of the right kind. Anything it cannot use is replaced by
// the calculator's default, so a bad field can never crash a screen.
const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : Number(v));
export function fillInput(raw: any): BendInput {
  const base = emptyInput();
  const pick = <T,>(v: unknown, list: readonly T[], dflt: T) => (list.includes(v as T) ? (v as T) : dflt);
  const n = (v: unknown, dflt: number) => { const x = num(v); return isFinite(x) ? x : dflt; };
  return {
    type: pick<BendType>(raw?.type, BEND_TYPES.map(t => t.v), base.type),
    size: pick<ConduitSize>(raw?.size, BEND_SIZES, base.size),
    material: pick<BendMaterial>(raw?.material, BEND_MATERIALS, base.material),
    angle: n(raw?.angle, base.angle),
    depth: n(raw?.depth, 0), width: n(raw?.width, 0), rise: n(raw?.rise, 0), roll: n(raw?.roll, 0),
    runAfter: n(raw?.runAfter, 0), stubHeight: n(raw?.stubHeight, 0), startInches: n(raw?.startInches, 0),
    notes: typeof raw?.notes === 'string' ? raw.notes : ''
  };
}

// Is this bend complete enough to send? Returns why not, or null.
export function bendProblem(inp: BendInput): string | null {
  if (!BEND_TYPES.some(t => t.v === inp.type)) return 'unknown bend type';
  if (!BEND_SIZES.includes(inp.size)) return 'unknown conduit size';
  if (!BEND_MATERIALS.includes(inp.material)) return 'unknown material';
  if (!(inp.angle > 0 && inp.angle <= 90)) return 'the bend angle must be between 1° and 90°';
  const lengths = [inp.depth, inp.width, inp.rise, inp.roll, inp.runAfter, inp.stubHeight, inp.startInches];
  if (lengths.some(x => !isFinite(x) || x < 0 || x > MAX_INCHES)) return `measurements must be between 0 and ${MAX_INCHES}" (100 ft)`;
  const r = computeBend(inp);
  if (!r.ok) return r.warnings[0] || 'the bend is not complete';
  return null;
}

// Shape + sanity validation for a submitted ticket, run by the Netlify function.
export type CleanBendTicket =
  | { ok: true; value: Pick<BendTicket, 'job' | 'needBy' | 'priority' | 'notes' | 'items'> }
  | { ok: false; error: string };

export function cleanBendTicketInput(body: any): CleanBendTicket {
  const job = String(body?.job ?? '').trim().slice(0, 120);
  if (!job) return { ok: false, error: 'Job name is required' };
  const needBy = typeof body?.needBy === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.needBy) ? body.needBy : '';
  const priority = body?.priority === 'Hot' ? 'Hot' : 'Standard';
  const notes = String(body?.notes ?? '').slice(0, 2000);
  if (!Array.isArray(body?.items) || !body.items.length) return { ok: false, error: 'Add at least one bend to the ticket' };
  if (body.items.length > MAX_BENDS) return { ok: false, error: `Up to ${MAX_BENDS} bends on one ticket` };

  const items: BendItem[] = [];
  for (let i = 0; i < body.items.length; i++) {
    const raw = body.items[i];
    const qty = Number(raw?.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_BEND_QTY) return { ok: false, error: `Bend ${i + 1}: quantity must be 1–${MAX_BEND_QTY}` };
    const r = raw?.input;
    // every number must really be a number — fillInput would quietly default it
    for (const k of ['angle', 'depth', 'width', 'rise', 'roll', 'runAfter', 'stubHeight', 'startInches']) {
      if (r?.[k] !== undefined && !isFinite(num(r[k]))) return { ok: false, error: `Bend ${i + 1}: ${k} must be a number` };
    }
    if (!BEND_TYPES.some(t => t.v === r?.type)) return { ok: false, error: `Bend ${i + 1}: unknown bend type` };
    if (!BEND_SIZES.includes(r?.size)) return { ok: false, error: `Bend ${i + 1}: unknown conduit size` };
    if (!BEND_MATERIALS.includes(r?.material)) return { ok: false, error: `Bend ${i + 1}: unknown material` };
    const input = fillInput(r);
    input.notes = input.notes.slice(0, 500);
    const bad = bendProblem(input);
    if (bad) return { ok: false, error: `Bend ${i + 1}: ${bad}` };
    items.push({ label: String(raw?.label ?? '').trim().slice(0, 60), qty, input });
  }
  return { ok: true, value: { job, needBy, priority, notes, items } };
}

// A ticket read back from storage, made safe to show.
export function fillTicket(raw: any): BendTicket {
  return {
    ...raw,
    status: BD_STATUSES.includes(raw?.status) ? raw.status : 'Submitted',
    items: (Array.isArray(raw?.items) ? raw.items : []).map((b: any) => ({
      label: typeof b?.label === 'string' ? b.label : '',
      qty: Number.isInteger(b?.qty) && b.qty > 0 ? b.qty : 1,
      input: fillInput(b?.input)
    }))
  };
}

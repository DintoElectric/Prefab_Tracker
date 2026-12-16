// One shape for every kind of ticket prefab works from — catalog requests, wire
// pull sheets, wiremold tickets and bend tickets — so the Queue and the Schedule
// can list, step and schedule them all the same way.
import { STATUSES, itemOf, pieces, type PrefabRequest, type Status } from './model';
import { buildReport, fmtFeet, wireSpecLabel, type WirePullSheet } from './wirepulls';
import { ticketTotals, fillBuild, type WiremoldTicket } from './wiremold';
import { pieceCount, itemSummary, type BendTicket } from './bendtickets';
import type { HistoryEvent } from './history';

export type Kind = 'request' | 'wirepull' | 'wiremold' | 'bend';
export const KINDS: { v: Kind; label: string; one: string }[] = [
  { v: 'request', label: 'Catalog', one: 'Catalog' },
  { v: 'wirepull', label: 'Wire pulls', one: 'Wire pull' },
  { v: 'wiremold', label: 'Wiremold', one: 'Wiremold' },
  { v: 'bend', label: 'Bends', one: 'Bends' }
];
export const kindLabel = (k: Kind) => KINDS.find(x => x.v === k)!.one;

export interface QueueItem {
  kind: Kind;
  id: string;                 // 'PR-1050', 'WP-1003', 'WM-1012', 'BD-1001'
  job: string;
  by: string;
  byUser?: string;            // username of whoever sent it (absent on older tickets)
  needBy: string;
  priority: 'Standard' | 'Hot';
  status: Status;
  week: string | null;
  createdAt: string;
  history?: HistoryEvent[];
  spec?: string;              // job spec profile (catalog requests)
  summary: string;            // what is on it, in a line
  size: string;               // '12 pcs', '6 wires · 960 ft', '3 runs · 11 devices', '8 bends'
  pcs: number;                // catalog pieces (the schedule's weekly load figure); 0 for other kinds
}

export const nextStatus = (s: Status): Status => STATUSES[Math.min(STATUSES.indexOf(s) + 1, STATUSES.length - 1)];
const asStatus = (s: unknown): Status => (STATUSES.includes(s as Status) ? (s as Status) : 'Submitted');
const clip = (s: string, n = 96) => (s.length > n ? s.slice(0, n) + '…' : s);
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

function fromRequest(r: PrefabRequest): QueueItem {
  const n = pieces(r);
  return {
    kind: 'request', id: r.id, job: r.job, by: r.by, byUser: (r as any).byUser, needBy: r.needBy, priority: r.priority,
    status: asStatus(r.status), week: r.week || null, createdAt: (r as any).createdAt || '', history: r.history,
    spec: r.profileName || undefined,
    summary: clip(r.lines.map(l => `${l.qty}× ${itemOf(l.assemblyId)?.title || l.assemblyId}`).join(' · ')),
    size: plural(n, 'pc', 'pcs'), pcs: n
  };
}

function fromWirePull(s: WirePullSheet): QueueItem {
  let size = plural(s.boxes.length, 'box', 'boxes');
  let wire = '';
  try {
    const rep = buildReport(s.boxes, s.system, s);
    size = `${plural(rep.wires, 'wire')} · ${fmtFeet(rep.feet)}`;
    wire = rep.byWire.map(w => w.label).join(' + ');
  } catch { /* an odd older sheet still lists, just without totals */ }
  const where = [`Panel ${s.panel}`, s.floor ? `Floor ${s.floor}` : '', plural(s.boxes.length, 'box', 'boxes'), wire && wire !== wireSpecLabel(null) ? wire : '']
    .filter(Boolean).join(' · ');
  return {
    kind: 'wirepull', id: s.id, job: s.job, by: s.by, byUser: s.byUser, needBy: s.needBy, priority: s.priority,
    status: asStatus(s.status), week: s.week || null, createdAt: s.createdAt || '', history: s.history,
    summary: clip(where), size, pcs: 0
  };
}

function fromWiremold(t: WiremoldTicket): QueueItem {
  let size = plural(t.builds.length, 'build');
  let summary = '';
  try {
    const builds = t.builds.map(fillBuild);
    const tot = ticketTotals(builds);
    size = `${plural(tot.runs, 'run')} · ${plural(tot.devices, 'device')}`;
    summary = builds.map(b => `${b.qty > 1 ? `${b.qty}× ` : ''}${b.label || 'Build'}`).join(' · ');
  } catch { /* an odd older ticket still lists, just without totals */ }
  return {
    kind: 'wiremold', id: t.id, job: t.job, by: t.by, byUser: t.byUser, needBy: t.needBy, priority: t.priority,
    status: asStatus(t.status), week: t.week || null, createdAt: t.createdAt || '', history: t.history,
    summary: clip(summary), size, pcs: 0
  };
}

function fromBends(t: BendTicket): QueueItem {
  const n = pieceCount(t.items);
  return {
    kind: 'bend', id: t.id, job: t.job, by: t.by, byUser: t.byUser, needBy: t.needBy, priority: t.priority,
    status: asStatus(t.status), week: t.week || null, createdAt: t.createdAt || '', history: t.history,
    summary: clip(t.items.map(b => `${b.qty}× ${b.label ? b.label + ' — ' : ''}${itemSummary(b)}`).join(' · ')),
    size: plural(n, 'bend'), pcs: 0
  };
}

const idNum = (id: string) => Number(String(id).replace(/\D/g, '')) || 0;

// Everything, newest first.
export function queueItems(lists: {
  requests: PrefabRequest[]; wirepulls: WirePullSheet[]; wiremold: WiremoldTicket[]; bends: BendTicket[];
}): QueueItem[] {
  const all = [
    ...lists.requests.map(fromRequest),
    ...lists.wirepulls.map(fromWirePull),
    ...lists.wiremold.map(fromWiremold),
    ...lists.bends.map(fromBends)
  ];
  return all.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '') || idNum(b.id) - idNum(a.id));
}

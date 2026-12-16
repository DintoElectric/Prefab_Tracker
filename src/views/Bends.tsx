import { useCallback, useEffect, useState } from 'react';
import {
  computeBend, toFraction, emptyInput,
  BEND_SIZES, BEND_MATERIALS, BEND_TYPES, OFFSET_ANGLES,
  type BendType, type ConduitSize, type BendMaterial, type BendInput
} from '../data/bends';
import {
  BD_STATUSES, MAX_BENDS, MAX_BEND_QTY, pieceCount, itemSummary, bendProblem, fillInput,
  type BendItem, type BendTicket
} from '../data/bendtickets';
import { fmtDate, weekLabel, type SessionUser } from '../data/model';
import { usePeople, Submitter } from '../lib/people';
import { api } from '../lib/api';
import { StatusTag, PrioTag } from '../lib/ui';
import { TicketHistory } from '../lib/History';
import { BendDiagram } from './BendDiagram';
import '../styles/bends.css';

const num = (s: string) => {
  const n = parseFloat(s);
  return isFinite(n) ? n : 0;
};
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

// ───────────────────────── the ticket being filled in ─────────────────────────
// A foreman's bend ticket shouldn't be lost to a dropped tab or a locked phone:
// it is kept on this device, per person, until it is sent.
interface TicketDraft { job: string; needBy: string; priority: 'Standard' | 'Hot'; notes: string; items: BendItem[]; }
const emptyTicket = (): TicketDraft => ({ job: '', needBy: '', priority: 'Standard', notes: '', items: [] });
const DRAFT_KEY = 'dinto-bend-ticket-v1';
function loadDraft(username: string): TicketDraft {
  try {
    const mine = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}')[username];
    if (mine && typeof mine === 'object') {
      return {
        job: String(mine.job || ''), needBy: String(mine.needBy || ''), priority: mine.priority === 'Hot' ? 'Hot' : 'Standard',
        notes: String(mine.notes || ''),
        items: (Array.isArray(mine.items) ? mine.items : []).slice(0, MAX_BENDS).map((b: any) => ({
          label: String(b?.label || ''), qty: Number.isInteger(b?.qty) && b.qty > 0 ? Math.min(b.qty, MAX_BEND_QTY) : 1, input: fillInput(b?.input)
        }))
      };
    }
  } catch { /* fresh */ }
  return emptyTicket();
}
function saveDraft(username: string, d: TicketDraft) {
  try {
    const all = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}');
    all[username] = d;
    localStorage.setItem(DRAFT_KEY, JSON.stringify(all));
  } catch { /* per-device draft only */ }
}

// One bend, as prefab will see it: what it is, how many, the marks, the steps
// and the sketch — all worked out again from its inputs.
function BendDetail({ b, n }: { b: BendItem; n: number }) {
  const r = computeBend(b.input);
  return (
    <div className="bd-item">
      <div className="bd-item-hd">
        <span className="bd-n">{n}</span>
        <span className="bd-title">{b.label || 'Bend'}</span>
        <span className="bd-qty">× {b.qty}</span>
      </div>
      <div className="bd-item-body">
        <div className="bd-item-text">
          <div className="bd-sum">{itemSummary(b)}</div>
          <div className="bd-head">{r.headline}</div>
          {r.marks.length > 0 && (
            <div className="bd-marks">
              {r.marks.map((m, i) => (
                <div key={i}><b>{toFraction(m.at)}</b><span>{m.label}</span></div>
              ))}
            </div>
          )}
          <ol className="bd-steps">{r.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          {b.input.notes.trim() && <div className="bd-note"><strong>Notes: </strong>{b.input.notes}</div>}
        </div>
        <div className="bd-item-fig"><BendDiagram input={b.input} /></div>
      </div>
    </div>
  );
}

function TicketCard({ ticket, canWork, isAdmin, startOpen, onAdvance, onDelete, onPrint }: {
  ticket: BendTicket; canWork: boolean; isAdmin: boolean; startOpen: boolean;
  onAdvance: (id: string) => void; onDelete: (id: string) => void; onPrint: (id: string) => void;
}) {
  const people = usePeople(canWork);   // prefab and admin get the submitter's email; foremen don't need it
  const [open, setOpen] = useState(startOpen);
  const [confirmDel, setConfirmDel] = useState(false);
  const next = BD_STATUSES[Math.min(BD_STATUSES.indexOf(ticket.status) + 1, BD_STATUSES.length - 1)];
  const closed = ticket.status === 'Closed';
  const pcs = pieceCount(ticket.items);

  return (
    <div className="req-card" id={`ticket-${ticket.id}`}>
      <div className="req-hdr">
        <span className="req-id">{ticket.id}</span>
        <span className="req-job">{ticket.job}</span>
        <StatusTag s={ticket.status} />
        <PrioTag p={ticket.priority} />
        <span className="req-right">
          Needed {fmtDate(ticket.needBy)} ·{' '}
          <Submitter people={people} name={ticket.by} username={ticket.byUser} subject={`${ticket.id} — ${ticket.job}`} />
        </span>
      </div>
      <div className="bd-meta">
        <div><div className="k">Bends</div><div className="v">{ticket.items.length}</div></div>
        <div><div className="k">Pieces</div><div className="v">{pcs}</div></div>
        <div><div className="k">Build week</div><div className="v">{ticket.week ? weekLabel(ticket.week) : 'Not scheduled'}</div></div>
      </div>
      {open && (
        <div className="bd-items">
          {ticket.items.map((b, i) => <BendDetail key={i} b={b} n={i + 1} />)}
          {ticket.notes.trim() && <div className="bd-tnotes"><strong>Notes: </strong>{ticket.notes}</div>}
        </div>
      )}
      {open && <TicketHistory ticket={ticket} />}

      <div className="bd-acts noprint">
        <button className="btn btn-secondary btn-sm" onClick={() => setOpen(o => !o)}>{open ? 'Hide bends' : 'Open bends'}</button>
        {open && <button className="btn btn-secondary btn-sm" onClick={() => onPrint(ticket.id)}>Print</button>}
        {canWork && (closed
          ? <span className="q-complete">Complete</span>
          : <button className="btn btn-primary btn-sm btn-adv" onClick={() => onAdvance(ticket.id)}>→ {next}</button>)}
        {isAdmin && (
          <button className={'btn btn-secondary btn-sm btn-del' + (confirmDel ? ' confirm' : '')}
            onClick={() => { if (confirmDel) { setConfirmDel(false); onDelete(ticket.id); } else setConfirmDel(true); }}
            onBlur={() => setConfirmDel(false)}>
            {confirmDel ? 'Confirm' : 'Delete'}
          </button>
        )}
      </div>
    </div>
  );
}

// ───────────────────────── the tab ─────────────────────────

export function Bends({ user, flash, focusId }: { user: SessionUser; flash: (m: string) => void; focusId?: string | null }) {
  const canSubmit = user.role !== 'prefab';
  const canWork = user.role !== 'foreman';
  const isAdmin = user.role === 'admin';

  const [mode, setMode] = useState<'calc' | 'list'>(focusId ? 'list' : 'calc');

  // calculator
  const [type, setType] = useState<BendType>('offset');
  const [size, setSize] = useState<ConduitSize>('3/4');
  const [material, setMaterial] = useState<BendMaterial>('EMT');
  const [angle, setAngle] = useState<number>(30);
  const [custom, setCustom] = useState(false);
  const [customAngle, setCustomAngle] = useState('');
  const [depth, setDepth] = useState('');
  const [width, setWidth] = useState('');
  const [rise, setRise] = useState('');
  const [roll, setRoll] = useState('');
  const [runAfter, setRunAfter] = useState('');
  const [stub, setStub] = useState('');
  const [start, setStart] = useState('');
  const [notes, setNotes] = useState('');

  // adding this bend to the ticket
  const [label, setLabel] = useState('');
  const [qty, setQty] = useState('1');

  // the ticket, and the list of sent tickets
  const [draft, setDraftState] = useState<TicketDraft>(() => loadDraft(user.username));
  const setDraft = (d: TicketDraft) => { setDraftState(d); saveDraft(user.username, d); };
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [tickets, setTickets] = useState<BendTicket[]>([]);
  const [loadErr, setLoadErr] = useState('');
  const [printId, setPrintId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { tickets } = await api.listBends();
      setTickets(tickets);
      setLoadErr('');
    } catch (e: any) {
      setLoadErr(e.message || 'Could not load bend tickets');
    }
  }, []);
  useEffect(() => {
    load();
    const t = window.setInterval(load, 30000);
    return () => window.clearInterval(t);
  }, [load]);

  // Opened from the queue: bring that ticket into view once it has loaded.
  useEffect(() => {
    if (!focusId || !tickets.length) return;
    document.getElementById(`ticket-${focusId}`)?.scrollIntoView({ block: 'start' });
  }, [focusId, tickets.length]);

  // Print one ticket at a time: show only that card, open the dialog, and
  // restore the full list when it closes.
  useEffect(() => {
    if (!printId) return;
    const done = () => setPrintId(null);
    window.addEventListener('afterprint', done);
    const t = window.setTimeout(() => window.print(), 60);
    return () => { window.removeEventListener('afterprint', done); window.clearTimeout(t); };
  }, [printId]);

  const rawCustom = num(customAngle);
  const effectiveAngle = custom ? (rawCustom > 0 ? Math.min(rawCustom, 90) : angle) : angle;

  const input: BendInput = {
    ...emptyInput(),
    type, size, material, angle: effectiveAngle,
    depth: num(depth), width: num(width), rise: num(rise), roll: num(roll),
    runAfter: num(runAfter), stubHeight: num(stub), startInches: num(start), notes
  };
  const r = computeBend(input);
  const showAngle = type === 'offset' || type === 'rolling' || type === 'saddle4' || type === 'kick';

  const qtyN = /^\d+$/.test(qty) ? parseInt(qty, 10) : 0;
  const whyNot = bendProblem(input)
    || (qtyN < 1 || qtyN > MAX_BEND_QTY ? `quantity must be 1–${MAX_BEND_QTY}` : null)
    || (draft.items.length >= MAX_BENDS ? `a ticket holds up to ${MAX_BENDS} bends` : null);

  const addToTicket = () => {
    if (whyNot) { flash(`Can't add this bend yet — ${whyNot}`); return; }
    setDraft({ ...draft, items: [...draft.items, { label: label.trim().slice(0, 60), qty: qtyN, input: { ...input, notes: notes.slice(0, 500) } }] });
    flash(`Bend ${draft.items.length + 1} added to the ticket`);
    // ready for the next one: keep type, size, material and angle; clear the measurements
    setDepth(''); setWidth(''); setRise(''); setRoll(''); setRunAfter(''); setStub(''); setStart(''); setNotes('');
    setLabel(''); setQty('1');
  };
  const setItemQty = (i: number, v: string) => {
    const n = Math.max(1, Math.min(MAX_BEND_QTY, parseInt(v.replace(/\D/g, '') || '1', 10)));
    setDraft({ ...draft, items: draft.items.map((b, j) => (j === i ? { ...b, qty: n } : b)) });
  };
  const removeItem = (i: number) => setDraft({ ...draft, items: draft.items.filter((_, j) => j !== i) });

  const submit = async () => {
    if (!draft.items.length) { flash('Add at least one bend to the ticket'); return; }
    if (!draft.job.trim()) { flash('Job name is required'); return; }
    setBusy(true);
    try {
      const { ticket } = await api.createBends({
        job: draft.job, needBy: draft.needBy, priority: draft.priority, notes: draft.notes, items: draft.items
      });
      // a foreman often sends several tickets for one job: keep the job, clear the rest
      setDraft({ ...emptyTicket(), job: draft.job, needBy: draft.needBy });
      flash(`${ticket.id} submitted to prefab`);
      await load();
      setMode('list');
    } catch (e: any) {
      flash(e.message || 'Submit failed');
    } finally {
      setBusy(false);
    }
  };

  const advance = async (id: string) => {
    const t = tickets.find(x => x.id === id);
    if (!t) return;
    const next = BD_STATUSES[Math.min(BD_STATUSES.indexOf(t.status) + 1, BD_STATUSES.length - 1)];
    try {
      const { ticket } = await api.patchBends(id, { status: next });
      setTickets(prev => prev.map(x => (x.id === id ? ticket : x)));
    } catch (e: any) { flash(e.message || 'Update failed'); }
  };
  const remove = async (id: string) => {
    try {
      await api.deleteBends(id);
      setTickets(prev => prev.filter(x => x.id !== id));
      flash(`${id} deleted`);
    } catch (e: any) { flash(e.message || 'Delete failed'); }
  };

  const numField = (label: string, value: string, set: (v: string) => void, hint?: string) => (
    <div className="fieldblock" style={{ flex: 1, minWidth: 150 }}>
      <div className="lblrow"><span className="lbl">{label}</span></div>
      <input className="input" inputMode="decimal" placeholder="0" value={value} aria-label={label}
        onChange={e => set(e.target.value.replace(/[^0-9.]/g, ''))} style={{ height: 48, fontSize: 15, width: '100%' }} />
      {hint && <div style={{ fontSize: 11, color: 'var(--color-neutral-600)', marginTop: 5 }}>{hint}</div>}
    </div>
  );

  const openCount = tickets.filter(t => t.status !== 'Closed').length;
  const shown = printId ? tickets.filter(t => t.id === printId) : tickets;
  const draftPcs = pieceCount(draft.items);

  return (
    <div className="page-col">
      <div className="page-title-row">
        <h1 className="page-title">Bends</h1>
        <span className="page-cap">Calibrated to the B2000 Cyclone</span>
      </div>

      <div className="bd-modebar noprint">
        <button className={'chip' + (mode === 'calc' ? ' sel' : '')} onClick={() => setMode('calc')}>
          {canSubmit ? `Calculator & new ticket${draft.items.length ? ` (${draft.items.length})` : ''}` : 'Calculator'}
        </button>
        <button className={'chip' + (mode === 'list' ? ' sel' : '')} onClick={() => setMode('list')}>
          {canWork ? `All bend tickets (${openCount} open)` : `My bend tickets (${tickets.length})`}
        </button>
      </div>

      {mode === 'calc' && (
        <>
          {canSubmit && draft.items.length > 0 && (
            <div className="bd-jump">
              On your ticket: <b>{plural(draft.items.length, 'bend')} · {plural(draftPcs, 'piece')}</b>.{' '}
              <a href="#bend-ticket">Go to the ticket ↓</a>
            </div>
          )}

          {/* bend type */}
          <div className="fieldblock" style={{ marginTop: 18 }}>
            <div className="lblrow"><span className="lbl">Bend type</span></div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {BEND_TYPES.map(t => (
                <button key={t.v} className={'chip' + (type === t.v ? ' sel' : '')}
                  onClick={() => setType(t.v)} style={{ flexDirection: 'column', height: 'auto', padding: '10px 14px', alignItems: 'flex-start' }}>
                  <span>{t.label}</span>
                  <span style={{ fontSize: 10, fontWeight: 400, textTransform: 'none', letterSpacing: 0, marginTop: 3, opacity: .8 }}>{t.blurb}</span>
                </button>
              ))}
            </div>
          </div>

          {/* size + material */}
          <div style={{ display: 'flex', gap: 12, marginTop: 18, flexWrap: 'wrap' }}>
            <div className="fieldblock" style={{ flex: 1, minWidth: 150 }}>
              <div className="lblrow"><span className="lbl">Conduit size</span></div>
              <select className="input" aria-label="Conduit size" value={size} onChange={e => setSize(e.target.value as ConduitSize)} style={{ height: 48, fontSize: 15, width: '100%' }}>
                {BEND_SIZES.map(s => <option key={s} value={s}>{s}"</option>)}
              </select>
            </div>
            <div className="fieldblock" style={{ flex: 1, minWidth: 150 }}>
              <div className="lblrow"><span className="lbl">Material</span></div>
              <select className="input" aria-label="Material" value={material} onChange={e => setMaterial(e.target.value as BendMaterial)} style={{ height: 48, fontSize: 15, width: '100%' }}>
                {BEND_MATERIALS.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
          </div>

          {/* type-specific inputs */}
          <div style={{ display: 'flex', gap: 12, marginTop: 18, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            {(type === 'offset') && numField('Offset depth (in)', depth, setDepth, 'How far the run steps over')}
            {(type === 'saddle3' || type === 'saddle4') && numField('Obstruction height (in)', depth, setDepth, 'How high the hump must clear')}
            {type === 'saddle4' && numField('Obstruction width (in)', width, setWidth, 'Flat run across the top')}
            {type === 'rolling' && numField('Rise — up (in)', rise, setRise)}
            {type === 'rolling' && numField('Roll — over (in)', roll, setRoll)}
            {type === 'kick' && numField('Kick mark from end (in)', start, setStart, 'Where the bend sits')}
            {type === 'kick' && numField('Run past bend (in, optional)', runAfter, setRunAfter, 'Shows the rise gained')}
            {type === 'stub90' && numField('Finished stub height (in)', stub, setStub, 'End of pipe to back of stub')}
            {type === 'offset' && numField('First mark from end (in, optional)', start, setStart, 'Leave blank for relative marks')}
            {type === 'saddle3' && numField('Center from end (in, optional)', start, setStart, 'Leave blank for relative marks')}
            {type === 'saddle4' && numField('First bend from end (in, optional)', start, setStart, 'Leave blank for relative marks')}
          </div>

          {/* angle */}
          {showAngle && (
            <div className="fieldblock" style={{ marginTop: 18 }}>
              <div className="lblrow"><span className="lbl">Bend angle</span></div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {OFFSET_ANGLES.map(a => (
                  <button key={a} className={'chip' + (!custom && angle === a ? ' sel' : '')}
                    onClick={() => { setCustom(false); setAngle(a); }}>{a}°</button>
                ))}
                <button className={'chip' + (custom ? ' sel' : '')} onClick={() => setCustom(true)}>Custom</button>
                {custom && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <input className="input" inputMode="decimal" placeholder="deg" autoFocus aria-label="Custom angle"
                      value={customAngle} onChange={e => setCustomAngle(e.target.value.replace(/[^0-9.]/g, ''))}
                      style={{ height: 44, width: 90, fontSize: 15, textAlign: 'center' }} />
                    <span style={{ fontSize: 13, color: 'var(--color-neutral-600)' }}>° (1–90)</span>
                  </span>
                )}
              </div>
            </div>
          )}

          {/* custom notes for prefab */}
          <div className="fieldblock" style={{ marginTop: 18 }}>
            <div className="lblrow"><span className="lbl">Notes for prefab (optional)</span></div>
            <textarea className="input" rows={2} aria-label="Bend notes" placeholder="Describe anything the calculator can't cover — odd angles, field conditions, which run this is for."
              value={notes} onChange={e => setNotes(e.target.value)} style={{ fontSize: 14, width: '100%' }} />
          </div>

          {/* to-scale sketch */}
          <div style={{ marginTop: 24, background: '#fff', border: '2px solid var(--color-divider)' }}>
            <div style={{ padding: '12px 18px', borderBottom: '1px solid var(--color-neutral-300)' }}>
              <div className="page-cap">Sketch — to scale</div>
            </div>
            <div style={{ padding: 12 }}>
              <BendDiagram input={input} />
            </div>
          </div>

          {/* results */}
          <div style={{ marginTop: 18, background: '#fff', border: '2px solid var(--color-divider)' }}>
            <div style={{ padding: '16px 18px', borderBottom: '1px solid var(--color-neutral-300)' }}>
              <div className="page-cap" style={{ marginBottom: 6 }}>Result</div>
              <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 18 }}>{r.headline}</div>
            </div>

            {r.warnings.length > 0 && (
              <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--color-neutral-300)' }}>
                {r.warnings.map((w, i) => (
                  <div key={i} style={{ color: 'var(--color-accent-700)', fontWeight: 600, fontSize: 13 }}>{w}</div>
                ))}
              </div>
            )}

            {r.marks.length > 0 && (
              <div style={{ padding: '16px 18px', borderBottom: '1px solid var(--color-neutral-300)' }}>
                <div className="page-cap" style={{ marginBottom: 10 }}>Marks</div>
                <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap' }}>
                  {r.marks.map((m, i) => (
                    <div key={i}>
                      <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 26 }}>{toFraction(m.at)}</div>
                      <div style={{ fontSize: 11, color: 'var(--color-neutral-600)', marginTop: 2 }}>{m.label}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ padding: '16px 18px', borderBottom: '1px solid var(--color-neutral-300)' }}>
              <div className="page-cap" style={{ marginBottom: 10 }}>How to bend it</div>
              <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13.5, lineHeight: 1.6 }}>
                {r.steps.map((s, i) => <li key={i}>{s}</li>)}
              </ol>
            </div>

            <div style={{ padding: '16px 18px', display: 'flex', gap: 26, flexWrap: 'wrap' }}>
              {r.figures.map((f, i) => (
                <div key={i}>
                  <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: 15 }}>{f.value}</div>
                  <div style={{ fontSize: 11, color: 'var(--color-neutral-600)', marginTop: 2 }}>{f.label}</div>
                </div>
              ))}
            </div>
          </div>

          {/* add this bend to the ticket */}
          {canSubmit && (
            <section className="bd-add" aria-label="Add this bend to the ticket">
              <div className="bd-add-row">
                <div className="bd-add-label">
                  <label htmlFor="bd-label">What it's for (optional)</label>
                  <input id="bd-label" className="input" placeholder="e.g. Run from LP-2 to box 14" value={label}
                    onChange={e => setLabel(e.target.value.slice(0, 60))} />
                </div>
                <div className="bd-add-qty">
                  <label htmlFor="bd-qty">Quantity</label>
                  <input id="bd-qty" className="input" inputMode="numeric" value={qty}
                    onChange={e => setQty(e.target.value.replace(/\D/g, '').slice(0, 2))} />
                </div>
                <button type="button" className="btn btn-primary" onClick={addToTicket} disabled={Boolean(whyNot)}>
                  Add this bend to the ticket
                </button>
              </div>
              {whyNot && <div className="bd-why">Not ready to add — {whyNot}</div>}
            </section>
          )}

          {/* the ticket */}
          {canSubmit && (
            <section className="bd-ticket" id="bend-ticket" aria-label="Bend ticket">
              <div className="bd-ticket-hd">
                <span className="t">Bend ticket</span>
                <span className="s">{draft.items.length ? `${plural(draft.items.length, 'bend')} · ${plural(draftPcs, 'piece')}` : 'No bends yet'}</span>
              </div>
              {draft.items.length === 0 ? (
                <div className="bd-empty">Work out a bend above and press <b>Add this bend to the ticket</b>. Add as many as you need, then send them together.</div>
              ) : (
                <ol className="bd-list">
                  {draft.items.map((b, i) => {
                    const marks = computeBend(b.input).marks;
                    return (
                      <li key={i} className="bd-row">
                        <span className="bd-n">{i + 1}</span>
                        <div className="bd-row-text">
                          <div className="bd-title">{b.label || 'Bend'}</div>
                          <div className="bd-sum">{itemSummary(b)}</div>
                          {marks.length > 0 && <div className="bd-row-marks">Marks: {marks.map(m => toFraction(m.at)).join(' · ')}</div>}
                          {b.input.notes.trim() && <div className="bd-row-marks">Notes: {b.input.notes}</div>}
                        </div>
                        <label className="bd-row-qty">Qty
                          <input className="input" inputMode="numeric" aria-label={`Bend ${i + 1} quantity`} value={String(b.qty)}
                            onChange={e => setItemQty(i, e.target.value)} />
                        </label>
                        <button type="button" className="btn btn-secondary btn-sm" aria-label={`Remove bend ${i + 1}`} onClick={() => removeItem(i)}>Remove</button>
                      </li>
                    );
                  })}
                </ol>
              )}

              <div className="bd-hdr">
                <div className="bd-cell">
                  <label htmlFor="bd-job">Job name</label>
                  <input id="bd-job" className="input" placeholder="Yale OML" value={draft.job}
                    onChange={e => setDraft({ ...draft, job: e.target.value.slice(0, 120) })} />
                </div>
                <div className="bd-cell">
                  <label htmlFor="bd-need">Date needed</label>
                  <input id="bd-need" className="input" type="date" value={draft.needBy}
                    onChange={e => setDraft({ ...draft, needBy: e.target.value })} />
                </div>
                <div className="bd-cell">
                  <span className="bd-lbl">Priority</span>
                  <div className="bd-seg" role="group" aria-label="Priority">
                    {(['Standard', 'Hot'] as const).map(p => (
                      <button key={p} type="button" aria-pressed={draft.priority === p}
                        className={'chip' + (draft.priority === p ? ' sel' : '')}
                        onClick={() => setDraft({ ...draft, priority: p })}>{p}</button>
                    ))}
                  </div>
                </div>
                <div className="bd-cell full">
                  <label htmlFor="bd-notes">Notes for prefab</label>
                  <textarea id="bd-notes" className="input" rows={2} placeholder="Anything about the whole ticket — delivery, labeling, bundling."
                    value={draft.notes} onChange={e => setDraft({ ...draft, notes: e.target.value.slice(0, 2000) })} />
                </div>
              </div>

              <div className="bd-foot">
                <button className="btn btn-primary" onClick={submit} disabled={busy || !draft.items.length}>
                  {busy ? 'Submitting…' : 'Submit to prefab'}
                </button>
                {draft.items.length > 0 && (
                  <button type="button" className={'btn btn-secondary btn-del' + (confirmClear ? ' confirm' : '')}
                    onClick={() => { if (confirmClear) { setConfirmClear(false); setDraft({ ...draft, items: [] }); } else setConfirmClear(true); }}
                    onBlur={() => setConfirmClear(false)}>
                    {confirmClear ? 'Confirm — remove every bend' : 'Clear bends'}
                  </button>
                )}
              </div>
            </section>
          )}

          <div style={{ marginTop: 14, fontSize: 12, color: 'var(--color-neutral-600)', lineHeight: 1.5 }}>
            Figures come from the B2000's own bend tables. The machine's degree scale is adjustable, so if a
            test bend reads a touch long or short, dial the scale to match — or tell me and I'll tune the number.
          </div>
        </>
      )}

      {mode === 'list' && (
        <>
          {printId && (
            <div className="noprint" style={{ marginTop: 14 }}>
              <button className="btn btn-secondary btn-sm" onClick={() => setPrintId(null)}>← Show all tickets</button>
            </div>
          )}
          {loadErr && <div className="login-err" style={{ marginTop: 14 }}>{loadErr}</div>}
          {!loadErr && tickets.length === 0 && (
            <div className="empty-card">
              <div className="t">{canSubmit ? 'No bend tickets yet' : 'No bends waiting'}</div>
              <div className="s">
                {canSubmit
                  ? 'Add bends from the calculator to a ticket and send it — it will show up here with its status.'
                  : 'Bend tickets from the field land here with the marks and a sketch of every bend.'}
              </div>
            </div>
          )}
          {shown.map(t => (
            <TicketCard key={t.id} ticket={t} canWork={canWork} isAdmin={isAdmin}
              startOpen={printId === t.id || focusId === t.id}
              onAdvance={advance} onDelete={remove} onPrint={setPrintId} />
          ))}
        </>
      )}
    </div>
  );
}

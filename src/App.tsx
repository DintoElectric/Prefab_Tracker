import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ROLE_VIEWS, ROLE_HOME, itemOf, codeFor, inferCls, lineViolation, resolveProfile, specConflicts,
  type PrefabRequest, type RequestLine, type MaterialRow, type SessionUser, type SpecProfile
} from './data/model';
import { api } from './lib/api';
import { queueItems, nextStatus, type QueueItem } from './data/queue';
import type { WirePullSheet } from './data/wirepulls';
import type { WiremoldTicket } from './data/wiremold';
import type { BendTicket } from './data/bendtickets';
import { Login } from './views/Login';
import { Catalog } from './views/Catalog';
import { ConfigDrawer } from './views/ConfigDrawer';
import { Review, type Hdr } from './views/Review';
import { Mine } from './views/Mine';
import { Queue } from './views/Queue';
import { Schedule } from './views/Schedule';
import { History } from './views/History';
import { Ticket } from './views/Ticket';
import { Materials } from './views/Materials';
import { Users } from './views/Users';
import { Profiles } from './views/Profiles';
import { Bends } from './views/Bends';
import { WirePulls } from './views/WirePulls';
import { Wiremold } from './views/Wiremold';

const CART_KEY = 'dinto-prefab-cart-v1';
const ROLE_TAG: Record<string, { cls: string; label: string }> = {
  admin: { cls: 'role-admin', label: 'Admin' },
  prefab: { cls: 'role-prefab', label: 'Prefab dept.' },
  foreman: { cls: 'role-foreman', label: 'Foreman' }
};
const TAB_LABEL: Record<string, string> = {
  catalog: 'Catalog', review: 'Requests', mine: 'Mine', queue: 'Queue',
  schedule: 'Schedule', history: 'History', ticket: 'Ticket', bends: 'Bends', wirepulls: 'Wire Pulls', wiremold: 'Wiremold', materials: 'Materials', profiles: 'Profiles', users: 'Users'
};

interface CartDraft { hdr: Hdr; lines: RequestLine[]; }
const emptyHdr = (): Hdr => ({ job: '', needBy: '', priority: 'Standard', notes: '', profileId: null });

function loadCart(username: string): CartDraft {
  try {
    const all = JSON.parse(localStorage.getItem(CART_KEY) || '{}');
    const mine = all[username];
    if (mine && Array.isArray(mine.lines)) return { hdr: { ...emptyHdr(), ...mine.hdr }, lines: mine.lines };
  } catch { /* fresh */ }
  return { hdr: emptyHdr(), lines: [] };
}
function saveCart(username: string, draft: CartDraft) {
  try {
    const all = JSON.parse(localStorage.getItem(CART_KEY) || '{}');
    all[username] = draft;
    localStorage.setItem(CART_KEY, JSON.stringify(all));
  } catch { /* per-device draft only */ }
}

export default function App() {
  const [booted, setBooted] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [view, setView] = useState('catalog');
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('All');
  const [cart, setCart] = useState<RequestLine[]>([]);
  const [hdr, setHdrState] = useState<Hdr>(emptyHdr());
  const [requests, setRequests] = useState<PrefabRequest[]>([]);
  // The other kinds of ticket, for the Queue and the Schedule (prefab and admin).
  const [wirepulls, setWirepulls] = useState<WirePullSheet[]>([]);
  const [wiremold, setWiremold] = useState<WiremoldTicket[]>([]);
  const [bendTickets, setBendTickets] = useState<BendTicket[]>([]);
  // A ticket opened from the Queue or Schedule, shown in its own tab.
  const [focus, setFocus] = useState<{ view: string; id: string } | null>(null);
  const [materials, setMaterials] = useState<Record<string, MaterialRow[]>>({});
  const [profiles, setProfiles] = useState<SpecProfile[]>([]);
  const [cfgId, setCfgId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<{ img: string; title: string } | null>(null);
  const [toast, setToast] = useState('');
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const toastTimer = useRef<number | undefined>(undefined);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2600);
  }, []);

  // ── bootstrap: session, then data ──
  useEffect(() => {
    (async () => {
      try {
        const { user } = await api.me();
        setUser(user);
      } catch { /* not signed in */ }
      setBooted(true);
    })();
  }, []);

  const refresh = useCallback(async () => {
    if (!user) return;
    try {
      const [{ requests }, { materials }, { profiles }] = await Promise.all([
        api.listRequests(), api.getMaterials(), api.listProfiles()
      ]);
      setRequests(requests);
      setMaterials(materials);
      setProfiles(profiles);
    } catch (e: any) {
      if (e.status === 401) setUser(null);
    }
  }, [user]);

  // Wire pull sheets, wiremold and bend tickets for the Queue and Schedule. Each
  // list is fetched on its own, so one that cannot load never empties the others.
  const refreshTickets = useCallback(async () => {
    if (!user || !ROLE_VIEWS[user.role].includes('queue')) return;
    const [wp, wm, bd] = await Promise.allSettled([api.listWirePulls(), api.listWiremold(), api.listBends()]);
    if (wp.status === 'fulfilled') setWirepulls(wp.value.sheets);
    if (wm.status === 'fulfilled') setWiremold(wm.value.tickets);
    if (bd.status === 'fulfilled') setBendTickets(bd.value.tickets);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const draft = loadCart(user.username);
    setCart(draft.lines);
    setHdrState(draft.hdr);
    setView(ROLE_HOME[user.role]);
    refresh();
    refreshTickets();
  }, [user?.username]);

  // Keep queue/schedule/mine fresh while someone leaves the tab open.
  useEffect(() => {
    if (!user) return;
    const t = window.setInterval(() => {
      if (['queue', 'schedule', 'history', 'mine'].includes(view)) refresh();
      if (['queue', 'schedule', 'history'].includes(view)) refreshTickets();
    }, 30000);
    return () => window.clearInterval(t);
  }, [user, view, refresh, refreshTickets]);

  // Coming back to the Queue or Schedule from another tab, pick up what changed there.
  useEffect(() => {
    if (user && ['queue', 'schedule', 'history'].includes(view)) refreshTickets();
  }, [view]);

  const persistCart = (lines: RequestLine[], h: Hdr) => {
    if (user) saveCart(user.username, { hdr: h, lines });
  };
  const setCartAnd = (lines: RequestLine[]) => { setCart(lines); persistCart(lines, hdr); };
  const setHdr = (h: Hdr) => { setHdrState(h); persistCart(cart, h); };

  // ── view gating: role must allow it AND its subject must resolve ──
  const allowed = user ? ROLE_VIEWS[user.role] : [];
  const effectiveView = useMemo(() => {
    if (!user) return 'catalog';
    let v = allowed.includes(view) ? view : ROLE_HOME[user.role];
    if (v === 'ticket' && !requests.some(r => r.id === ticketId)) {
      v = allowed.includes('queue') ? 'queue' : allowed[0];
    }
    return v;
  }, [user, view, allowed, requests, ticketId]);

  // ── cart mutations ──
  const addToCart = (assemblyId: string, opts: Record<string, string | string[]>, qty: number, mfgPref: Record<string, string>) => {
    const code = codeFor(assemblyId, opts);
    const same = (a: unknown, b: unknown) => JSON.stringify(a || {}) === JSON.stringify(b || {});
    const next = cart.slice();
    const hit = next.findIndex(l => l.assemblyId === assemblyId && l.code === code && same(l.mfgPref, mfgPref) && same(l.opts, opts));
    if (hit >= 0) next[hit] = { ...next[hit], qty: next[hit].qty + qty };
    else next.push({ assemblyId, opts, code, qty, mfgPref: Object.keys(mfgPref).length ? mfgPref : undefined });
    setCartAnd(next);
    setCfgId(null);
    flash(`${qty} × added to the request`);
  };
  const removeLine = (i: number) => { const c = cart.slice(); c.splice(i, 1); setCartAnd(c); };
  const setLineQty = (i: number, qty: number) => {
    const c = cart.slice(); c[i] = { ...c[i], qty }; setCartAnd(c);
  };

  const submit = async () => {
    if (!cart.length) { flash('Add at least one assembly first'); return; }
    if (!hdr.job.trim()) { flash('Job name is required'); return; }
    const profile = resolveProfile(profiles, hdr.profileId);
    if (profile) {
      // Checked specs that contradict each other can't be built to.
      const clashes = specConflicts(profile);
      if (clashes.length) {
        flash(`${profile.name}: no common approved option for ${clashes.join(', ')} — uncheck a spec`);
        return;
      }
      // Catch lines configured before the specs were checked (or under
      // different ones). The server re-checks this regardless.
      const bad = cart.map(l => lineViolation(profile, l.assemblyId, l.opts, l.mfgPref)).find(Boolean);
      if (bad) { flash(bad); return; }
    }
    setSubmitting(true);
    try {
      const { request } = await api.createRequest({
        job: hdr.job, needBy: hdr.needBy, priority: hdr.priority, notes: hdr.notes,
        profileId: profile ? profile.id : null,
        lines: cart.map(l => ({ assemblyId: l.assemblyId, opts: l.opts, code: l.code, qty: l.qty, mfgPref: l.mfgPref as Record<string, string> | undefined }))
      });
      const clearedHdr = { ...hdr, job: '', notes: '' };
      setCart([]); setHdrState(clearedHdr); persistCart([], clearedHdr);
      setRequests(prev => [request, ...prev]);
      setView('mine');
      flash(`${request.id} submitted to prefab`);
    } catch (e: any) {
      flash(e.message || 'Submit failed');
    } finally {
      setSubmitting(false);
    }
  };

  // ── prefab / admin mutations ──
  // (Status steps and build weeks go through patchItem below, for every kind of ticket.)
  const removeRequest = async (id: string) => {
    try {
      await api.deleteRequest(id);
      setRequests(prev => prev.filter(x => x.id !== id));
      if (ticketId === id) { setTicketId(null); setView('queue'); }
      flash(`${id} deleted`);
    } catch (e: any) { flash(e.message || 'Delete failed'); }
  };
  const setLineMfg = async (reqId: string, lineIdx: number, rowIdx: number, mfg: string) => {
    try {
      const { request } = await api.patchRequest(reqId, { lineIdx, rowIdx, mfg });
      setRequests(prev => prev.map(x => x.id === reqId ? request : x));
    } catch (e: any) { flash(e.message || 'Update failed'); }
  };
  const saveMaterials = async (assemblyId: string, rows: MaterialRow[]) => {
    const { rows: clean } = await api.putMaterials(assemblyId, rows);
    setMaterials(prev => ({ ...prev, [assemblyId]: clean }));
  };

  // Per-unit template resolver used by tickets — normalizes legacy rows.
  const tplFor = useCallback((assemblyId: string): MaterialRow[] => {
    return (materials[assemblyId] || []).map(r =>
      r.cls ? r : { ...r, cls: inferCls(r.desc, r.cat) }
    );
  }, [materials]);

  const openTicket = (id: string) => {
    if (!allowed.includes('ticket')) return;
    setTicketId(id);
    setView('ticket');
  };

  // ── every kind of ticket, for the Queue and Schedule ──
  const items = useMemo(
    () => queueItems({ requests, wirepulls, wiremold, bends: bendTickets }),
    [requests, wirepulls, wiremold, bendTickets]
  );
  // A status step or a build week, sent to wherever that kind of ticket lives.
  const patchItem = async (item: QueueItem, body: { status: string } | { week: string | null }) => {
    try {
      if (item.kind === 'request') {
        const { request } = await api.patchRequest(item.id, body);
        setRequests(prev => prev.map(x => (x.id === item.id ? request : x)));
      } else if (item.kind === 'wirepull') {
        const { sheet } = await api.patchWirePull(item.id, body);
        setWirepulls(prev => prev.map(x => (x.id === item.id ? sheet : x)));
      } else if (item.kind === 'wiremold') {
        const { ticket } = await api.patchWiremold(item.id, body);
        setWiremold(prev => prev.map(x => (x.id === item.id ? ticket : x)));
      } else {
        const { ticket } = await api.patchBends(item.id, body);
        setBendTickets(prev => prev.map(x => (x.id === item.id ? ticket : x)));
      }
    } catch (e: any) { flash(e.message || 'Update failed'); }
  };
  const advanceItem = (item: QueueItem) => patchItem(item, { status: nextStatus(item.status) });
  const scheduleItem = (item: QueueItem, week: string | null) => patchItem(item, { week });
  const removeItem = async (item: QueueItem) => {
    if (item.kind === 'request') { await removeRequest(item.id); return; }
    try {
      if (item.kind === 'wirepull') { await api.deleteWirePull(item.id); setWirepulls(prev => prev.filter(x => x.id !== item.id)); }
      else if (item.kind === 'wiremold') { await api.deleteWiremold(item.id); setWiremold(prev => prev.filter(x => x.id !== item.id)); }
      else { await api.deleteBends(item.id); setBendTickets(prev => prev.filter(x => x.id !== item.id)); }
      flash(`${item.id} deleted`);
    } catch (e: any) { flash(e.message || 'Delete failed'); }
  };
  // A catalog request opens its build ticket; the others open in their own tab.
  const TAB_OF: Record<string, string> = { wirepull: 'wirepulls', wiremold: 'wiremold', bend: 'bends' };
  const openItem = (item: QueueItem) => {
    if (item.kind === 'request') { openTicket(item.id); return; }
    const v = TAB_OF[item.kind];
    if (!allowed.includes(v)) return;
    setFocus({ view: v, id: item.id });
    setView(v);
  };
  const focusFor = (v: string) => (focus && focus.view === v ? focus.id : null);

  const signOut = async () => {
    try { await api.logout(); } catch { /* cookie is cleared regardless */ }
    setUser(null);
    setMenuOpen(false);
    setRequests([]); setMaterials({});
    setWirepulls([]); setWiremold([]); setBendTickets([]); setFocus(null);
  };

  // ── render ──
  if (!booted) return null;
  if (!user) {
    return (
      <div className="app noanim">
        <div className="canvas"><Login onSignedIn={setUser} /></div>
      </div>
    );
  }

  const roleTag = ROLE_TAG[user.role];
  const ticketReq = requests.find(r => r.id === ticketId) || null;
  const openQueue = items.filter(r => r.status !== 'Closed').length;
  const badge = (id: string) =>
    id === 'review' && cart.length ? String(cart.length)
      : id === 'queue' && openQueue ? String(openQueue)
        : '';

  return (
    <div className="app noanim">
      <header className="hdr noprint">
        <div className="hdr-row1">
          <div className="brand-block">
            <div className="brand-inner">
              <img src="assets/dinto-mark.png" alt="Dinto Electrical Contractors" />
              <span className="brand-sub">Prefabrication Book</span>
            </div>
          </div>
          <div className="hdr-spacer" />
          <div className="hdr-user">
            <span className={`tagchip ${roleTag.cls}`}>{roleTag.label}</span>
            <div className="acct">
              <button className="acct-btn" onClick={() => setMenuOpen(o => !o)} aria-expanded={menuOpen}>
                <span>{user.name}</span>
                <span aria-hidden="true">▾</span>
              </button>
              {menuOpen && (
                <div className="acct-menu" onMouseLeave={() => setMenuOpen(false)}>
                  <div className="acct-who">Signed in as <strong>{user.username}</strong></div>
                  <button onClick={() => { setPwOpen(true); setMenuOpen(false); }}>Change password</button>
                  <button onClick={signOut}>Sign out</button>
                </div>
              )}
            </div>
          </div>
        </div>
        <nav className="tabs">
          {allowed.map(id => (
            <button key={id} className={'tab' + (effectiveView === id ? ' active' : '')}
              onClick={() => { setFocus(null); setView(id); }}>
              <span className="lbl">{TAB_LABEL[id]}</span>
              {badge(id) && <span className="badge">{badge(id)}</span>}
            </button>
          ))}
        </nav>
      </header>

      <main className="canvas">
        {effectiveView === 'catalog' && (
          <Catalog query={query} setQuery={setQuery} cat={cat} setCat={setCat} cart={cart}
            profiles={profiles} profileId={hdr.profileId || null}
            setProfileId={(id) => setHdr({ ...hdr, profileId: id })}
            onConfigure={setCfgId}
            onZoom={(id, title) => setZoom({ img: `assets/asm-${id}.png`, title })}
            onRemoveLine={removeLine}
            onReview={() => setView('review')} />
        )}
        {effectiveView === 'review' && (
          <Review cart={cart} hdr={hdr} setHdr={setHdr} byName={user.name} profiles={profiles}
            onQty={setLineQty} onRemove={removeLine}
            onSubmit={submit} onBrowse={() => setView('catalog')} submitting={submitting} />
        )}
        {effectiveView === 'mine' && <Mine requests={requests} isAdmin={user.role === 'admin'} />}
        {effectiveView === 'queue' && (
          <Queue items={items} isAdmin={user.role === 'admin'}
            onAdvance={advanceItem} onDelete={removeItem} onOpen={openItem} />
        )}
        {effectiveView === 'schedule' && (
          <Schedule items={items} onSchedule={scheduleItem} onAdvance={advanceItem} onOpen={openItem} />
        )}
        {effectiveView === 'history' && <History items={items} onOpen={openItem} />}
        {effectiveView === 'ticket' && ticketReq && (
          <Ticket req={ticketReq} tplFor={tplFor}
            onBack={() => setView('queue')}
            onSetMfg={(li, ri, mfg) => setLineMfg(ticketReq.id, li, ri, mfg)} />
        )}
        {effectiveView === 'materials' && (
          <Materials materials={materials} onSave={saveMaterials} flash={flash} />
        )}
        {effectiveView === 'profiles' && (
          <Profiles profiles={profiles} onChanged={refresh} flash={flash} />
        )}
        {/* keyed on the focused ticket so opening another one from the queue starts fresh */}
        {effectiveView === 'bends' && <Bends key={focusFor('bends') || 'bends'} user={user} flash={flash} focusId={focusFor('bends')} />}
        {effectiveView === 'wirepulls' && <WirePulls key={focusFor('wirepulls') || 'wirepulls'} user={user} flash={flash} focusId={focusFor('wirepulls')} />}
        {effectiveView === 'wiremold' && <Wiremold key={focusFor('wiremold') || 'wiremold'} user={user} flash={flash} focusId={focusFor('wiremold')} />}
        {effectiveView === 'users' && <Users me={user.username} flash={flash} />}
      </main>

      {cfgId && (
        <ConfigDrawer assemblyId={cfgId}
          profile={resolveProfile(profiles, hdr.profileId)}
          onAdd={(opts, qty, pref) => addToCart(cfgId, opts, qty, pref)}
          onClose={() => setCfgId(null)} />
      )}

      {zoom && (
        <div className="lightbox" onClick={() => setZoom(null)}>
          <div className="lightbox-panel">
            <div className="lightbox-img" style={{ backgroundImage: `url(${zoom.img})` }} role="img" aria-label={zoom.title} />
            <div className="lightbox-cap">{zoom.title}</div>
          </div>
        </div>
      )}

      {pwOpen && <PasswordDialog onClose={() => setPwOpen(false)} flash={flash} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function PasswordDialog({ onClose, flash }: { onClose: () => void; flash: (m: string) => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setErr(''); setBusy(true);
    try {
      await api.changePassword(current, next);
      flash('Password changed');
      onClose();
    } catch (e: any) {
      setErr(e.message || 'Change failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="pw-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="pw-dialog" role="dialog" aria-modal="true" aria-label="Change password">
        <h3>Change password</h3>
        <div className="field">
          <label htmlFor="pw-cur">Current password</label>
          <input id="pw-cur" className="input" type="password" value={current} onChange={e => setCurrent(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="pw-new">New password (at least 8 characters)</label>
          <input id="pw-new" className="input" type="password" value={next} onChange={e => setNext(e.target.value)} />
        </div>
        {err && <div className="login-err" style={{ marginBottom: 10 }}>{err}</div>}
        <div className="pw-actions">
          <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

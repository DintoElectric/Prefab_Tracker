import { useEffect, useState } from 'react';
import { api, type AccountRow, type NotifyStatus } from '../lib/api';
import type { Role } from '../data/model';
import '../styles/notify.css';

const ROLE_LABEL: Record<Role, string> = { foreman: 'Foreman', prefab: 'Prefab dept.', admin: 'Admin' };
// The same test the server applies; the server has the final say.
const looksLikeEmail = (s: string) => /^[^\s@<>,;:"()]+@[^\s@<>,;:"()]+\.[^\s@<>,;:"()]{2,}$/.test(s);
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// ───────────────────────── email notifications ─────────────────────────
// The master switch, the From address, a test email, and how the last send went.
// The Postmark token itself is set in Netlify and never passes through here.
function NotifyPanel({ myEmail, flash }: { myEmail: string; flash: (m: string) => void }) {
  const [st, setSt] = useState<NotifyStatus | null>(null);
  const [from, setFrom] = useState('');
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [loadErr, setLoadErr] = useState('');

  const take = (s: NotifyStatus) => { setSt(s); setFrom(s.from); };
  useEffect(() => {
    api.getNotify().then(take).catch((e: any) => setLoadErr(e.message || 'Could not load the email settings'));
  }, []);

  if (loadErr) return <section className="nt-panel" aria-label="Email notifications"><div className="nt-bad">{loadErr}</div></section>;
  if (!st) return <section className="nt-panel" aria-label="Email notifications"><div className="nt-help">Loading email settings…</div></section>;

  const typed = from.trim().toLowerCase();
  const fromDirty = typed !== st.from;
  const canTurnOn = st.tokenSet && Boolean(st.from) && !fromDirty;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  };
  const saveFrom = () => run(async () => {
    if (typed && !looksLikeEmail(typed)) { flash(`"${from.trim()}" doesn't look like an email address`); return; }
    try {
      take(await api.putNotify({ from: typed }));
      flash(typed ? 'From address saved' : 'From address removed — notifications are off');
    } catch (e: any) { flash(e.message || 'Could not save the From address'); }
  });
  const toggle = () => run(async () => {
    try {
      const s = await api.putNotify({ enabled: !st.enabled });
      take(s);
      flash(s.enabled ? 'Email notifications are on' : 'Email notifications are off');
    } catch (e: any) { flash(e.message || 'Could not change the setting'); }
  });
  const sendTest = () => run(async () => {
    setTest(null);
    try {
      const r = await api.testNotify();
      take(r);
      setTest(r.ok
        ? { ok: true, text: `Test email sent to ${r.to}. Check that inbox (and its junk folder).` }
        : { ok: false, text: r.error || 'The test email was not sent.' });
    } catch (e: any) { setTest({ ok: false, text: e.message || 'The test email was not sent.' }); }
  });

  const steps: { ok: boolean; done: string; todo: string }[] = [
    { ok: st.tokenSet, done: 'Postmark token is set in Netlify',
      todo: 'Postmark token not found — add POSTMARK_SERVER_TOKEN to this site in Netlify, then redeploy' },
    { ok: Boolean(st.from), done: `Sending from ${st.from}`, todo: 'Enter the From address below' },
    { ok: Boolean(myEmail), done: `Test emails go to you at ${myEmail}`, todo: 'Add your own email address in the list below — test emails go to you' }
  ];
  const last = st.last;

  return (
    <section className="nt-panel" aria-label="Email notifications">
      <div className="nt-hd">
        <h3>Email notifications</h3>
        <span className={'nt-state' + (st.enabled ? ' on' : '')} data-testid="nt-state">{st.enabled ? 'On' : 'Off'}</span>
      </div>
      <p className="nt-help">
        A new request, wire pull sheet, wiremold or bend ticket emails everyone with <b>New tickets</b> ticked below
        (prefab accounts start ticked), including whoever submitted it. When a ticket is marked <b>Scheduled</b> or
        <b>Ready</b>, whoever submitted it is emailed if <b>Their updates</b> is ticked.
      </p>

      <ul className="nt-steps">
        {steps.map((s, i) => (
          <li key={i} className={s.ok ? 'ok' : 'todo'}>
            <span className="nt-mark" aria-hidden="true">{s.ok ? '✓' : '!'}</span>
            {s.ok ? s.done : s.todo}
          </li>
        ))}
      </ul>

      <div className="nt-from">
        <label htmlFor="nt-from">From address</label>
        <div className="nt-row">
          <input id="nt-from" className="input" type="email" autoCapitalize="none" spellCheck={false}
            placeholder="prefab@dintoelectric.com" value={from}
            onChange={e => setFrom(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && fromDirty) saveFrom(); }} />
          <button type="button" className="btn btn-secondary" onClick={saveFrom} disabled={busy || !fromDirty}>Save</button>
        </div>
        <div className="nt-help">
          Must be confirmed in Postmark (Sender Signatures), or be on a domain verified there.
        </div>
      </div>

      <div className="nt-acts">
        <button type="button" className="btn btn-secondary" onClick={sendTest}
          disabled={busy || !st.tokenSet || !st.from || fromDirty || !myEmail}>
          Send a test email
        </button>
        <button type="button" className={'btn ' + (st.enabled ? 'btn-secondary' : 'btn-primary')} onClick={toggle}
          disabled={busy || (!st.enabled && !canTurnOn)}>
          {st.enabled ? 'Turn notifications off' : 'Turn notifications on'}
        </button>
        {fromDirty && <span className="nt-help">Save the From address first.</span>}
      </div>
      {test && <div className={test.ok ? 'nt-good' : 'nt-bad'} role="status">{test.text}</div>}

      <div className="nt-last">
        <span className="k">Last email</span>
        {!last ? <span className="nt-help">None sent yet.</span> : (
          <span className={last.failed ? 'nt-bad' : ''}>
            {when(last.at)} · {last.what} · {last.failed
              ? `${last.failed} of ${last.to.length} failed — ${last.error}`
              : `sent to ${last.to.join(', ')}`}
          </span>
        )}
      </div>
    </section>
  );
}

// One person's email address. Saved when the field is left or Enter is pressed.
function EmailCell({ u, flash, onSaved }: { u: AccountRow; flash: (m: string) => void; onSaved: () => void }) {
  const [v, setV] = useState(u.email);
  const [bad, setBad] = useState(false);
  useEffect(() => { setV(u.email); setBad(false); }, [u.email]);
  const save = async () => {
    const next = v.trim().toLowerCase();
    if (next === u.email) { setV(u.email); setBad(false); return; }
    if (next && !looksLikeEmail(next)) { setBad(true); flash(`"${v.trim()}" doesn't look like an email address`); return; }
    try {
      await api.patchUser(u.username, { email: next });
      setBad(false);
      flash(next ? `Email saved for ${u.username}` : `Email removed for ${u.username}`);
      onSaved();
    } catch (e: any) {
      setBad(true);
      flash(e.message || 'Could not save the email');
    }
  };
  return (
    <input className={'input nt-email' + (bad ? ' bad' : '')} type="email" autoCapitalize="none" spellCheck={false}
      aria-label={`Email for ${u.username}`} placeholder="No email" value={v}
      onChange={e => { setV(e.target.value); setBad(false); }}
      onBlur={save}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
  );
}

// ───────────────────────── accounts ─────────────────────────

export function Users({ me, flash }: { me: string; flash: (m: string) => void }) {
  const [users, setUsers] = useState<AccountRow[]>([]);
  const [nu, setNu] = useState({ username: '', name: '', role: 'foreman' as Role, password: '', email: '' });
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const { users } = await api.listUsers();
      setUsers(users);
    } catch (e: any) {
      flash(e.message || 'Could not load accounts');
    }
  };
  useEffect(() => { load(); }, []);

  const create = async () => {
    const email = nu.email.trim().toLowerCase();
    if (email && !looksLikeEmail(email)) { flash(`"${nu.email.trim()}" doesn't look like an email address`); return; }
    setBusy(true);
    try {
      await api.createUser({ ...nu, email });
      setNu({ username: '', name: '', role: 'foreman', password: '', email: '' });
      flash('Account created');
      load();
    } catch (e: any) {
      flash(e.message || 'Could not create the account');
    } finally {
      setBusy(false);
    }
  };

  const resetPw = async (username: string) => {
    const pw = window.prompt(`New password for ${username} (at least 8 characters):`);
    if (!pw) return;
    try {
      await api.patchUser(username, { password: pw });
      flash(`Password reset for ${username}`);
    } catch (e: any) {
      flash(e.message || 'Reset failed');
    }
  };

  const toggleActive = async (u: AccountRow) => {
    try {
      await api.patchUser(u.username, { active: !u.active });
      flash(u.active ? `${u.username} deactivated` : `${u.username} reactivated`);
      load();
    } catch (e: any) {
      flash(e.message || 'Update failed');
    }
  };

  const setRole = async (u: AccountRow, role: Role) => {
    try {
      await api.patchUser(u.username, { role });
      flash(`${u.username} is now ${ROLE_LABEL[role]}`);
      load();
    } catch (e: any) {
      flash(e.message || 'Update failed');
      load();
    }
  };

  const setNotify = async (u: AccountRow, key: 'notifyNew' | 'notifyStatus', on: boolean) => {
    // show the tick straight away; the reload confirms it
    setUsers(list => list.map(x => (x.username === u.username ? { ...x, [key]: on } : x)));
    try {
      await api.patchUser(u.username, { [key]: on });
    } catch (e: any) {
      flash(e.message || 'Update failed');
    }
    load();
  };

  const myEmail = users.find(u => u.username === me)?.email || '';

  return (
    <div className="users-col nt-wide">
      <div className="page-title-row">
        <h1 className="page-title">Accounts</h1>
        <span className="page-cap">Sign-ins, roles, email &amp; permissions</span>
      </div>

      <NotifyPanel myEmail={myEmail} flash={flash} />

      <div className="nt-tablewrap">
        <table className="users-table nt-users">
          <thead>
            <tr>
              <th>Name</th>
              <th style={{ width: 262 }}>Email</th>
              <th style={{ width: 150 }}>Role</th>
              <th style={{ width: 150 }}>Email them about</th>
              <th style={{ width: 96 }}>Status</th>
              <th style={{ width: 236 }} />
            </tr>
          </thead>
          <tbody>
            {users.map(u => (
              <tr key={u.username} className={u.active ? '' : 'inactive'}>
                <td>
                  <div>{u.name}{u.username === me && ' (you)'}</div>
                  <div className="mono nt-uname">{u.username}</div>
                </td>
                <td><EmailCell u={u} flash={flash} onSaved={load} /></td>
                <td>
                  <select className="input" style={{ height: 38, fontSize: 12.5 }} value={u.role}
                    disabled={u.username === me}
                    onChange={e => setRole(u, e.target.value as Role)}>
                    <option value="foreman">Foreman</option>
                    <option value="prefab">Prefab dept.</option>
                    <option value="admin">Admin</option>
                  </select>
                </td>
                <td className={'nt-checks' + (u.email ? '' : ' noemail')}>
                  <label title="An email for every new request, wire pull sheet, wiremold and bend ticket — their own included">
                    <input type="checkbox" aria-label={`${u.username} gets new tickets`} checked={u.notifyNew}
                      onChange={e => setNotify(u, 'notifyNew', e.target.checked)} />
                    New tickets
                  </label>
                  <label title="An email when a ticket they submitted is marked Scheduled or Ready">
                    <input type="checkbox" aria-label={`${u.username} gets updates on their tickets`} checked={u.notifyStatus}
                      onChange={e => setNotify(u, 'notifyStatus', e.target.checked)} />
                    Their updates
                  </label>
                </td>
                <td>{u.active ? 'Active' : 'Deactivated'}</td>
                <td>
                  <div className="q-actions">
                    <button className="btn btn-secondary btn-sm" onClick={() => resetPw(u.username)}>Reset password</button>
                    {u.username !== me && (
                      <button className="btn btn-secondary btn-sm" onClick={() => toggleActive(u)}>
                        {u.active ? 'Deactivate' : 'Reactivate'}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="nt-help nt-under">
        Ticks only matter once the person has an email address. Changes save as you make them.
      </div>

      <div className="user-new">
        <h3>Add an account</h3>
        <div className="grid">
          <div>
            <label htmlFor="nu-name">Display name</label>
            <input id="nu-name" className="input" placeholder="R. Alvarez — Foreman"
              value={nu.name} onChange={e => setNu({ ...nu, name: e.target.value })} />
          </div>
          <div>
            <label htmlFor="nu-user">Username</label>
            <input id="nu-user" className="input" autoCapitalize="none" placeholder="ralvarez"
              value={nu.username} onChange={e => setNu({ ...nu, username: e.target.value })} />
          </div>
          <div>
            <label htmlFor="nu-email">Email (optional)</label>
            <input id="nu-email" className="input" type="email" autoCapitalize="none" spellCheck={false} placeholder="ralvarez@dintoelectric.com"
              value={nu.email} onChange={e => setNu({ ...nu, email: e.target.value })} />
          </div>
          <div>
            <label htmlFor="nu-role">Role</label>
            <select id="nu-role" className="input" value={nu.role}
              onChange={e => setNu({ ...nu, role: e.target.value as Role })}>
              <option value="foreman">Foreman</option>
              <option value="prefab">Prefab dept.</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <div>
            <label htmlFor="nu-pass">Temporary password</label>
            <input id="nu-pass" className="input" placeholder="At least 8 characters"
              value={nu.password} onChange={e => setNu({ ...nu, password: e.target.value })} />
          </div>
        </div>
        <button className="btn btn-primary" onClick={create} disabled={busy}>
          {busy ? 'Creating…' : 'Create account'}
        </button>
      </div>
    </div>
  );
}

import {
  usersStore, currentUser, ensureSeed, hashPassword, json, unauthorized, forbidden,
  type UserRecord, type Role
} from '../lib/store.mts';
import { isEmail, wantsNew, wantsStatus } from '../lib/notify.mts';

const ROLES: Role[] = ['foreman', 'prefab', 'admin'];
// What the Users tab sees. The two notification answers are sent resolved
// (a plain yes/no), so the screen never has to know the role defaults.
const pub = (u: UserRecord) => ({
  username: u.username, name: u.name, role: u.role, active: u.active, createdAt: u.createdAt,
  email: u.email || '', notifyNew: wantsNew(u), notifyStatus: wantsStatus(u)
});
// '' clears the address. Anything else has to look like one.
const cleanEmail = (raw: unknown): { ok: true; email: string } | { ok: false } => {
  const email = String(raw ?? '').trim().toLowerCase();
  return !email || isEmail(email) ? { ok: true, email } : { ok: false };
};

export default async function handler(req: Request, context: any) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  if (user.role !== 'admin') return forbidden();
  await ensureSeed();
  const store = usersStore();
  const username = (context?.params?.username as string | undefined)?.toLowerCase();

  // GET /api/users — list accounts (never returns hashes).
  if (req.method === 'GET' && !username) {
    const { blobs } = await store.list();
    const out: ReturnType<typeof pub>[] = [];
    for (const b of blobs) {
      const rec = (await store.get(b.key, { type: 'json' })) as UserRecord | null;
      if (rec) out.push(pub(rec));
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return json({ users: out });
  }

  // POST /api/users — create an account.
  if (req.method === 'POST' && !username) {
    let body: any;
    try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
    const uname = String(body.username || '').trim().toLowerCase();
    const name = String(body.name || '').trim();
    const role = body.role as Role;
    const password = String(body.password || '');
    if (!/^[a-z0-9._-]{3,32}$/.test(uname)) return json({ error: 'Username: 3–32 characters, letters/numbers/._-' }, 400);
    if (!name) return json({ error: 'Display name is required' }, 400);
    if (!ROLES.includes(role)) return json({ error: 'Role must be foreman, prefab, or admin' }, 400);
    if (password.length < 8) return json({ error: 'Password must be at least 8 characters' }, 400);
    const mail = cleanEmail(body.email);
    if (!mail.ok) return json({ error: 'That does not look like an email address' }, 400);
    if (await store.get(uname)) return json({ error: 'That username is taken' }, 409);
    const { salt, hash } = hashPassword(password);
    const rec: UserRecord = { username: uname, name, role, salt, hash, active: true, createdAt: new Date().toISOString() };
    if (mail.email) rec.email = mail.email;
    await store.setJSON(uname, rec);
    return json({ user: pub(rec) }, 201);
  }

  if (username) {
    const rec = (await store.get(username, { type: 'json' })) as UserRecord | null;
    if (!rec) return json({ error: 'User not found' }, 404);

    // PATCH /api/users/:username — reset password, change role/name, activate/deactivate,
    // set the email address and which notifications it gets.
    if (req.method === 'PATCH') {
      let body: any;
      try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
      if ('password' in body) {
        if (String(body.password).length < 8) return json({ error: 'Password must be at least 8 characters' }, 400);
        const { salt, hash } = hashPassword(String(body.password));
        rec.salt = salt; rec.hash = hash;
      }
      if ('name' in body && String(body.name).trim()) rec.name = String(body.name).trim();
      if ('role' in body) {
        if (!ROLES.includes(body.role)) return json({ error: 'Unknown role' }, 400);
        if (rec.username === user.username && body.role !== 'admin') {
          return json({ error: 'You cannot remove your own admin role' }, 400);
        }
        rec.role = body.role;
      }
      if ('active' in body) {
        if (rec.username === user.username && body.active === false) {
          return json({ error: 'You cannot deactivate your own account' }, 400);
        }
        rec.active = Boolean(body.active);
      }
      if ('email' in body) {
        const mail = cleanEmail(body.email);
        if (!mail.ok) return json({ error: 'That does not look like an email address' }, 400);
        rec.email = mail.email;
      }
      if ('notifyNew' in body) rec.notifyNew = body.notifyNew === true;
      if ('notifyStatus' in body) rec.notifyStatus = body.notifyStatus === true;
      await store.setJSON(username, rec);
      return json({ user: pub(rec) });
    }
  }

  return json({ error: 'Not found' }, 404);
}

export const config = { path: ['/api/users', '/api/users/:username'] };

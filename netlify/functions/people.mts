import { usersStore, currentUser, ensureSeed, json, unauthorized, forbidden, type UserRecord } from '../lib/store.mts';

// GET /api/people — who's who, for prefab and admin: each account's name and
// email address, so a ticket can show who sent it with a link to email them.
// Nothing else about an account is shared here, and foremen can't read it.
export default async function handler(req: Request, _context: any) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  if (user.role === 'foreman') return forbidden();
  if (req.method !== 'GET') return json({ error: 'Not found' }, 404);
  await ensureSeed();
  const store = usersStore();
  const { blobs } = await store.list();
  const people: { username: string; name: string; email: string }[] = [];
  for (const b of blobs) {
    const u = (await store.get(b.key, { type: 'json' })) as UserRecord | null;
    if (u) people.push({ username: u.username, name: u.name, email: u.email || '' });
  }
  people.sort((a, b) => a.name.localeCompare(b.name));
  return json({ people });
}

export const config = { path: '/api/people' };

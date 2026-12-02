import { currentUser, json, unauthorized, forbidden } from '../lib/store.mts';
import { loadSettings, saveSettings, lastResult, tokenSet, isEmail, sendTest } from '../lib/notify.mts';

// Email notification settings — admin only. The Postmark token itself is never
// handled here: it lives in the site's environment variables, and all this
// reports is whether one is present.
const status = async () => ({ tokenSet: tokenSet(), ...(await loadSettings()), last: await lastResult() });

export default async function handler(req: Request, _context: any) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  if (user.role !== 'admin') return forbidden();
  const path = new URL(req.url).pathname.replace(/\/+$/, '');

  // GET /api/notify — is it set up, is it on, and how did the last send go.
  if (path === '/api/notify' && req.method === 'GET') return json(await status());

  // PUT /api/notify — the master switch and the From address.
  if (path === '/api/notify' && req.method === 'PUT') {
    let body: any;
    try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
    const next = await loadSettings();
    if ('from' in body) {
      const from = String(body.from ?? '').trim().toLowerCase();
      if (from && !isEmail(from)) return json({ error: 'That From address does not look like an email address' }, 400);
      next.from = from;
      if (!from) next.enabled = false; // nothing can be sent without one
    }
    if ('enabled' in body) {
      if (body.enabled === true) {
        if (!tokenSet()) return json({ error: 'Add the Postmark token to this site in Netlify (POSTMARK_SERVER_TOKEN) and redeploy before turning notifications on' }, 400);
        if (!next.from) return json({ error: 'Enter the From address before turning notifications on' }, 400);
      }
      next.enabled = body.enabled === true;
    }
    await saveSettings(next);
    return json(await status());
  }

  // POST /api/notify/test — one email to the admin who asked for it.
  if (path === '/api/notify/test' && req.method === 'POST') {
    const result = await sendTest(req, user);
    return json({ ...result, ...(await status()) }, result.ok ? 200 : 400);
  }

  return json({ error: 'Not found' }, 404);
}

export const config = { path: ['/api/notify', '/api/notify/test'] };

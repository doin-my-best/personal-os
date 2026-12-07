import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { ZodError } from 'zod';
import { auth, requireAuth } from './auth.js';
import { db } from './db/client.js';
import { habits, lists } from './db/schema.js';
import { items } from './api/items.js';
import { misc } from './api/misc.js';
import { notesApi } from './api/notes.js';
import { calendarApi } from './api/calendar.js';
import { eventsApi } from './api/events.js';
import { markDirty, startVaultSchedule } from './export/vault.js';
import { adoptOldAreaIcons } from './lib/areas.js';
import { areasApi } from './api/areas.js';
import { daysApi } from './api/days.js';
import { messagesApi } from './api/messages.js';
import { collectionApi } from './api/collection.js';
import { recapApi } from './api/recap.js';
import { getSetting, setSetting } from './lib/settings.js';

async function seed() {
  if (await getSetting('seeded', false)) return;
  const [h] = await db.select({ n: sql<number>`count(*)::int` }).from(habits);
  if (h.n === 0)
    await db.insert(habits).values([
      { name: 'Water', kind: 'count', target: 8, sort: 0 },
      { name: 'Meditate', kind: 'check', target: 1, sort: 1 },
      { name: 'Walk', kind: 'check', target: 1, sort: 2 },
    ]);
  const [l] = await db.select({ n: sql<number>`count(*)::int` }).from(lists);
  if (l.n === 0)
    await db.insert(lists).values([
      { name: 'Watch', section: 'hobbies', sort: 0 },
      { name: 'Read', section: 'hobbies', sort: 1 },
      { name: 'Listen', section: 'hobbies', sort: 2 },
      { name: 'Play', section: 'hobbies', sort: 3 },
      { name: 'Games', section: 'hobbies', sort: 4 },
      { name: 'Groceries', section: 'home', sort: 0 },
    ]);
  await setSetting('seeded', true);
}

export const app = new Hono();

app.onError((err, c) => {
  if (err instanceof ZodError) return c.json({ error: err.issues.map((i) => i.message).join('; ') }, 400);
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  console.error(err);
  return c.json({ error: 'Something went wrong' }, 500);
});

app.get('/api/health', (c) => c.json({ ok: true }));
app.route('/api/auth', auth);

// Any successful change marks the markdown copy as out of date.
app.use('/api/*', async (c, next) => {
  await next();
  const m = c.req.method;
  const p = c.req.path.replace(/^\/os(?=\/)/, '');
  if (m !== 'GET' && c.res.status < 300 && !p.startsWith('/api/auth') && !p.startsWith('/api/vault') && !p.startsWith('/api/folds')) {
    void markDirty();
  }
});

app.route('/api', misc);
app.use('/api/*', requireAuth);
app.route('/api', items);
app.route('/api', notesApi);
app.route('/api', calendarApi);
app.route('/api', eventsApi);
app.route('/api', areasApi);
app.route('/api', daysApi);
app.route('/api', recapApi);
app.route('/api', messagesApi);
app.route('/api', collectionApi);
app.all('/api/*', (c) => c.json({ error: 'We couldn’t find that. It may have been deleted.' }, 404));

const dist = path.resolve(process.cwd(), 'dist');
if (existsSync(dist)) {
  app.use('/*', serveStatic({ root: './dist', rewriteRequestPath: (p) => p.replace(/^\/os(?=\/|$)/, '') }));
  const indexFile = path.join(dist, 'index.html');
  let cached = process.env.NODE_ENV === 'production' ? readFileSync(indexFile, 'utf8') : null;
  app.get('*', (c) => {
    c.header('Cache-Control', 'no-cache');
    return c.html(cached ?? readFileSync(indexFile, 'utf8'));
  });
}

/**
 * The app lives under /os (doinmybest.com/os, through a Cloudflare Worker, and /os on the Replit
 * address). Everything else redirects there. The old service worker at /sw.js is replaced by one
 * that clears its caches and removes itself, so an old home-screen install moves to /os cleanly.
 */
export const server = new Hono();
server.route('/os', app);
server.get('/sw.js', (c) => {
  c.header('Content-Type', 'application/javascript');
  c.header('Cache-Control', 'no-cache');
  return c.body(`self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) await caches.delete(k);
  await self.registration.unregister();
  for (const w of await self.clients.matchAll({ type: 'window' })) w.navigate('/os/');
})()));`);
});
// A 200 page (not a bare redirect) at the root, so platform health checks stay happy.
server.get('/', (c) => c.html('<!doctype html><meta http-equiv="refresh" content="0; url=/os/"><script>location.replace("/os/" + location.search)</script>'));
server.all('/api/*', (c) => c.json({ error: 'The app moved to /os' }, 404));
server.get('*', (c) => c.redirect(`/os${c.req.path}${new URL(c.req.url).search}`, 302));

await seed();
await adoptOldAreaIcons();

if (process.env.NO_LISTEN !== '1') {
  const port = Number(process.env.PORT || (process.env.NODE_ENV === 'production' ? 5000 : 8787));
  serve({ fetch: server.fetch, port, hostname: '0.0.0.0' }, () => console.log(`Doin’ My Best listening on :${port}/os`));
  startVaultSchedule();
}

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { ZodError } from 'zod';
import { auth, requireAuth, sessionTenant, tidyAuth } from './auth.js';
import { inRequest, withTenant } from './db/tenant.js';
import { currentPlan } from './api/plan.js';
import { APP_ICON_IDS } from '../src/features/looks/icons.js';
import { items } from './api/items.js';
import { misc } from './api/misc.js';
import { notesApi } from './api/notes.js';
import { calendarApi } from './api/calendar.js';
import { eventsApi } from './api/events.js';
import { startVaultSchedule } from './export/vault.js';
import { adoptOldAreaIcons } from './lib/areas.js';
import { areasApi } from './api/areas.js';
import { daysApi } from './api/days.js';
import { messagesApi } from './api/messages.js';
import { collectionApi } from './api/collection.js';
import { recapApi } from './api/recap.js';
import { backfillPeople, mergePlayLists, seed } from './lib/seed.js';
import { dataApi } from './api/data.js';
import { emailBackupApi, startEmailBackups } from './export/emailBackup.js';
import { graphApi } from './api/graph.js';
import { planApi } from './api/plan.js';
import { billingApi, stripeWebhook } from './api/billing.js';
import { loadPushKeys, pushApi, pushTick, startPushClock } from './api/push.js';
import { asOwner, forEachTenant } from './lib/accounts.js';
import { getSetting, setSetting } from './lib/settings.js';
import { OWNER_DAILY_TEMPLATE } from './lib/daily.js';

// A stray failed promise gets logged, not allowed to take the whole server down with it.
process.on('unhandledRejection', (e) => console.error('unhandled rejection:', (e as Error)?.stack ?? e));
import { gettingStartedApi } from './api/gettingStarted.js';

export const app = new Hono();
// Every request is marked as one, so a query that forgets to pick an account inside someone else's request
// stops instead of reading the owner's data (see tenant.ts).
app.use('*', (c, next) => inRequest(next));
// Requests stay a sensible size: 2 MB for everyday saves, more for bringing back a full backup.
const tooBig = bodyLimit({ maxSize: 2 * 1024 * 1024, onError: (c) => c.json({ error: 'That’s too big to send in one go.' }, 413) });
const backupSize = bodyLimit({ maxSize: 60 * 1024 * 1024, onError: (c) => c.json({ error: 'That backup file is too big to bring in.' }, 413) });
app.use('/api/*', (c, next) => (c.req.path.endsWith('/api/import') ? backupSize(c, next) : tooBig(c, next)));

app.onError((err, c) => {
  if (err instanceof ZodError) return c.json({ error: err.issues.map((i) => i.message).join('; ') }, 400);
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  console.error(err);
  return c.json({ error: 'Something went wrong' }, 500);
});

app.get('/api/health', (c) => c.json({ ok: true }));
app.route('/api/auth', auth);

app.route('/api', misc);
app.route('/api', pushTick);
app.route('/api', stripeWebhook);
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
app.route('/api', dataApi);
app.route('/api', emailBackupApi);
app.route('/api', graphApi);
app.route('/api', pushApi);
app.route('/api', planApi);
app.route('/api', billingApi);
app.route('/api', gettingStartedApi);
app.all('/api/*', (c) => c.json({ error: 'We couldn’t find that. It may have been deleted.' }, 404));

const dist = path.resolve(process.cwd(), 'dist');
if (existsSync(dist)) {
  // The app's manifest carries your chosen Home Screen icon (a Doin' More pick), so Android and desktop installs
  // show it too. Anyone signed out, or not on Doin' More, gets the classic one.
  const manifestFile = path.join(dist, 'manifest.webmanifest');
  app.get('/manifest.webmanifest', async (c) => {
    if (!existsSync(manifestFile)) return c.notFound();
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as { icons?: { src: string; sizes: string; type: string; purpose?: string }[] };
    let icon = 'classic';
    try {
      const me = await sessionTenant(c);
      if (me)
        icon = await withTenant(me, async () =>
          (await currentPlan()).active ? await getSetting<string>('appIcon', 'classic') : 'classic',
        );
    } catch {
      /* fall back to the classic icon */
    }
    if (icon !== 'classic' && APP_ICON_IDS.includes(icon))
      manifest.icons = [
        { src: `icons/${icon}-192.png`, sizes: '192x192', type: 'image/png' },
        { src: `icons/${icon}-512.png`, sizes: '512x512', type: 'image/png' },
        { src: `icons/${icon}-512-maskable.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ];
    c.header('Cache-Control', 'no-cache');
    c.header('Content-Type', 'application/manifest+json');
    return c.body(JSON.stringify(manifest));
  });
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
// The home page at the root: what Doin' My Best is, with a way in. Read once in production.
const homeFile = path.resolve(process.cwd(), 'site', 'home.html');
const homeCached = process.env.NODE_ENV === 'production' && existsSync(homeFile) ? readFileSync(homeFile, 'utf8') : null;
server.get('/', (c) => {
  c.header('Cache-Control', 'no-cache');
  if (homeCached) return c.html(homeCached);
  if (existsSync(homeFile)) return c.html(readFileSync(homeFile, 'utf8'));
  return c.html('<!doctype html><meta http-equiv="refresh" content="0; url=/os/"><script>location.replace("/os/" + location.search)</script>');
});
// The privacy policy and terms, plain pages beside the home page.
for (const page of ['privacy', 'terms']) {
  const file = path.resolve(process.cwd(), 'site', `${page}.html`);
  const cached = process.env.NODE_ENV === 'production' && existsSync(file) ? readFileSync(file, 'utf8') : null;
  server.get(`/${page}`, (c) => {
    c.header('Cache-Control', 'no-cache');
    if (cached) return c.html(cached);
    if (existsSync(file)) return c.html(readFileSync(file, 'utf8'));
    return c.notFound();
  });
}
server.all('/api/*', (c) => c.json({ error: 'The app moved to /os' }, 404));
server.get('*', (c) => c.redirect(`/os${c.req.path}${new URL(c.req.url).search}`, 302));

// Each person's one-time tidy-ups, and the app's push keys.
// Each runs once per account and is then noted as done, so starting up stays quick however many people
// there are. Bump TIDY when a new one is added.
const TIDY = 1;
await forEachTenant('startup', async () => {
  if ((await getSetting<number>('startupTidy', 0)) >= TIDY) return;
  await seed();
  await mergePlayLists();
  await backfillPeople();
  await adoptOldAreaIcons();
  await setSetting('startupTidy', TIDY);
});
await loadPushKeys();
// The daily template used to default to the owner's own sections; keep them for the owner.
await asOwner(async () => {
  if ((await getSetting<string | null>('dailyTemplate', null)) === null) await setSetting('dailyTemplate', OWNER_DAILY_TEMPLATE);
});

if (process.env.NO_LISTEN !== '1') {
  const port = Number(process.env.PORT || (process.env.NODE_ENV === 'production' ? 5000 : 8787));
  serve({ fetch: server.fetch, port, hostname: '0.0.0.0' }, () => console.log(`Doin’ My Best listening on :${port}/os`));
  startVaultSchedule();
  startPushClock();
  startEmailBackups();
  setInterval(() => void tidyAuth().catch((e) => console.warn('auth tidy-up failed:', (e as Error)?.message ?? e)), 60 * 60_000).unref?.();
}

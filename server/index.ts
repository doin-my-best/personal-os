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
import { markDirty, startVaultSchedule } from './export/vault.js';
import { numberWorkTasks } from './lib/numbering.js';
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
  if (m !== 'GET' && c.res.status < 300 && !c.req.path.startsWith('/api/auth') && !c.req.path.startsWith('/api/vault') && !c.req.path.startsWith('/api/folds')) {
    void markDirty();
  }
});

app.route('/api', misc);
app.use('/api/*', requireAuth);
app.route('/api', items);
app.route('/api', notesApi);
app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));

const dist = path.resolve(process.cwd(), 'dist');
if (existsSync(dist)) {
  app.use('/*', serveStatic({ root: './dist' }));
  const indexFile = path.join(dist, 'index.html');
  let cached = process.env.NODE_ENV === 'production' ? readFileSync(indexFile, 'utf8') : null;
  app.get('*', (c) => {
    c.header('Cache-Control', 'no-cache');
    return c.html(cached ?? readFileSync(indexFile, 'utf8'));
  });
}

await seed();
await numberWorkTasks(db);

if (process.env.NO_LISTEN !== '1') {
  const port = Number(process.env.PORT || (process.env.NODE_ENV === 'production' ? 5000 : 8787));
  serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, () => console.log(`Personal OS listening on :${port}`));
  startVaultSchedule();
}

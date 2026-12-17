import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.NODE_ENV = 'test';
delete process.env.DEV_AUTH_BYPASS;

const { app } = await import('../server/index.js');
const { db, shared } = await import('../server/db/client.js');
const { tasks, users } = await import('../server/db/schema.js');
const { inRequest, markRequestFor, withTenant } = await import('../server/db/tenant.js');
const { asOwner, owner } = await import('../server/lib/accounts.js');
const { outbox } = await import('../server/lib/mail.js');

async function call(method: string, path: string, body?: unknown, cookie = '') {
  const res = await app.request(path, {
    method,
    headers: { cookie, 'x-forwarded-for': '10.2.0.' + Math.floor(Math.random() * 200), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const session = /pos_session=([^;]+)/.exec(res.headers.get('set-cookie') ?? '')?.[1];
  return { status: res.status, data: (await res.json().catch(() => null)) as any, cookie: session ? `pos_session=${session}` : '' };
}
const lastCode = (to: string) => /\b(\d{6})\b/.exec([...outbox].reverse().find((m) => m.to === to)!.text)![1];

/** A second account, and a task in the owner's data that it must never see. */
async function setup() {
  await asOwner(() => db.insert(tasks).values({ title: 'Owner secret' }));
  const email = `guest${Math.floor(Math.random() * 1e6)}@example.com`;
  await call('POST', '/api/auth/email/start', { email });
  const s = await call('POST', '/api/auth/email/verify', { email, code: lastCode(email) });
  const [u] = await shared.select().from(users).where(eq(users.email, email));
  return { cookie: s.cookie, guest: { userId: u.id, schema: u.schema } };
}

test('a second account sees none of the owner’s tasks through the app', async () => {
  const { cookie } = await setup();
  const list = await call('GET', '/api/tasks', undefined, cookie);
  assert.equal(list.status, 200);
  assert.ok(!JSON.stringify(list.data).includes('Owner secret'));
});

test('inside someone else’s request, a query with no account set stops instead of reading the owner’s data', async () => {
  const { guest } = await setup();
  await inRequest(async () => {
    markRequestFor(guest);
    await assert.rejects(async () => db.select().from(tasks), /No account is set/);
  });
  // Signed out is the same.
  await inRequest(async () => {
    await assert.rejects(async () => db.select().from(tasks), /No account is set/);
  });
  // The owner's own request, and background work outside any request, still reach the owner's data.
  const me = await owner();
  const mine = await inRequest(async () => {
    markRequestFor(me);
    return db.select().from(tasks);
  });
  assert.ok(mine.some((t) => t.title === 'Owner secret'));
  assert.ok((await db.select().from(tasks)).some((t) => t.title === 'Owner secret'));
});

test('work that outlives a request (a timer, an unawaited promise) can’t fall back to the owner’s data', async () => {
  const { guest } = await setup();
  let late: Promise<unknown> | null = null;
  let lost: Promise<unknown> | null = null;
  await inRequest(async () => {
    markRequestFor(guest);
    await withTenant(guest, async () => {
      // Runs after this person's turn is over: their connection has been handed back.
      late = new Promise((resolve, reject) => setTimeout(() => { try { db.select().from(tasks).then(resolve, reject); } catch (e) { reject(e); } }, 20));
    });
    // A timer started in the request but outside the person's turn: no account at all.
    lost = new Promise((resolve, reject) => setTimeout(() => { try { db.select().from(tasks).then(resolve, reject); } catch (e) { reject(e); } }, 20));
  });
  const outcome = (p: Promise<unknown>) => p.then(() => 'read something', (e: Error) => e.message);
  const [a, b] = await Promise.all([outcome(late!), outcome(lost!)]);
  assert.match(a, /ran after its request ended/);
  assert.match(b, /No account is set/);
});

test('a timer set during the owner’s turn that later asks for the owner again gets a fresh connection', async () => {
  const later = await new Promise<unknown>((resolve, reject) =>
    void asOwner(async () => {
      setTimeout(() => void asOwner(() => db.select().from(tasks)).then(resolve, reject), 20);
    }),
  );
  assert.ok(Array.isArray(later));
});

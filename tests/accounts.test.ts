import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.NODE_ENV = 'test';
delete process.env.DEV_AUTH_BYPASS;

const { app } = await import('../server/index.js');
const { shared, sharedExec, migrationsFolder } = await import('../server/db/client.js');
const { sessions } = await import('../server/db/schema.js');
const { createUser } = await import('../server/db/tenant.js');
const { owner } = await import('../server/lib/accounts.js');

async function signIn(userId: string) {
  const token = randomBytes(24).toString('base64url');
  await shared.insert(sessions).values({ tokenHash: createHash('sha256').update(token).digest('hex'), userId, expiresAt: new Date(Date.now() + 86_400_000) });
  return `pos_session=${token}`;
}

async function call(cookie: string, method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json().catch(() => null)) as any };
}

test('two accounts never see each other’s tasks, notes, or settings', async () => {
  const me = await owner();
  const other = await createUser(sharedExec, migrationsFolder, 'friend@example.com');
  const a = await signIn(me.userId);
  const b = await signIn(other.userId);

  const t = await call(a, 'POST', '/api/tasks', { id: crypto.randomUUID(), title: 'Owner secret task', area: 'work' });
  assert.equal(t.status, 201);
  const n = await call(b, 'POST', '/api/notes', { title: 'Friend note', body: 'hello' });
  assert.ok(n.status < 300, `note made: ${n.status}`);

  const search = await call(b, 'GET', '/api/search?q=secret');
  assert.equal(JSON.stringify(search.data).includes('Owner secret task'), false);
  const theirs = await call(b, 'GET', `/api/tasks/${t.data.id}`);
  assert.equal(theirs.status, 404);
  const mine = await call(a, 'GET', `/api/tasks/${t.data.id}`);
  assert.equal(mine.status, 200);

  await call(b, 'PATCH', '/api/settings', { accent: '#123456' });
  const s1 = await call(a, 'GET', '/api/settings');
  const s2 = await call(b, 'GET', '/api/settings');
  assert.notEqual(s1.data.accent, '#123456');
  assert.equal(s2.data.accent, '#123456');
});

test('signed out gets nothing', async () => {
  const r = await call('', 'GET', '/api/today');
  assert.equal(r.status, 401);
});

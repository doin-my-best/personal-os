import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.NODE_ENV = 'test';
delete process.env.DEV_AUTH_BYPASS;
delete process.env.APP_TZ;

const { app } = await import('../server/index.js');
const { shared, sharedExec, migrationsFolder } = await import('../server/db/client.js');
const { sessions } = await import('../server/db/schema.js');
const { createUser, withTenant, isTimeZone } = await import('../server/db/tenant.js');
const { owner } = await import('../server/lib/accounts.js');
const { todayIn, appTz, DEFAULT_TZ } = await import('../server/lib/dates.js');
const { setSetting } = await import('../server/lib/settings.js');
const { outbox } = await import('../server/lib/mail.js');

async function signIn(userId: string) {
  const token = randomBytes(24).toString('base64url');
  await shared.insert(sessions).values({ tokenHash: createHash('sha256').update(token).digest('hex'), userId, expiresAt: new Date(Date.now() + 86_400_000) });
  return `pos_session=${token}`;
}
async function call(cookie: string, method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: { cookie, 'x-forwarded-for': '10.1.0.' + Math.floor(Math.random() * 200), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie') ?? '';
  const s = /pos_session=([^;]+)/.exec(set)?.[1];
  return { status: res.status, data: (await res.json().catch(() => null)) as any, cookie: s ? `pos_session=${s}` : '' };
}

test('the owner keeps the default zone; a bad zone is refused', async () => {
  assert.equal(DEFAULT_TZ, 'America/New_York');
  const me = await owner();
  const a = await signIn(me.userId);
  assert.equal((await call(a, 'GET', '/api/settings')).data.tz, 'America/New_York');
  assert.equal((await call(a, 'PATCH', '/api/settings', { tz: 'Mars/Olympus_Mons' })).status, 400);
  assert.equal(isTimeZone('Europe/London'), true);
  assert.equal(isTimeZone('nope'), false);
  assert.equal(isTimeZone(42), false);
});

test('two accounts on opposite sides of the date line see different todays', async () => {
  const east = await createUser(sharedExec, migrationsFolder, 'kiribati@example.com');
  const west = await createUser(sharedExec, migrationsFolder, 'samoa@example.com');
  await withTenant(east, () => setSetting('tz', 'Pacific/Kiritimati'));
  await withTenant(west, () => setSetting('tz', 'Pacific/Pago_Pago'));
  const [e, w] = [await withTenant(east, async () => [appTz(), todayIn()]), await withTenant(west, async () => [appTz(), todayIn()])];
  assert.equal(e[0], 'Pacific/Kiritimati');
  assert.equal(w[0], 'Pacific/Pago_Pago');
  // 25 hours apart: never the same calendar date.
  assert.notEqual(e[1], w[1]);
  // Outside anyone's turn, the default applies.
  assert.equal(appTz(), 'America/New_York');
  const b = await signIn(west.userId);
  assert.equal((await call(b, 'GET', '/api/settings')).data.tz, 'Pacific/Pago_Pago');
  assert.equal((await call(b, 'PATCH', '/api/settings', { tz: 'Europe/London' })).status, 200);
  assert.equal((await call(b, 'GET', '/api/settings')).data.tz, 'Europe/London');
});

test('a new account takes the zone of the device it signed up on', async () => {
  const email = 'tokyo@example.com';
  await call('', 'POST', '/api/auth/email/start', { email });
  const code = /\b(\d{6})\b/.exec([...outbox].reverse().find((m) => m.to === email)!.text)![1];
  const r = await call('', 'POST', '/api/auth/email/verify', { email, code, tz: 'Asia/Tokyo' });
  assert.equal(r.data.isNew, true);
  const s = await call(r.cookie, 'GET', '/api/settings');
  assert.equal(s.data.tz, 'Asia/Tokyo');
  assert.equal(s.data.isOwner, false);
  assert.equal(s.data.name, null);
  await call(r.cookie, 'PATCH', '/api/settings', { name: 'Kenji' });
  assert.equal((await call(r.cookie, 'GET', '/api/settings')).data.name, 'Kenji');
});

test('the GitHub copy is the owner’s only', async () => {
  const other = await createUser(sharedExec, migrationsFolder, 'nogit@example.com');
  const c = await signIn(other.userId);
  const s = await call(c, 'GET', '/api/settings');
  assert.equal(s.data.vault.available, false);
  assert.equal(s.data.vault.repo, null);
  assert.equal((await call(c, 'POST', '/api/vault/sync')).status, 403);
});

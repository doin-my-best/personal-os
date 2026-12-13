import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.NODE_ENV = 'test';
delete process.env.DEV_AUTH_BYPASS;

const { app } = await import('../server/index.js');
const { outbox } = await import('../server/lib/mail.js');
const { owner } = await import('../server/lib/accounts.js');
const { withTenant } = await import('../server/db/tenant.js');
const { db } = await import('../server/db/client.js');
const { catchUpMessages, recapKey } = await import('../server/lib/messages.js');

async function call(method: string, path: string, body?: unknown, cookie = '') {
  const res = await app.request(path, {
    method,
    headers: { cookie, 'x-forwarded-for': `10.1.0.${Math.floor(Math.random() * 200)}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const session = /pos_session=([^;]+)/.exec(res.headers.get('set-cookie') ?? '')?.[1];
  return { status: res.status, data: (await res.json().catch(() => null)) as any, cookie: session ? `pos_session=${session}` : '' };
}

async function signUp(email: string) {
  await call('POST', '/api/auth/email/start', { email });
  const code = /\b(\d{6})\b/.exec([...outbox].reverse().find((m) => m.to === email)!.text)![1];
  const r = await call('POST', '/api/auth/email/verify', { email, code, tz: 'America/Chicago' });
  assert.equal(r.status, 200);
  return r.cookie;
}

const todayIn = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

test('a new account is told the tour is coming before anything paints, until it’s seen', async () => {
  const cookie = await signUp('first@example.com');
  assert.equal((await call('GET', '/api/auth/state', undefined, cookie)).data.tour, true);
  await call('PATCH', '/api/settings', { onboardingSeen: true }, cookie);
  assert.equal((await call('GET', '/api/auth/state', undefined, cookie)).data.tour, false);
  assert.equal((await call('GET', '/api/auth/state')).data.tour, false);
});

test('a new account knows the day it began, so Daybreak can wait', async () => {
  const cookie = await signUp('since@example.com');
  const s = (await call('GET', '/api/settings', undefined, cookie)).data;
  assert.equal(s.since, todayIn('America/Chicago'));
});

test('a new account hears only the welcome, never "your recap is ready" for a week before it began', async () => {
  const cookie = await signUp('norecap@example.com');
  const msgs = (await call('GET', '/api/messages', undefined, cookie)).data.messages;
  assert.deepEqual(
    msgs.map((m: any) => m.kind),
    ['welcome'],
  );
  assert.equal((await call('GET', '/api/recap/settings', undefined, cookie)).data.unseen, false);
});

test('recaps count only whole weeks that began on or after the first day', async () => {
  await withTenant(await owner(), async () => {
    const { setSetting } = await import('../server/lib/settings.js');
    await setSetting('messagesSince', '2027-03-10');
    // The week of Mar 8 to 14 began before the first day: no note.
    await catchUpMessages(db, '2027-03-14', null, '2027-03-15');
    // The week of Mar 15 to 21 is theirs.
    await catchUpMessages(db, '2027-03-21', null, '2027-03-22');
    const keys = (await db.query.messages.findMany()).map((m) => m.key);
    assert.ok(!keys.includes(recapKey('2027-03-14')));
    assert.ok(keys.includes(recapKey('2027-03-21')));
  });
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.NODE_ENV = 'test';
delete process.env.DEV_AUTH_BYPASS;

const { app } = await import('../server/index.js');
const { outbox } = await import('../server/lib/mail.js');

async function call(method: string, path: string, body?: unknown, cookie = '') {
  const res = await app.request(path, {
    method,
    headers: { cookie, 'x-forwarded-for': '10.0.0.' + Math.floor(Math.random() * 200), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie') ?? '';
  const session = /pos_session=([^;]+)/.exec(set)?.[1];
  return { status: res.status, data: (await res.json().catch(() => null)) as any, cookie: session ? `pos_session=${session}` : '' };
}
const lastCode = (to: string) => /\b(\d{6})\b/.exec([...outbox].reverse().find((m) => m.to === to)!.text)![1];

test('sign up with an email code, then sign back in to the same account', async () => {
  const email = 'New.Person@Example.com';
  assert.equal((await call('POST', '/api/auth/email/start', { email })).status, 200);
  const code = lastCode('new.person@example.com');
  assert.match(outbox.at(-1)!.subject, /is your Doin’ My Best code/);

  const wrong = await call('POST', '/api/auth/email/verify', { email, code: code === '000000' ? '111111' : '000000' });
  assert.equal(wrong.status, 400);
  const ok = await call('POST', '/api/auth/email/verify', { email, code });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.isNew, true);
  assert.ok(ok.cookie);

  const t = await call('POST', '/api/tasks', { id: crypto.randomUUID(), title: 'My first task', area: null }, ok.cookie);
  assert.equal(t.status, 201);
  const acct = await call('GET', '/api/auth/account', undefined, ok.cookie);
  assert.equal(acct.data.email, 'new.person@example.com');
  assert.equal(acct.data.isOwner, false);

  // A code can't be used twice.
  assert.equal((await call('POST', '/api/auth/email/verify', { email, code })).status, 400);

  await call('POST', '/api/auth/email/start', { email });
  const again = await call('POST', '/api/auth/email/verify', { email, code: lastCode('new.person@example.com') });
  assert.equal(again.data.isNew, false);
  const mine = await call('GET', `/api/tasks/${t.data.id}`, undefined, again.cookie);
  assert.equal(mine.status, 200);
});

test('five wrong guesses spend the code', async () => {
  const email = 'guess@example.com';
  await call('POST', '/api/auth/email/start', { email });
  const code = lastCode(email);
  const bad = code === '999999' ? '999998' : '999999';
  for (let i = 0; i < 5; i++) await call('POST', '/api/auth/email/verify', { email, code: bad });
  assert.equal((await call('POST', '/api/auth/email/verify', { email, code })).status, 400);
});

test('deleting an account removes it; signing in again starts fresh', async () => {
  const email = 'leaving@example.com';
  await call('POST', '/api/auth/email/start', { email });
  const s = await call('POST', '/api/auth/email/verify', { email, code: lastCode(email) });
  const t = await call('POST', '/api/tasks', { id: crypto.randomUUID(), title: 'Leaving soon', area: null }, s.cookie);
  assert.equal((await call('POST', '/api/auth/account/delete', { confirm: 'nope' }, s.cookie)).status, 400);
  assert.equal((await call('POST', '/api/auth/account/delete', { confirm: email }, s.cookie)).status, 200);
  assert.equal((await call('GET', '/api/today', undefined, s.cookie)).status, 401);
  await new Promise((r) => setTimeout(r, 300));
  await call('POST', '/api/auth/email/start', { email });
  const back = await call('POST', '/api/auth/email/verify', { email, code: lastCode(email) });
  assert.equal(back.data.isNew, true);
  assert.equal((await call('GET', `/api/tasks/${t.data.id}`, undefined, back.cookie)).status, 404);
});

test('getting started: new accounts get it, steps check themselves off, and it closes for good', async () => {
  const email = 'starter@example.com';
  await call('POST', '/api/auth/email/start', { email });
  const s = await call('POST', '/api/auth/email/verify', { email, code: lastCode(email) });
  let gs = await call('GET', '/api/getting-started', undefined, s.cookie);
  assert.equal(gs.data.show, true);
  assert.equal(gs.data.steps.task, false);
  const t = await call('POST', '/api/tasks', { id: crypto.randomUUID(), title: 'First one', area: 'home' }, s.cookie);
  await call('PATCH', `/api/tasks/${t.data.id}`, { status: 'done' }, s.cookie);
  gs = await call('GET', '/api/getting-started', undefined, s.cookie);
  assert.equal(gs.data.steps.task, true);
  assert.equal(gs.data.steps.done, true);
  assert.equal(gs.data.done, false);
  // Opening Add or Edit on Today is enough for "Make Today your own."
  assert.equal(gs.data.steps.today, false);
  await call('POST', '/api/getting-started/seen/today', {}, s.cookie);
  gs = await call('GET', '/api/getting-started', undefined, s.cookie);
  assert.equal(gs.data.steps.today, true);
  // The note tips can be put away for good.
  await call('PATCH', '/api/settings', { noteTipsDismissed: true }, s.cookie);
  const st = await call('GET', '/api/settings', undefined, s.cookie);
  assert.equal(st.data.noteTipsDismissed, true);
  await call('POST', '/api/getting-started/close', {}, s.cookie);
  gs = await call('GET', '/api/getting-started', undefined, s.cookie);
  assert.equal(gs.data.show, false);
});

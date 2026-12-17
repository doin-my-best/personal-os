import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.NODE_ENV = 'test';
process.env.SIGNUP_HOURLY_LIMIT = '3';
delete process.env.DEV_AUTH_BYPASS;

const { app } = await import('../server/index.js');
const { outbox } = await import('../server/lib/mail.js');

const req = (path: string, body: unknown, ip: string, cookie = '') =>
  app.request(path, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip, cookie } });
const lastCode = (to: string) => /\b(\d{6})\b/.exec([...outbox].reverse().find((m) => m.to === to)!.text)![1];
async function signUp(email: string) {
  await req('/api/auth/email/start', { email }, `10.9.${Math.floor(Math.random() * 250)}.1`);
  return req('/api/auth/email/verify', { email, code: lastCode(email) }, '10.9.0.9');
}

test('past the hourly limit, new accounts pause, but existing ones still sign in', async () => {
  // The owner counts as the first account this hour in a fresh test database.
  assert.equal((await signUp('first@example.com')).status, 200);
  assert.equal((await signUp('second@example.com')).status, 200);
  const third = await signUp('third@example.com');
  assert.equal(third.status, 503);
  assert.match(((await third.json()) as any).error, /paused/);
  assert.equal((await signUp('first@example.com')).status, 200);
});

test('one connection can’t ask for codes without end, even if it fakes where it’s from', async () => {
  let last = 200;
  for (let i = 0; i < 22; i++) {
    const r = await app.request('/api/auth/email/start', {
      method: 'POST',
      body: JSON.stringify({ email: `flood${i}@example.com` }),
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '10.8.0.1', 'x-forwarded-for': `1.2.3.${i}` },
    });
    last = r.status;
  }
  assert.equal(last, 429);
});

test('oversized requests are turned away; a full backup may be bigger', async () => {
  const big = 'x'.repeat(3 * 1024 * 1024);
  const r = await req('/api/auth/email/start', { email: 'a@example.com', pad: big }, '10.7.0.1');
  assert.equal(r.status, 413);
  const s = await signUp('first@example.com'); // An existing account: new ones are paused by the first test's limit.
  const cookie = /pos_session=[^;]+/.exec(s.headers.get('set-cookie') ?? '')![0];
  const imp = await req('/api/import', { confirm: 'nope', backup: { pad: big } }, '10.7.0.2', cookie);
  assert.equal(imp.status, 400); // Reached the import itself (which wants “replace”), not stopped for size.
});

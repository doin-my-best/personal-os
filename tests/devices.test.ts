import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.NODE_ENV = 'test';
delete process.env.DEV_AUTH_BYPASS;

const { app } = await import('../server/index.js');
const { outbox } = await import('../server/lib/mail.js');

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

async function call(method: string, path: string, body?: unknown, cookie = '', ua = WINDOWS) {
  const res = await app.request(path, {
    method,
    headers: { cookie, 'user-agent': ua, 'x-forwarded-for': '10.1.0.' + Math.floor(Math.random() * 200), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie') ?? '';
  const session = /pos_session=([^;]+)/.exec(set)?.[1];
  return { status: res.status, data: (await res.json().catch(() => null)) as any, cookie: session ? `pos_session=${session}` : '' };
}
const lastCode = (to: string) => /\b(\d{6})\b/.exec([...outbox].reverse().find((m) => m.to === to)!.text)![1];
async function signIn(email: string, ua: string) {
  await call('POST', '/api/auth/email/start', { email }, '', ua);
  return (await call('POST', '/api/auth/email/verify', { email, code: lastCode(email) }, '', ua)).cookie;
}

test('Devices lists each sign-in by name, and signs one out without touching this one', async () => {
  const email = 'two.devices@example.com';
  const laptop = await signIn(email, WINDOWS);
  const phone = await signIn(email, IPHONE);
  const list = await call('GET', '/api/auth/devices', undefined, laptop);
  assert.equal(list.status, 200);
  assert.equal(list.data.devices.length, 2);
  assert.deepEqual(list.data.devices[0], { ...list.data.devices[0], name: 'Windows, Chrome', current: true, kind: 'computer' });
  const other = list.data.devices.find((d: any) => !d.current);
  assert.equal(other.name, 'iPhone, Safari');
  assert.equal(other.kind, 'phone');

  // This device can't be signed out from the list; the other one can.
  const me = list.data.devices.find((d: any) => d.current);
  assert.equal((await call('DELETE', `/api/auth/devices/${me.id}`, undefined, laptop)).status, 404);
  assert.equal((await call('DELETE', `/api/auth/devices/${other.id}`, undefined, laptop)).status, 200);
  assert.equal((await call('GET', '/api/today', undefined, phone)).status, 401);
  assert.equal((await call('GET', '/api/today', undefined, laptop)).status, 200);

  // Someone else's devices aren't reachable.
  const stranger = await signIn('stranger@example.com', WINDOWS);
  assert.equal((await call('DELETE', `/api/auth/devices/${me.id}`, undefined, stranger)).status, 404);
  assert.equal((await call('GET', '/api/auth/devices', undefined, stranger)).data.devices.length, 1);
});

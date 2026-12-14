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
    headers: { cookie, 'x-forwarded-for': '10.1.0.' + Math.floor(Math.random() * 200), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie') ?? '';
  const session = /pos_session=([^;]+)/.exec(set)?.[1];
  return { status: res.status, data: (await res.json().catch(() => null)) as any, cookie: session ? `pos_session=${session}` : '' };
}
async function signUp(email: string) {
  await call('POST', '/api/auth/email/start', { email });
  const code = /\b(\d{6})\b/.exec([...outbox].reverse().find((m) => m.to === email)!.text)![1];
  return (await call('POST', '/api/auth/email/verify', { email, code })).cookie;
}

test('make it yours: your theme, icon, and tabs save; the Home Screen icon follows Doin’ More', async () => {
  await signUp('owner@example.com');
  const me = await signUp('maker@example.com');
  const customTheme = { light: { bg: '#1d2a24', surface: '#26362e', text: '#e8efe9' }, dark: { bg: '#101512', surface: '#18201b', text: '#e8efe9' } };
  assert.equal((await call('PATCH', '/api/settings', { themePreset: 'custom', customTheme, appIcon: 'sunrise', tabs: ['habits', 'calendar', 'notes'], finishStyle: 'stamp' }, me)).status, 200);
  const s = (await call('GET', '/api/settings', undefined, me)).data;
  assert.equal(s.themePreset, 'custom');
  assert.deepEqual(s.customTheme, customTheme);
  assert.equal(s.appIcon, 'sunrise');
  assert.deepEqual(s.tabs, ['habits', 'calendar', 'notes']);
  assert.equal(s.finishStyle, 'stamp');

  // Not a color, or a fourth tab: refused.
  assert.equal((await call('PATCH', '/api/settings', { customTheme: { ...customTheme, light: { ...customTheme.light, bg: 'red' } } }, me)).status, 400);
  assert.equal((await call('PATCH', '/api/settings', { tabs: ['tasks', 'calendar', 'notes', 'habits'] }, me)).status, 400);

  // The icon only changes for supporters.
  const before = (await call('GET', '/manifest.webmanifest', undefined, me)).data;
  assert.ok(!JSON.stringify(before.icons).includes('sunrise'));
  await call('POST', '/api/plan/trial', {}, me);
  const after = (await call('GET', '/manifest.webmanifest', undefined, me)).data;
  assert.equal(after.icons[0].src, 'icons/sunrise-192.png');
  // Someone signed out gets the classic icon.
  const out = (await call('GET', '/manifest.webmanifest')).data;
  assert.ok(!JSON.stringify(out.icons).includes('sunrise'));
});

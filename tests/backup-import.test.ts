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
    headers: { cookie, 'x-forwarded-for': '10.3.0.' + Math.floor(Math.random() * 200), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie') ?? '';
  const session = /pos_session=([^;]+)/.exec(set)?.[1];
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, cookie: session ? `pos_session=${session}` : '' };
}
async function signUp(email: string) {
  await call('POST', '/api/auth/email/start', { email });
  const code = /\b(\d{6})\b/.exec([...outbox].reverse().find((m) => m.to === email)!.text)![1];
  return (await call('POST', '/api/auth/email/verify', { email, code })).cookie;
}

test('a full backup comes back with Import, and the email backup carries both files', async () => {
  await signUp('owner2@example.com');
  const me = await signUp('restore@example.com');
  const parent = (await call('POST', '/api/tasks', { title: 'Plan the trip', dueDate: '2027-01-10' }, me)).data;
  await call('POST', '/api/tasks', { title: 'Book hotel', parentId: parent.id }, me);
  await call('POST', '/api/capture', { kind: 'note', text: 'Packing ideas' }, me);
  const backup = (await call('GET', '/api/export', undefined, me)).data;
  assert.equal(backup.app, 'Doin’ My Best');

  // A file can't buy a plan.
  backup.settings.billing = { tier: 'lifetime', active: true };

  // Change things, then put them back.
  await call('POST', '/api/tasks', { title: 'Something new' }, me);
  assert.equal((await call('POST', '/api/import', { confirm: 'nope', backup }, me)).status, 400);
  assert.equal((await call('POST', '/api/import', { confirm: 'replace', backup: { app: 'Other' } }, me)).status, 400);
  const r = await call('POST', '/api/import', { confirm: 'replace', backup }, me);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const all = (await call('GET', '/api/actions?area=all', undefined, me)).data;
  const titles = all.tasks.map((t: { title: string }) => t.title);
  assert.ok(titles.includes('Plan the trip'));
  assert.ok(!titles.includes('Something new'));
  const plan = (await call('GET', '/api/plan', undefined, me)).data;
  assert.notEqual(plan.tier, 'lifetime');

  // Email backup: off by default, then one sent now with both attachments.
  assert.equal((await call('GET', '/api/backup/email', undefined, me)).data.every, 'off');
  assert.equal((await call('PATCH', '/api/backup/email', { every: 'week' }, me)).data.every, 'week');
  const before = outbox.length;
  assert.equal((await call('POST', '/api/backup/email/now', undefined, me)).status, 200);
  const mail = outbox.slice(before).find((m) => m.to === 'restore@example.com')!;
  assert.ok(mail, 'backup email went out');
  assert.equal(mail.attachments?.length, 2);
  assert.equal((await call('POST', '/api/backup/email/now', undefined, me)).status, 429);
});

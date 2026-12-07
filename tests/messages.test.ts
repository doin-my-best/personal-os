import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');
const { db } = await import('../server/db/client.js');
const { catchUpMessages, notify, recapKey } = await import('../server/lib/messages.js');
const { setSetting } = await import('../server/lib/settings.js');

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

test('messages: a welcome arrives once, and keyed messages never repeat', async () => {
  const first = (await call('GET', '/api/messages')).data;
  const again = (await call('GET', '/api/messages')).data;
  assert.equal(first.messages.filter((m: any) => m.key === 'welcome').length, 1);
  assert.equal(again.messages.filter((m: any) => m.key === 'welcome').length, 1);

  assert.equal(await notify(db, { kind: 'unlock', key: 'unlock:test', title: 'New line style' }), true);
  assert.equal(await notify(db, { kind: 'unlock', key: 'unlock:test', title: 'New line style' }), false);
  // Without a key, every message is its own.
  assert.equal(await notify(db, { kind: 'news', title: 'Hello' }), true);
  assert.equal(await notify(db, { kind: 'news', title: 'Hello' }), true);
  const list = (await call('GET', '/api/messages')).data;
  assert.equal(list.messages.filter((m: any) => m.key === 'unlock:test').length, 1);
  assert.equal(list.messages.filter((m: any) => m.title === 'Hello').length, 2);
  assert.equal(list.unread, list.messages.filter((m: any) => !m.readAt).length);
});

test('messages: one recap note per week, only for weeks since the message center began', async () => {
  await setSetting('messagesSince', '2027-01-10');
  // A week that ended before the account began is skipped.
  await catchUpMessages(db, '2027-01-03', null, '2027-01-08');
  let keys = (await call('GET', '/api/messages')).data.messages.map((m: any) => m.key);
  assert.ok(!keys.includes(recapKey('2027-01-03')));

  await catchUpMessages(db, '2027-01-17', null, '2027-01-18');
  await catchUpMessages(db, '2027-01-17', null, '2027-01-19');
  const list = (await call('GET', '/api/messages')).data.messages;
  const recaps = list.filter((m: any) => m.key === recapKey('2027-01-17'));
  assert.equal(recaps.length, 1);
  assert.equal(recaps[0].key, 'recap:2027-01-11');
  assert.equal(recaps[0].link, '/recap?week=2027-01-17');
  assert.equal(recaps[0].readAt, null);

  // Already seen the recap? The note arrives read.
  await catchUpMessages(db, '2027-01-24', '2027-01-24', '2027-01-25');
  keys = (await call('GET', '/api/messages')).data.messages.filter((m: any) => m.key === recapKey('2027-01-24'));
  assert.ok(keys[0].readAt);

  // Opening the recap marks its note read.
  assert.equal((await call('PATCH', '/api/recap/settings', { recapSeen: '2027-01-17' })).status, 200);
  const after = (await call('GET', '/api/messages')).data.messages.find((m: any) => m.key === recapKey('2027-01-17'));
  assert.ok(after.readAt);
});

test('messages: read one, read all, and delete', async () => {
  await notify(db, { kind: 'news', key: 'news:a', title: 'A' });
  await notify(db, { kind: 'news', key: 'news:b', title: 'B' });
  let list = (await call('GET', '/api/messages')).data;
  const a = list.messages.find((m: any) => m.key === 'news:a');
  assert.equal((await call('POST', `/api/messages/${a.id}/read`)).status, 200);
  list = (await call('GET', '/api/messages')).data;
  assert.ok(list.messages.find((m: any) => m.key === 'news:a').readAt);
  assert.ok(list.unread > 0);

  assert.equal((await call('POST', '/api/messages/read-all')).status, 200);
  assert.equal((await call('GET', '/api/messages')).data.unread, 0);

  assert.equal((await call('DELETE', `/api/messages/${a.id}`)).status, 200);
  assert.equal((await call('DELETE', `/api/messages/${a.id}`)).status, 404);
  assert.equal((await call('POST', '/api/messages/not-an-id/read')).status, 404);
  list = (await call('GET', '/api/messages')).data;
  assert.ok(!list.messages.some((m: any) => m.key === 'news:a'));
  // A deleted one-time message stays gone, even when it's sent again.
  assert.equal(await notify(db, { kind: 'news', key: 'news:a', title: 'A' }), false);
  const recap = list.messages.find((m: any) => m.key?.startsWith('recap:'));
  assert.equal((await call('DELETE', `/api/messages/${recap.id}`)).status, 200);
  list = (await call('GET', '/api/messages')).data;
  assert.ok(!list.messages.some((m: any) => m.id === recap.id));
});

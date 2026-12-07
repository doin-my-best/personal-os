import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');
const { getSetting, setSetting } = await import('../server/lib/settings.js');
const { DEFAULT_AREAS } = await import('../server/lib/seed.js');

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: res.status, data, headers: res.headers };
}

test('export: one file with everything, and no secrets', async () => {
  await call('POST', '/api/tasks', { title: 'Pack the car', area: 'home' });
  await call('POST', '/api/events', { title: 'Dentist', date: '2027-04-02', startTime: '09:00', endTime: '10:00' });
  await setSetting('captureToken', 'secret-token');
  await setSetting('calendars', [{ id: 'c1', name: 'Work', color: '#3E5FCB', url: 'https://example.com/private.ics' }]);
  await setSetting('themePreset', 'sage');

  const res = await call('GET', '/api/export');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-disposition') ?? '', /attachment; filename="doin-my-best-\d{4}-\d{2}-\d{2}\.json"/);
  const x = res.data;
  for (const k of ['areas', 'tasks', 'notes', 'people', 'events', 'lists', 'listItems', 'habits', 'habitLogs', 'messages', 'settings']) {
    assert.ok(Array.isArray(x[k]) || typeof x[k] === 'object', `has ${k}`);
  }
  assert.ok(x.tasks.some((t: any) => t.title === 'Pack the car'));
  assert.ok(x.events.some((e: any) => e.title === 'Dentist'));
  assert.equal(x.settings.themePreset, 'sage');
  assert.equal(x.settings.captureToken, undefined, 'no capture token');
  assert.equal(x.settings.ownerId, undefined, 'no owner id');
  assert.equal(x.settings.calendars[0].url, undefined, 'no calendar link');
  assert.equal(x.settings.calendars[0].name, 'Work');
});

test('reset: needs the phrase, then everything is brand new and you stay signed in', async () => {
  await call('POST', '/api/tasks', { title: 'Call the plumber', area: 'home' });
  await call('POST', '/api/areas', { name: 'Garden club' });
  await setSetting('onboardingSeen', true);
  await setSetting('collection', { unlocked: { 'line:garden': new Date().toISOString() }, seen: [] });
  await setSetting('messagesSince', '2026-01-01');
  await call('GET', '/api/messages');
  await setSetting('captureToken', 'keep-me');

  const nope = await call('POST', '/api/reset', { confirm: 'yes' });
  assert.equal(nope.status, 400);
  assert.ok((await call('GET', '/api/export')).data.tasks.length > 0, 'nothing wiped without the phrase');

  const ok = await call('POST', '/api/reset', { confirm: 'Start Fresh' });
  assert.equal(ok.status, 200);

  const x = (await call('GET', '/api/export')).data;
  assert.equal(x.tasks.length, 0);
  assert.equal(x.events.length, 0);
  assert.equal(x.notes.length, 0);
  assert.equal(x.people.length, 0);
  assert.deepEqual(
    x.areas.map((a: any) => a.id).sort(),
    DEFAULT_AREAS.map((a) => a.id).sort(),
    'the five starter areas are back, and only those',
  );
  assert.deepEqual(x.habits.map((h: any) => h.name).sort(), ['Meditate', 'Walk', 'Water']);
  assert.ok(x.lists.some((l: any) => l.name === 'Groceries'));
  assert.equal(x.habitLogs.length, 0);
  assert.equal(await getSetting('onboardingSeen', false), false);
  assert.equal(await getSetting('collection', null), null);
  assert.equal(await getSetting('messagesSince', null), null);
  assert.equal(await getSetting('themePreset', null), null);
  assert.equal(await getSetting('seeded', false), true);
  assert.equal(await getSetting('captureToken', null), 'keep-me', 'the iPhone Shortcut keeps working');

  // A fresh account behaves like one: the welcome note comes again.
  const m = (await call('GET', '/api/messages')).data;
  assert.ok(m.messages.some((msg: any) => msg.key === 'welcome'));
  // And you can still use the app (still signed in).
  assert.equal((await call('POST', '/api/tasks', { title: 'First thing', area: 'work' })).status < 300, true);
});

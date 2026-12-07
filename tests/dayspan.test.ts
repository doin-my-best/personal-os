import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

test('the day line span defaults to 6 AM to midnight and saves on the half hour', async () => {
  let s = (await call('GET', '/api/settings')).data;
  assert.equal(s.dayStart, '06:00');
  assert.equal(s.dayEnd, '24:00');

  assert.equal((await call('PATCH', '/api/settings', { dayStart: '08:00', dayEnd: '22:30' })).status, 200);
  s = (await call('GET', '/api/settings')).data;
  assert.equal(s.dayStart, '08:00');
  assert.equal(s.dayEnd, '22:30');

  // Only one end changed: checked against the saved other end.
  assert.equal((await call('PATCH', '/api/settings', { dayEnd: '24:00' })).status, 200);
  assert.equal((await call('GET', '/api/settings')).data.dayEnd, '24:00');
});

test('the day line span rejects odd times and days shorter than 4 hours', async () => {
  await call('PATCH', '/api/settings', { dayStart: '06:00', dayEnd: '24:00' });
  for (const bad of ['6:00', '06:15', '24:30', '25:00', 'noon', '23:60']) {
    assert.notEqual((await call('PATCH', '/api/settings', { dayStart: bad })).status, 200, bad);
  }
  assert.equal((await call('PATCH', '/api/settings', { dayStart: '10:00', dayEnd: '13:30' })).status, 400);
  assert.equal((await call('PATCH', '/api/settings', { dayStart: '21:00' })).status, 400);
  const s = (await call('GET', '/api/settings')).data;
  assert.equal(s.dayStart, '06:00');
  assert.equal(s.dayEnd, '24:00');
});

test('the intro tour is unseen at first, saves as seen, and only takes true or false', async () => {
  assert.equal((await call('GET', '/api/settings')).data.onboardingSeen, false);
  assert.equal((await call('PATCH', '/api/settings', { onboardingSeen: 'yes' })).status, 400);
  assert.equal((await call('PATCH', '/api/settings', { onboardingSeen: true })).status, 200);
  assert.equal((await call('GET', '/api/settings')).data.onboardingSeen, true);
});

test('looks start at the originals and only take known values', async () => {
  const s = (await call('GET', '/api/settings')).data;
  assert.equal(s.themePreset, 'paper');
  assert.equal(s.dotStyle, 'classic');
  assert.equal(s.finishStyle, 'pop');
  assert.equal(s.recapLook, 'classic');
  for (const bad of [{ themePreset: 'vaporwave' }, { dotStyle: 'square' }, { finishStyle: 'boom' }, { recapLook: 'sepia' }]) {
    assert.equal((await call('PATCH', '/api/settings', bad)).status, 400, JSON.stringify(bad));
  }
  const good = { themePreset: 'parchment', dotStyle: 'heart', finishStyle: 'bloom', recapLook: 'neon' };
  assert.equal((await call('PATCH', '/api/settings', good)).status, 200);
  const after = (await call('GET', '/api/settings')).data;
  for (const [k, v] of Object.entries(good)) assert.equal(after[k], v);
});

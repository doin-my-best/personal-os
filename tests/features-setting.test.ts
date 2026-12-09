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

test('turning one feature off sends just that one, and the rest stay on', async () => {
  const res = await call('PATCH', '/api/settings', { features: { people: false } });
  assert.equal(res.status, 200);
  const s = await call('GET', '/api/settings');
  assert.equal(s.data.features.people, false);
  assert.equal(s.data.features.habits, undefined);
  assert.equal((await call('PATCH', '/api/settings', { features: { nope: true } })).status, 400);
});

test('clock, counters, and Daybreak save and come back', async () => {
  await call('PATCH', '/api/settings', {
    clock: '24',
    counters: { countdown: { label: 'Trip', date: '2027-01-23', from: '2026-12-08' } },
    daybreak: { date: '2026-12-08', state: 'done', picks: [] },
  });
  const s = await call('GET', '/api/settings');
  assert.equal(s.data.clock, '24');
  assert.equal(s.data.counters.countdown.label, 'Trip');
  assert.equal(s.data.daybreak.state, 'done');
});

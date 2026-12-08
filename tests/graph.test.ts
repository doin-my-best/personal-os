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

test('graph: mentions, attendees, and a note’s task connect things; lone notes stay out unless asked for', async () => {
  const areas = (await call('GET', '/api/areas')).data;
  const area = areas[0].id;
  const pat = (await call('POST', '/api/people', { firstName: 'Pat', lastName: 'Graph', area })).data;
  const sam = (await call('POST', '/api/people', { firstName: 'Sam', lastName: 'Graph', area })).data;
  const task = (await call('POST', '/api/tasks', { title: 'Graph task', area })).data;
  const event = (await call('POST', '/api/events', { title: 'Graph meeting', date: '2027-02-01', area, personIds: [sam.id] })).data;
  const note = (
    await call('POST', '/api/notes', {
      title: 'Graph plan',
      area,
      body: `- talk to [[person:${pat.id}|Pat Graph]] about [[task:${task.id}|Graph task]] at [[event:${event.id}|Graph meeting]]`,
    })
  ).data;
  const lone = (await call('POST', '/api/notes', { title: 'Graph lonely note' })).data;

  const g = (await call('GET', '/api/graph')).data;
  const ids = new Set(g.nodes.map((n: any) => n.id));
  for (const id of [pat.id, task.id, event.id, note.id]) assert.ok(ids.has(id), 'connected things are on the map');
  assert.ok(!ids.has(lone.id), 'a note with no connections stays off by default');
  const has = (a: string, b: string) => g.links.some((l: any) => (l.source === a && l.target === b) || (l.source === b && l.target === a));
  assert.ok(has(note.id, pat.id) && has(note.id, task.id) && has(note.id, event.id), 'mentions connect');
  assert.ok(has(event.id, sam.id), 'people at an event connect to it');
  const kinds = Object.fromEntries(g.nodes.map((n: any) => [n.id, n.type]));
  assert.equal(kinds[note.id], 'note');
  assert.equal(kinds[pat.id], 'person');
  assert.equal(kinds[task.id], 'task');
  assert.equal(kinds[event.id], 'event');
  // Links are listed once, whichever way they were made.
  const keys = g.links.map((l: any) => [l.source, l.target].sort().join('|'));
  assert.equal(new Set(keys).size, keys.length);

  const withLone = (await call('GET', '/api/graph?unlinked=1')).data;
  assert.ok(withLone.nodes.some((n: any) => n.id === lone.id), 'lone notes show when asked for');
});

test('graph: daily notes are their own kind and get a date label', async () => {
  const pat = (await call('POST', '/api/people', { firstName: 'Dee', lastName: 'Daily', area: (await call('GET', '/api/areas')).data[0].id })).data;
  const daily = (await call('PUT', '/api/daily/2027-03-04', { body: `- saw [[person:${pat.id}|Dee Daily]]` })).data;
  const g = (await call('GET', '/api/graph')).data;
  const n = g.nodes.find((x: any) => x.id === daily.id);
  assert.ok(n, 'the daily note is on the map');
  assert.equal(n.type, 'daily');
  assert.match(n.label, /2027/);
});

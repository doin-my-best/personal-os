import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

test('client ids: a create keeps the id the app made, and sending it twice makes one', async () => {
  const cases: [string, Record<string, unknown>][] = [
    ['/api/tasks', { title: 'Call the plumber', area: 'home' }],
    ['/api/events', { title: 'Dentist', date: '2027-04-02', startTime: '09:00', endTime: '10:00' }],
    ['/api/notes', { kind: 'note', title: 'Ideas' }],
    ['/api/people', { name: 'Pat' }],
    ['/api/habits', { name: 'Walk' }],
    ['/api/lists', { name: 'Camping', section: 'hobbies' }],
  ];
  for (const [path, body] of cases) {
    const id = randomUUID();
    const first = await call('POST', path, { ...body, id });
    assert.equal(first.status, 201, `${path}: ${JSON.stringify(first.data)}`);
    assert.equal(first.data.id, id, `${path} keeps the id`);
    const again = await call('POST', path, { ...body, id });
    assert.equal(again.status, 200, `${path} answers the repeat`);
    assert.equal(again.data.id, id);
  }
  const tasks = await call('GET', '/api/actions?area=home');
  assert.equal(tasks.data.tasks.filter((t: { title: string }) => t.title === 'Call the plumber').length, 1, 'only one task made');
});

test('client ids: list items and quick capture use the id too', async () => {
  const list = await call('POST', '/api/lists', { name: 'Gear', section: 'hobbies' });
  const itemId = randomUUID();
  const item = await call('POST', `/api/lists/${list.data.id}/items`, { id: itemId, title: 'Tent' });
  assert.equal(item.data.id, itemId);
  const again = await call('POST', `/api/lists/${list.data.id}/items`, { id: itemId, title: 'Tent' });
  assert.equal(again.status, 200);

  const capId = randomUUID();
  const cap = await call('POST', '/api/capture', { id: capId, kind: 'task', text: 'Water the plants tomorrow' });
  assert.equal(cap.status, 201);
  assert.equal(cap.data.task.id, capId);
  const capAgain = await call('POST', '/api/capture', { id: capId, kind: 'task', text: 'Water the plants tomorrow' });
  assert.equal(capAgain.data.kind, 'task');
  assert.equal(capAgain.data.task.id, capId);

  const noteId = randomUUID();
  const note = await call('POST', '/api/capture', { id: noteId, kind: 'note', text: 'Trip ideas' });
  assert.equal(note.data.note.id, noteId);
});

test('client ids: no id still works, and a bad one is ignored', async () => {
  const plain = await call('POST', '/api/tasks', { title: 'No id here' });
  assert.equal(plain.status, 201);
  assert.match(plain.data.id, /^[0-9a-f-]{36}$/);
  const bad = await call('POST', '/api/tasks', { title: 'Odd id', id: 'not-a-uuid' });
  assert.equal(bad.status, 201);
  assert.notEqual(bad.data.id, 'not-a-uuid');
});

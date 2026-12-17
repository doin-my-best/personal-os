import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');

const req = (method: string, path: string, body?: unknown) =>
  app.request(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
const dayOf = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: process.env.APP_TZ || 'America/New_York' }).format(new Date(iso));

test('catch up: a task said to be done counts on the day it was planned for', async () => {
  const made = await (await req('POST', '/api/tasks', { title: 'Mail the forms', dueDate: '2026-12-01' })).json();
  const id = made.id ?? made.task?.id;
  const done = await (await req('PATCH', `/api/tasks/${id}`, { status: 'done', doneOn: '2026-12-01' })).json();
  assert.equal(dayOf((done.task ?? done).completedAt), '2026-12-01');
});

test('a planned day still ahead never backdates forward', async () => {
  const made = await (await req('POST', '/api/tasks', { title: 'Later thing', dueDate: '2099-01-01' })).json();
  const id = made.id ?? made.task?.id;
  const done = await (await req('PATCH', `/api/tasks/${id}`, { status: 'done', doneOn: '2099-01-01' })).json();
  assert.ok(Math.abs(new Date((done.task ?? done).completedAt).getTime() - Date.now()) < 60_000);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');

const D = '2026-12-10';

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

const make = async (title: string, extra: Record<string, unknown> = {}) =>
  (await call('POST', `/api/tasks?date=${D}`, { title, ...extra })).data;

test('Part of offers only open and waiting top-level tasks in the same area', async () => {
  const self = await make('PP self', { area: 'family' });
  const a = await make('PP beta', { area: 'family' });
  const b = await make('PP alpha', { area: 'family', status: 'waiting' });
  await make('PP someday', { area: 'family', status: 'someday' });
  const done = await make('PP done', { area: 'family', status: 'done' });
  await make('PP elsewhere', { area: 'work' });
  await make('PP step', { parentId: a.id });

  const list = (await call('GET', `/api/tasks/parents?area=family&exclude=${self.id}`)).data;
  const titles = list.map((x: any) => x.title).filter((t: string) => t.startsWith('PP '));
  assert.deepEqual(titles, ['PP alpha', 'PP beta']);
  assert.ok(!list.some((x: any) => x.id === self.id));
  assert.ok(list.some((x: any) => x.id === b.id));

  // The current parent stays listed even when it's no longer open.
  const withDone = (await call('GET', `/api/tasks/parents?area=family&exclude=${self.id}&include=${done.id}`)).data;
  assert.ok(withDone.some((x: any) => x.id === done.id));

  // No area means tasks without one.
  const loose = await make('PP loose');
  const none = (await call('GET', '/api/tasks/parents?area=none')).data;
  assert.ok(none.some((x: any) => x.id === loose.id));
  assert.ok(!none.some((x: any) => x.id === a.id));
});

test("an area's done tasks come 10 at first with a total, then page by 20", async () => {
  for (let i = 0; i < 35; i++) {
    const t = await make(`DN ${String(i).padStart(2, '0')}`, { area: 'health' });
    await call('PATCH', `/api/tasks/${t.id}?date=${D}`, { status: 'done' });
  }
  const first = (await call('GET', '/api/actions?area=health')).data;
  assert.equal(first.done.length, 10);
  assert.equal(first.doneTotal, 35);

  const seen = new Set(first.done.map((t: any) => t.id));
  let last = first.done[first.done.length - 1].id;
  const page1 = (await call('GET', `/api/actions/health/done?before=${last}&limit=20`)).data;
  assert.equal(page1.length, 20);
  for (const t of page1) {
    assert.ok(!seen.has(t.id), 'no repeats across pages');
    seen.add(t.id);
  }
  last = page1[page1.length - 1].id;
  const page2 = (await call('GET', `/api/actions/health/done?before=${last}&limit=20`)).data;
  assert.equal(page2.length, 5);
  for (const t of page2) assert.ok(!seen.has(t.id));
  // Newest first throughout.
  const all = [...first.done, ...page1, ...page2].map((t: any) => Date.parse(t.completedAt));
  for (let i = 1; i < all.length; i++) assert.ok(all[i - 1] >= all[i]);
});

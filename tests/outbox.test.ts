import assert from 'node:assert/strict';
import test from 'node:test';
import { backoff, createOutbox, type OutboxEntry, type Verdict } from '../src/lib/outbox.js';

class Net extends Error {}
class Refused extends Error {}

/** A fake server plus manual timers, so retries can be stepped through. */
function rig(opts: { stored?: OutboxEntry[]; maxAge?: number } = {}) {
  const sent: string[] = [];
  let down = false;
  const refuse = new Set<string>();
  let clock = 1_000;
  const timers: { fn: () => void; at: number }[] = [];
  let saved: OutboxEntry[] = opts.stored ?? [];
  const gaveUp: string[] = [];
  const box = createOutbox({
    send: async (e) => {
      await Promise.resolve();
      if (down) throw new Net('offline');
      if (refuse.has(e.path)) throw new Refused('no');
      sent.push(`${e.method} ${e.path}`);
      return { ok: e.path };
    },
    classify: (err): Verdict => (err instanceof Refused ? 'fail' : 'retry'),
    load: () => saved,
    save: (q) => {
      saved = q.map((e) => ({ ...e }));
    },
    now: () => clock,
    setTimer: (fn, ms) => {
      const t = { fn, at: clock + ms };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => {
      const i = timers.indexOf(t as (typeof timers)[number]);
      if (i >= 0) timers.splice(i, 1);
    },
    onGiveUp: (e) => gaveUp.push(e.path),
    maxAge: opts.maxAge,
  });
  const flush = () => new Promise((r) => setTimeout(r, 5));
  const tick = async (ms: number) => {
    clock += ms;
    for (const t of timers.filter((x) => x.at <= clock)) {
      timers.splice(timers.indexOf(t), 1);
      t.fn();
    }
    await flush();
  };
  return {
    box,
    sent,
    gaveUp,
    flush,
    tick,
    saved: () => saved,
    setDown: (v: boolean) => {
      down = v;
    },
    refuse: (p: string) => refuse.add(p),
  };
}

test('outbox: changes go out one at a time, in the order they were made', async () => {
  const r = rig();
  const a = r.box.push({ path: '/api/tasks', method: 'POST', body: { id: 'x' } });
  void r.box.push({ path: '/api/tasks/x', method: 'PATCH', body: { status: 'done' } });
  void r.box.push({ path: '/api/tasks/x', method: 'DELETE' });
  assert.deepEqual(await a, { ok: '/api/tasks' });
  await r.box.drained();
  assert.deepEqual(r.sent, ['POST /api/tasks', 'PATCH /api/tasks/x', 'DELETE /api/tasks/x']);
  assert.equal(r.box.size(), 0);
  assert.deepEqual(r.saved(), []);
});

test('outbox: a bad signal keeps the change, retries with backoff, and keeps the order', async () => {
  const r = rig();
  r.setDown(true);
  const create = r.box.push({ path: '/api/tasks', method: 'POST', body: { id: 'y' } });
  void r.box.push({ path: '/api/tasks/y', method: 'PATCH', body: { title: 'Renamed' } });
  await r.flush();
  assert.equal(r.box.size(), 2, 'both still waiting');
  assert.equal(r.saved().length, 2, 'kept on the device');
  assert.equal(r.saved()[0].tries, 1);
  await r.tick(backoff(1));
  assert.equal(r.saved()[0].tries, 2, 'tried again after the pause');
  // Back online: a nudge sends everything without waiting out the pause.
  r.setDown(false);
  r.box.nudge();
  assert.deepEqual(await create, { ok: '/api/tasks' });
  await r.box.drained();
  assert.deepEqual(r.sent, ['POST /api/tasks', 'PATCH /api/tasks/y']);
});

test('outbox: the server saying no gives up on that change only, and the rest still go', async () => {
  const r = rig();
  r.refuse('/api/areas');
  const bad = r.box.push({ path: '/api/areas', method: 'POST', body: { name: 'Work' } });
  const good = r.box.push({ path: '/api/tasks', method: 'POST', body: { id: 'z' } });
  await assert.rejects(bad, Refused);
  assert.deepEqual(await good, { ok: '/api/tasks' });
  assert.deepEqual(r.gaveUp, [], 'the waiting caller handles it, so no app-wide toast');
});

test('outbox: changes left from last time go out, and one that fails then is reported app-wide', async () => {
  const stored: OutboxEntry[] = [
    { seq: 4, path: '/api/tasks', method: 'POST', body: { id: 'old' }, at: 500, tries: 3 },
    { seq: 5, path: '/api/nope', method: 'POST', at: 600, tries: 0 },
  ];
  const r = rig({ stored });
  r.refuse('/api/nope');
  assert.equal(r.box.size(), 2);
  r.box.nudge();
  await r.box.drained();
  assert.deepEqual(r.sent, ['POST /api/tasks']);
  assert.deepEqual(r.gaveUp, ['/api/nope']);
  // New changes keep counting up from where it left off.
  void r.box.push({ path: '/api/x', method: 'POST' });
  assert.equal(r.box.pending()[0].seq, 6);
});

test('outbox: a change failing for longer than the limit gives up', async () => {
  const r = rig({ maxAge: 60_000 });
  r.setDown(true);
  const failed = assert.rejects(r.box.push({ path: '/api/tasks', method: 'POST' }), Net);
  await r.flush();
  await r.tick(61_000);
  await failed;
  assert.equal(r.box.size(), 0);
});

test('outbox: clear drops what is waiting without sending it', async () => {
  const r = rig();
  r.setDown(true);
  void r.box.push({ path: '/api/tasks', method: 'POST' });
  await r.flush();
  r.box.clear();
  assert.equal(r.box.size(), 0);
  assert.deepEqual(r.saved(), []);
  r.setDown(false);
  r.box.nudge();
  await r.flush();
  assert.deepEqual(r.sent, []);
});

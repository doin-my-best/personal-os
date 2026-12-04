import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');
const { renderVault } = await import('../server/export/vault.js');
const { parseCapture } = await import('../server/lib/capture.js');
const { nextOccurrence } = await import('../server/lib/recurrence.js');

const D = '2026-12-04';

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data: data as any };
}

test('work projects get A-numbers by year; other areas never do', async () => {
  const a = await call('POST', `/api/projects?date=${D}`, { title: 'Q1 planning', area: 'work' });
  const b = await call('POST', `/api/projects?date=${D}`, { title: 'Holiday card', area: 'work' });
  const h = await call('POST', `/api/projects?date=${D}`, { title: 'Basement cleanup', area: 'home' });
  const n = await call('POST', `/api/projects?date=2027-01-02`, { title: 'New year project', area: 'work' });
  assert.equal(a.data.number, 'A260001');
  assert.equal(b.data.number, 'A260002');
  assert.equal(h.data.number, null);
  assert.equal(n.data.number, 'A270001');
  // moving a home project to work gives it the next number
  const moved = await call('PATCH', `/api/projects/${h.data.id}?date=${D}`, { area: 'work' });
  assert.equal(moved.data.number, 'A260003');
});

test('Today, Review, and Inbox', async () => {
  const p = await call('POST', `/api/projects?date=${D}`, { title: 'Proposal kit', area: 'work', dueDate: D });
  await call('POST', '/api/tasks', { title: 'Send recap', projectId: p.data.id, dueDate: D, flagged: true });
  await call('POST', '/api/tasks', { title: 'Old thing', area: 'home', dueDate: '2026-12-01' });
  await call('POST', '/api/tasks', { title: 'Loose idea' });
  const today = await call('GET', `/api/today?date=${D}`);
  const titles = today.data.items.map((i: any) => i.title);
  assert.deepEqual(titles.slice(0, 2).sort(), ['Proposal kit', 'Send recap']);
  const recap = today.data.items.find((i: any) => i.title === 'Send recap');
  assert.equal(recap.projectNumber, 'A260004');
  assert.equal(recap.area, 'work');
  assert.ok(today.data.counts.review >= 1);
  const review = await call('GET', `/api/review?date=${D}`);
  assert.ok(review.data.some((i: any) => i.title === 'Old thing'));
  const inbox = await call('GET', '/api/inbox');
  assert.ok(inbox.data.some((i: any) => i.title === 'Loose idea'));
});

test('finishing a recurring task schedules the next one', async () => {
  const t = await call('POST', '/api/tasks', { title: 'Water plants', area: 'home', dueDate: D, recurrence: 'weekly' });
  await call('PATCH', `/api/tasks/${t.data.id}?date=${D}`, { status: 'done' });
  const up = await call('GET', `/api/upcoming?date=${D}`);
  assert.ok(up.data.some((i: any) => i.title === 'Water plants' && i.dueDate === '2026-12-11'));
  assert.equal(nextOccurrence('weekdays', '2026-12-04', '2026-12-04'), '2026-12-07');
  assert.equal(nextOccurrence('monthly', '2026-01-31', '2026-01-31'), '2026-02-28');
  assert.equal(nextOccurrence('daily', '2026-11-01', '2026-12-04'), '2026-12-05');
});

test('quick capture routes to lists, notes, and tasks', async () => {
  assert.deepEqual(parseCapture('call plumber #home tomorrow !', D), {
    kind: 'task',
    title: 'call plumber',
    area: 'home',
    dueDate: '2026-12-05',
    flagged: true,
  });
  const w = await call('POST', '/api/capture', { text: 'watch: Severance', date: D });
  assert.equal(w.data.kind, 'list');
  assert.equal(w.data.list, 'Watch');
  const g = await call('POST', '/api/capture', { text: 'g: oat milk', date: D });
  assert.equal(g.data.list, 'Groceries');
  const j = await call('POST', '/api/capture', { text: 'Ask about API token scope', date: D, jot: true });
  assert.equal(j.data.kind, 'jot');
  const daily = await call('GET', `/api/daily/${D}`);
  assert.match(daily.data.body, /- Ask about API token scope/);
});

test('notes link to projects and people; vault renders', async () => {
  const person = await call('POST', '/api/people', { name: 'Pat Example', kind: 'work' });
  const note = await call('POST', '/api/notes', {
    kind: 'meeting',
    title: 'Strategy session',
    date: D,
    startTime: '10:00',
    endTime: '11:00',
    personIds: [person.data.id],
    body: 'Talked about [[A260001]] with [[Pat Example]].',
  });
  const proj = await call('GET', '/api/projects');
  const q1 = proj.data.find((p: any) => p.number === 'A260001');
  const detail = await call('GET', `/api/projects/${q1.id}`);
  assert.ok(detail.data.notes.some((n: any) => n.id === note.data.id));
  const pd = await call('GET', `/api/people/${person.data.id}`);
  assert.equal(pd.data.meetings.length, 1);
  await call('POST', `/api/people/${person.data.id}/gifts`, { title: 'Guitar strap' });
  const files = await renderVault();
  const paths = [...files.keys()];
  assert.ok(paths.includes('Projects/Work/A260001 Q1 planning.md'));
  assert.ok(paths.includes('Meetings/2026-12-04 Strategy session.md'));
  assert.ok(paths.includes('People/Pat Example.md'));
  assert.ok(paths.includes('Lists/Watch.md'));
  assert.match(files.get('Meetings/2026-12-04 Strategy session.md')!, /\[\[A260001 Q1 planning\|A260001\]\]/);
  assert.match(files.get('People/Pat Example.md')!, /Guitar strap/);
});

test('habits log by day', async () => {
  const today = await call('GET', `/api/today?date=${D}`);
  const water = today.data.habits.find((h: any) => h.name === 'Water');
  await call('PUT', `/api/habits/${water.id}/log`, { date: D, value: 3 });
  const again = await call('GET', `/api/today?date=${D}`);
  assert.equal(again.data.habits.find((h: any) => h.name === 'Water').today, 3);
});

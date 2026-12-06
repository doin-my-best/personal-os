import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';
process.env.APP_TZ = 'America/New_York';

const { app } = await import('../server/index.js');
const { startDates } = await import('../server/lib/events.js');

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

const D = '2026-12-08';

test('events: create, read, edit, and delete your own', async () => {
  const pat = (await call('POST', '/api/people', { name: 'Pat Example' })).data;
  const made = await call('POST', '/api/events', {
    title: 'Proposal review',
    date: D,
    startTime: '13:30',
    endTime: '14:30',
    location: 'Conference room',
    area: 'work',
    personIds: [pat.id],
  });
  assert.equal(made.status, 201);
  const id = made.data.id;

  const got = await call('GET', `/api/events/${id}`);
  assert.equal(got.data.event.title, 'Proposal review');
  assert.equal(got.data.event.startTime, '13:30');
  assert.deepEqual(got.data.people.map((p: any) => p.name), ['Pat Example']);

  // Going all-day clears the end time too.
  const edited = await call('PATCH', `/api/events/${id}`, { title: 'Proposal review day', startTime: null, body: '- agenda' });
  assert.equal(edited.data.startTime, null);
  assert.equal(edited.data.endTime, null);
  assert.equal(edited.data.body, '- agenda');

  assert.equal((await call('POST', '/api/events', { title: 'No date' })).status, 400);
  assert.equal((await call('POST', '/api/events', { title: 'Bad area', date: D, area: 'nope' })).status, 400);
  assert.equal((await call('POST', '/api/events', { title: 'Bad time', date: D, startTime: '25:00' })).status, 400);

  assert.equal((await call('DELETE', `/api/events/${id}`)).status, 200);
  assert.equal((await call('GET', `/api/events/${id}`)).status, 404);
});

test('events: repeats expand within a range, and stop at their end date', async () => {
  const weekly = await call('POST', '/api/events', { title: 'Team standup', date: '2026-12-01', startTime: '09:00', endTime: '09:15', recurrence: 'weekly' });
  const yearly = await call('POST', '/api/events', { title: 'Anniversary', date: '2020-12-10', recurrence: 'yearly' });
  const ended = await call('POST', '/api/events', { title: 'Old class', date: '2026-11-02', recurrence: 'weekly', until: '2026-11-30' });
  const r = await call('GET', '/api/events?from=2026-12-01&to=2026-12-31');
  const titles = (t: string) => r.data.events.filter((e: any) => e.title === t);
  assert.equal(titles('Team standup').length, 5);
  assert.deepEqual(titles('Team standup').map((e: any) => e.id.split('@')[1]), ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29']);
  assert.equal(titles('Team standup')[0].eventId, weekly.data.id);
  assert.equal(titles('Team standup')[0].source, 'own');
  // 9:00 in New York in December is 14:00 UTC.
  assert.equal(titles('Team standup')[0].start, '2026-12-01T14:00:00.000Z');
  assert.equal(titles('Anniversary').length, 1);
  assert.equal(titles('Anniversary')[0].start, '2026-12-10');
  assert.equal(titles('Anniversary')[0].allDay, true);
  assert.equal(titles('Old class').length, 0);
  assert.ok(yearly.data.id && ended.data.id);

  // Monthly from the 31st keeps the 31st where the month has one.
  assert.deepEqual(startDates({ date: '2026-01-31', endDate: null, recurrence: 'monthly', until: null }, '2026-01-01', '2026-05-31'), [
    '2026-01-31',
    '2026-02-28',
    '2026-03-31',
    '2026-04-30',
    '2026-05-31',
  ]);
  assert.equal((await call('POST', '/api/events', { title: 'Bad rule', date: D, recurrence: 'sometimes' })).status, 400);
});

test('events: a multi-day event shows on each of its days', async () => {
  await call('POST', '/api/events', { title: 'Conference', date: '2027-02-03', endDate: '2027-02-05' });
  for (const d of ['2027-02-03', '2027-02-04', '2027-02-05']) {
    const r = await call('GET', `/api/events?date=${d}`);
    assert.ok(r.data.events.some((e: any) => e.title === 'Conference'), d);
  }
  const after = await call('GET', '/api/events?date=2027-02-06');
  assert.ok(!after.data.events.some((e: any) => e.title === 'Conference'));
});

test('events: a start with no end time is a moment', async () => {
  // An end equal to the start is saved as no end at all.
  const same = await call('POST', '/api/events', { title: 'Leave for work', date: '2027-03-01', startTime: '06:00', endTime: '06:00' });
  assert.equal(same.data.endTime, null);
  const none = await call('POST', '/api/events', { title: 'Call the vet', date: '2027-03-01', startTime: '09:15' });
  assert.equal(none.data.endTime, null);
  const day = await call('GET', '/api/events?date=2027-03-01');
  for (const title of ['Leave for work', 'Call the vet']) {
    const o = day.data.events.find((e: any) => e.title === title);
    assert.ok(o, title);
    assert.equal(o.start, o.end, `${title} ends where it starts`);
  }
  // A midnight moment still lands on its own day.
  await call('POST', '/api/events', { title: 'New year', date: '2027-03-02', startTime: '00:00' });
  const next = await call('GET', '/api/events?date=2027-03-02');
  assert.ok(next.data.events.some((e: any) => e.title === 'New year'));
  const prev = await call('GET', '/api/events?date=2027-03-01');
  assert.ok(!prev.data.events.some((e: any) => e.title === 'New year'));
});

test('events: Today lists the day’s own events', async () => {
  await call('POST', '/api/events', { title: 'Dentist', date: D, startTime: '08:00', endTime: '09:00', area: 'health' });
  const t = await call('GET', `/api/today?date=${D}`);
  const dentist = t.data.events.find((e: any) => e.title === 'Dentist');
  assert.ok(dentist);
  assert.equal(dentist.area, 'health');
  assert.match(dentist.color, /^#[0-9A-Fa-f]{6}$/);
  assert.ok(Array.isArray(t.data.meetings));
});

test('events: @ mentions find events, link to them, and follow renames', async () => {
  const ev = (await call('POST', '/api/events', { title: 'Hockey game', date: '2027-01-09', startTime: '19:00' })).data;
  const hits = (await call('GET', '/api/mentions?q=event hock')).data;
  assert.equal(hits[0].type, 'event');
  assert.equal(hits[0].id, ev.id);
  assert.equal((await call('GET', `/api/resolve?text=${encodeURIComponent(`event:${ev.id}`)}`)).data.label, 'Hockey game');

  const note = (await call('POST', '/api/notes', { title: 'Trip plan', body: `- Get tickets for [[event:${ev.id}|Hockey game]]` })).data;
  const back = (await call('GET', `/api/events/${ev.id}`)).data.backlinks;
  assert.deepEqual(back.map((b: any) => b.id), [note.id]);

  await call('PATCH', `/api/events/${ev.id}`, { title: 'Bruins game' });
  const after = (await call('GET', `/api/notes/${note.id}`)).data.note.body;
  assert.match(after, /\[\[event:[0-9a-f-]+\|Bruins game\]\]/);
});

test('events with notes: only those with notes, newest first', async () => {
  const quiet = (await call('POST', '/api/events', { title: 'No notes here', date: '2026-10-01' })).data;
  const older = (await call('POST', '/api/events', { title: 'Older with notes', date: '2026-10-02', body: '- agenda' })).data;
  const newer = (await call('POST', '/api/events', { title: 'Newer with notes', date: '2026-10-09', body: '- follow-ups' })).data;
  const list = (await call('GET', '/api/events/with-notes')).data.map((e: any) => e.id);
  assert.ok(!list.includes(quiet.id));
  assert.ok(list.indexOf(newer.id) < list.indexOf(older.id));
});

test('settings: Today accepts the optional widgets', async () => {
  const order = [
    { id: 'tasks', on: true },
    { id: 'recap', on: true },
    { id: 'notes', on: false },
  ];
  assert.equal((await call('PATCH', '/api/settings', { todayModules: order })).status, 200);
  assert.deepEqual((await call('GET', '/api/settings')).data.todayModules, order);
  assert.equal((await call('PATCH', '/api/settings', { todayModules: [{ id: 'nope', on: true }] })).status, 400);
});

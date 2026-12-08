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
const { todayIn } = await import('../server/lib/dates.js');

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

test('actions never get A-numbers; steps take the area of the action they belong to and do not nest', async () => {
  const a = await call('POST', `/api/tasks?date=${D}`, { title: 'Q1 planning', area: 'work' });
  const h = await call('POST', `/api/tasks?date=${D}`, { title: 'Basement cleanup', area: 'home' });
  const sub = await call('POST', `/api/tasks?date=${D}`, { title: 'Draft outline', parentId: a.data.id });
  assert.equal(a.data.number, null);
  assert.equal(sub.data.number, null);
  const subItem = await call('GET', `/api/tasks/${sub.data.id}`);
  assert.equal(subItem.data.task.area, 'work');
  assert.equal(subItem.data.task.parentTitle, 'Q1 planning');
  // moving an action between areas never numbers it
  const moved = await call('PATCH', `/api/tasks/${h.data.id}?date=${D}`, { area: 'work' });
  assert.equal(moved.data.number, null);
  await call('PATCH', `/api/tasks/${h.data.id}?date=${D}`, { area: 'home' });
  const nested = await call('POST', `/api/tasks?date=${D}`, { title: 'Too deep', parentId: sub.data.id });
  assert.equal(nested.status, 400);
  assert.equal((await call('GET', '/api/numbers')).status, 404);
});

test('actions filter by area, by no area, or show everything', async () => {
  await call('POST', `/api/tasks?date=${D}`, { title: 'Filter work', area: 'work' });
  await call('POST', `/api/tasks?date=${D}`, { title: 'Filter loose' });
  const titles = async (q: string) => (await call('GET', `/api/actions${q}`)).data.tasks.map((t: any) => t.title);
  const work = await titles('?area=work');
  assert.ok(work.includes('Filter work') && !work.includes('Filter loose'));
  const none = await titles('?area=none');
  assert.ok(none.includes('Filter loose') && !none.includes('Filter work'));
  const all = await titles('');
  assert.ok(all.includes('Filter loose') && all.includes('Filter work'));
  assert.ok(!all.includes('Draft outline'), 'steps stay inside their action');
  assert.equal((await call('GET', '/api/actions?area=nope')).status, 400);
});

test('Today, Review, and Inbox', async () => {
  const p = await call('POST', `/api/tasks?date=${D}`, { title: 'Proposal kit', area: 'work', dueDate: D });
  await call('POST', '/api/tasks', { title: 'Send recap', parentId: p.data.id, dueDate: D, flagged: true });
  await call('POST', '/api/tasks', { title: 'Old thing', area: 'home', dueDate: '2026-12-01' });
  await call('POST', '/api/tasks', { title: 'Loose idea' });
  const today = await call('GET', `/api/today?date=${D}`);
  const titles = today.data.items.map((i: any) => i.title);
  assert.ok(titles.includes('Proposal kit') && titles.includes('Send recap'));
  const recap = today.data.items.find((i: any) => i.title === 'Send recap');
  assert.equal(recap.parentTitle, 'Proposal kit');
  assert.equal(recap.area, 'work');
  const kit = today.data.items.find((i: any) => i.title === 'Proposal kit');
  assert.equal(kit.subOpen, 1);
  assert.ok(today.data.counts.review >= 1);
  const review = await call('GET', `/api/review?date=${D}`);
  assert.ok(review.data.some((i: any) => i.title === 'Old thing'));
  const inbox = await call('GET', '/api/inbox');
  assert.ok(inbox.data.some((i: any) => i.title === 'Loose idea'));
  // finishing a task finishes its open sub-tasks
  await call('PATCH', `/api/tasks/${p.data.id}`, { status: 'done' });
  const detail = await call('GET', `/api/tasks/${p.data.id}`);
  assert.ok(detail.data.subtasks.every((s: any) => s.status === 'done'));
});

test('finishing a repeating task rolls it forward', async () => {
  const t = await call('POST', '/api/tasks', { title: 'Water plants', area: 'home', dueDate: D, recurrence: 'weekly' });
  const r = await call('PATCH', `/api/tasks/${t.data.id}?date=${D}`, { status: 'done' });
  assert.equal(r.data.rolledTo, '2026-12-11');
  const up = await call('GET', `/api/upcoming?date=${D}`);
  assert.ok(up.data.some((i: any) => i.title === 'Water plants' && i.dueDate === '2026-12-11'));
  // "Done" is by when it was actually finished, so look at the real today, not the test's fixed date.
  const today = await call('GET', `/api/today?date=${todayIn()}`);
  assert.ok(today.data.done.some((i: any) => i.title === 'Water plants'));
  assert.equal(nextOccurrence('weekdays', '2026-12-04', '2026-12-04'), '2026-12-07');
  assert.equal(nextOccurrence('monthly', '2026-01-31', '2026-01-31'), '2026-02-28');
  assert.equal(nextOccurrence('daily', '2026-11-01', '2026-12-04'), '2026-12-05');
});

test('quick capture routes to lists, notes, and tasks', async () => {
  const AREAS = [
    { id: 'work', name: 'Work' },
    { id: 'home', name: 'Home' },
    { id: 'side-projects', name: 'Side Projects' },
  ];
  assert.deepEqual(parseCapture('call plumber #home tomorrow !', D, AREAS), {
    kind: 'task',
    title: 'call plumber',
    area: 'home',
    dueDate: '2026-12-05',
    dueTime: null,
    flagged: true,
  });
  const w = await call('POST', '/api/capture', { text: 'watch: Severance', date: D });
  assert.equal(w.data.kind, 'list');
  assert.equal(w.data.list, 'Watch');
  const g = await call('POST', '/api/capture', { text: 'g: oat milk', date: D });
  assert.equal(g.data.list, 'Groceries');
  const m = await call('POST', '/api/capture', { text: 'Kickoff', kind: 'meeting', date: D, startTime: '09:00', endTime: '10:00' });
  assert.equal(m.data.note.kind, 'meeting');
  assert.equal(m.data.note.date, D);
  const nt = await call('POST', '/api/capture', { text: 'Ideas', kind: 'note', date: D });
  assert.equal(nt.data.note.kind, 'note');
  const wt = await call('POST', '/api/capture', { text: 'Bid review', kind: 'task', area: 'work', dueDate: D, date: D });
  assert.equal(wt.data.task.area, 'work');
  assert.equal(wt.data.task.number, null);
  const j = await call('POST', '/api/capture', { text: 'Ask about API token scope', date: D, kind: 'jot' });
  assert.equal(j.data.kind, 'jot');
  const daily = await call('GET', `/api/daily/${D}`);
  assert.match(daily.data.body, /- Ask about API token scope/);
});

test('notes link to projects and people; vault renders', async () => {
  const person = await call('POST', '/api/people', { name: 'Pat Example' });
  const note = await call('POST', '/api/notes', {
    kind: 'meeting',
    title: 'Strategy session',
    date: D,
    startTime: '10:00',
    endTime: '11:00',
    personIds: [person.data.id],
    body: 'Talked about [[Q1 planning]] with [[Pat Example]].',
  });
  const work = await call('GET', '/api/actions?area=work');
  const q1 = work.data.tasks.find((p: any) => p.title === 'Q1 planning');
  const detail = await call('GET', `/api/tasks/${q1.id}`);
  assert.ok(detail.data.notes.some((n: any) => n.id === note.data.id));
  const pd = await call('GET', `/api/people/${person.data.id}`);
  assert.equal(pd.data.meetings.length, 1);
  const files = await renderVault();
  const paths = [...files.keys()];
  assert.ok(paths.includes('Tasks/Work/Q1 planning.md'));
  assert.ok(paths.includes('Tasks/Work.md'));
  assert.match(files.get('Tasks/Work/Q1 planning.md')!, /Draft outline/);
  assert.ok(paths.includes('Meetings/2026-12-04 Strategy session.md'));
  assert.ok(paths.includes('People/Pat Example.md'));
  assert.ok(paths.includes('Lists/Watch.md'));
  assert.match(files.get('Meetings/2026-12-04 Strategy session.md')!, /\[\[Q1 planning/);
  assert.doesNotMatch(files.get('People/Pat Example.md')!, /Gift ideas/);
});

test('habits log by day', async () => {
  const today = await call('GET', `/api/today?date=${D}`);
  const water = today.data.habits.find((h: any) => h.name === 'Water');
  await call('PUT', `/api/habits/${water.id}/log`, { date: D, value: 3 });
  const again = await call('GET', `/api/today?date=${D}`);
  assert.equal(again.data.habits.find((h: any) => h.name === 'Water').today, 3);
});

test('notes filter by area, sort A to Z, page, and mark the calendar', async () => {
  await call('POST', '/api/notes', { kind: 'note', title: 'Zebra plan', area: 'work' });
  await call('POST', '/api/notes', { kind: 'note', title: 'Apple ideas', area: 'work' });
  await call('POST', '/api/notes', { kind: 'note', title: 'Garden', area: 'home' });
  await call('POST', '/api/notes', { kind: 'meeting', title: 'Standup', date: '2026-12-09', startTime: '08:30' });
  await call('PUT', '/api/daily/2026-12-09', { body: '- hello' });
  const work = await call('GET', '/api/notes?kind=note&area=work&sort=title');
  assert.deepEqual(
    work.data.items.map((n: any) => n.title),
    ['Apple ideas', 'Zebra plan'],
  );
  const paged = await call('GET', '/api/notes?kind=note&limit=1');
  assert.equal(paged.data.items.length, 1);
  assert.equal(paged.data.hasMore, true);
  const cal = await call('GET', '/api/notes/calendar?month=2026-12');
  assert.equal(cal.data['2026-12-09'].meetings, 1);
  assert.equal(cal.data['2026-12-09'].daily, true);
  const day = await call('GET', '/api/notes?kind=meeting&day=2026-12-09');
  assert.deepEqual(day.data.items.map((n: any) => n.title), ['Standup']);
});

test('header font is saved in settings', async () => {
  await call('PATCH', '/api/settings', { headerFont: 'montserrat' });
  const s = await call('GET', '/api/settings');
  assert.equal(s.data.headerFont, 'montserrat');
  assert.equal(s.data.areaIcons, undefined);
  const bad = await call('PATCH', '/api/settings', { headerFont: 'comic' });
  assert.equal(bad.status, 400);
});

test('body font defaults to Inter and is saved in settings', async () => {
  assert.equal((await call('GET', '/api/settings')).data.bodyFont, 'inter');
  await call('PATCH', '/api/settings', { bodyFont: 'serif' });
  assert.equal((await call('GET', '/api/settings')).data.bodyFont, 'serif');
  assert.equal((await call('PATCH', '/api/settings', { bodyFont: 'papyrus' })).status, 400);
  await call('PATCH', '/api/settings', { bodyFont: 'inter' });
});

test('daily notes start from the template, and jots land under a section', async () => {
  const { insertUnderHeading } = await import('../server/lib/daily.js');
  const tpl = '- **Professional**\n- **Personal**\n';
  // Outline sections: bold top-level bullets; the jot becomes the section's last child.
  assert.equal(insertUnderHeading(tpl, 'Professional', 'a'), '- **Professional**\n\t- a\n- **Personal**\n');
  assert.equal(insertUnderHeading('- **Professional**\n\t- a\n\t\t- a1\n- **Personal**\n', 'professional', 'b'), '- **Professional**\n\t- a\n\t\t- a1\n\t- b\n- **Personal**\n');
  assert.equal(insertUnderHeading(tpl, 'Personal', 'c'), '- **Professional**\n- **Personal**\n\t- c\n');
  // Older notes with markdown headings still work.
  assert.equal(insertUnderHeading('## Professional\n\n## Personal\n', 'Professional', 'a'), '## Professional\n- a\n\n## Personal\n');
  assert.equal(insertUnderHeading('## A\n### A1\n- x\n## B\n', 'A', 'y'), '## A\n### A1\n- x\n- y\n\n## B\n');
  // No section: a top-level bullet at the end.
  assert.equal(insertUnderHeading('- Just text', 'Nope', 'z'), '- Just text\n- z\n');
  assert.equal(insertUnderHeading('', 'Professional', 'z'), '- z\n');

  const day = '2026-12-20';
  const empty = await call('GET', `/api/daily/${day}`);
  assert.equal(empty.data.id, null);
  assert.equal(empty.data.body, tpl);
  await call('POST', '/api/capture', { text: 'Call the GC back', date: day, kind: 'jot', heading: 'Professional' });
  await call('POST', '/api/capture', { text: 'Pick up the cake', date: day, kind: 'jot', heading: 'Personal' });
  const filled = await call('GET', `/api/daily/${day}`);
  assert.equal(filled.data.body, '- **Professional**\n\t- Call the GC back\n- **Personal**\n\t- Pick up the cake\n');

  await call('PATCH', '/api/settings', { dailyTemplate: '- **Focus**\n' });
  assert.equal((await call('GET', '/api/daily/2026-12-21')).data.body, '- **Focus**\n');
  await call('PATCH', '/api/settings', { dailyTemplate: tpl });
});

test('collapsed branches are remembered per note', async () => {
  assert.deepEqual((await call('GET', '/api/folds/note:abc-123')).data, { paths: [] });
  await call('PUT', '/api/folds/note:abc-123', { paths: ['**Professional**', '**Personal**\u001fCake'] });
  assert.deepEqual((await call('GET', '/api/folds/note:abc-123')).data.paths, ['**Professional**', '**Personal**\u001fCake']);
  await call('PUT', '/api/folds/note:abc-123', { paths: [] });
  assert.deepEqual((await call('GET', '/api/folds/note:abc-123')).data.paths, []);
  assert.equal((await call('GET', '/api/folds/..%2Fsecret')).status, 400);
});

test('Today modules save in order and reject repeats', async () => {
  const order = [
    { id: 'daily', on: true },
    { id: 'tasks', on: true },
    { id: 'habits', on: false },
  ];
  assert.equal((await call('PATCH', '/api/settings', { todayModules: order })).status, 200);
  assert.deepEqual((await call('GET', '/api/settings')).data.todayModules, order);
  assert.equal((await call('PATCH', '/api/settings', { todayModules: [{ id: 'daily', on: true }, { id: 'daily', on: false }] })).status, 400);
  assert.equal((await call('PATCH', '/api/settings', { todayModules: [{ id: 'nope', on: true }] })).status, 400);
});

test('Today modules carry a size, and weather is one of them', async () => {
  const order = [
    { id: 'weather', on: true, size: '4x' },
    { id: 'tasks', on: true },
  ];
  assert.equal((await call('PATCH', '/api/settings', { todayModules: order })).status, 200);
  assert.deepEqual((await call('GET', '/api/settings')).data.todayModules, order);
  assert.equal((await call('PATCH', '/api/settings', { todayModules: [{ id: 'weather', on: true, size: '3x' }] })).status, 400);
  assert.equal((await call('PATCH', '/api/settings', { windUnit: 'kmh' })).status, 200);
  assert.equal((await call('GET', '/api/settings')).data.windUnit, 'kmh');
  assert.equal((await call('PATCH', '/api/settings', { windUnit: 'knots' })).status, 400);
});

test('the opening animation plays once a day unless set otherwise', async () => {
  assert.equal((await call('GET', '/api/settings')).data.introMode, 'daily');
  for (const mode of ['always', 'off', 'daily']) {
    assert.equal((await call('PATCH', '/api/settings', { introMode: mode })).status, 200);
    assert.equal((await call('GET', '/api/settings')).data.introMode, mode);
  }
  assert.equal((await call('PATCH', '/api/settings', { introMode: 'weekly' })).status, 400);
});

test('people keep a birthday (year optional), title, and company', async () => {
  const p = await call('POST', '/api/people', { name: 'Robin Field' });
  const put = (body: object) => call('PATCH', `/api/people/${p.data.id}`, body);
  assert.equal((await put({ birthday: '--03-14', title: 'Project manager', company: 'Northwind Builders' })).status, 200);
  let got = (await call('GET', `/api/people/${p.data.id}`)).data.person;
  assert.equal(got.birthday, '--03-14');
  assert.equal(got.title, 'Project manager');
  assert.equal(got.company, 'Northwind Builders');
  assert.equal((await put({ birthday: '1985-03-14' })).status, 200);
  assert.equal((await put({ birthday: '--02-29' })).status, 200);
  assert.equal((await put({ birthday: '2024-02-29' })).status, 200);
  for (const bad of ['2023-02-29', '--02-30', '--13-01', '1985-3-14', 'March 14', '1700-01-01']) {
    assert.equal((await put({ birthday: bad })).status, 400, bad);
  }
  const hits = (await call('GET', '/api/search?q=northwind')).data;
  assert.ok(hits.some((h: any) => h.type === 'person' && h.title === 'Robin Field' && h.sub === 'Project manager · Northwind Builders'));
  await put({ birthday: null, title: '  ', company: '' });
  got = (await call('GET', `/api/people/${p.data.id}`)).data.person;
  assert.equal(got.birthday, null);
  assert.equal(got.title, null);
  assert.equal(got.company, null);
});

test('weather settings: unit and location', async () => {
  const s = (await call('GET', '/api/settings')).data;
  assert.equal(s.weatherUnit, 'F');
  assert.equal(s.weatherLocation, null);
  const place = { name: 'Springfield, Ohio', lat: 39.92, lon: -83.81 };
  assert.equal((await call('PATCH', '/api/settings', { weatherUnit: 'C', weatherLocation: place })).status, 200);
  const t = (await call('GET', '/api/settings')).data;
  assert.equal(t.weatherUnit, 'C');
  assert.deepEqual(t.weatherLocation, place);
  assert.equal((await call('PATCH', '/api/settings', { weatherUnit: 'K' })).status, 400);
  assert.equal((await call('PATCH', '/api/settings', { weatherLocation: { name: 'Nowhere', lat: 95, lon: 0 } })).status, 400);
  await call('PATCH', '/api/settings', { weatherUnit: 'F', weatherLocation: null });
  assert.equal((await call('GET', '/api/settings')).data.weatherLocation, null);
});

test('calendars: links are checked, kept private, and feed the day', async () => {
  const ics = 'BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:a@test\nSUMMARY:Bid review\nDTSTART:20261207T183000Z\nDTEND:20261207T193000Z\nEND:VEVENT\nEND:VCALENDAR\n';
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) =>
    String(url).includes('broken') ? new Response('nope', { status: 404 }) : new Response(ics, { status: 200 })) as typeof fetch;
  try {
    assert.equal((await call('POST', '/api/calendars', { name: 'Work', url: 'http://example.com/a.ics', color: '#3E5FCB' })).status, 400);
    assert.equal((await call('POST', '/api/calendars', { name: 'Work', url: 'https://calendar.google.com/broken/basic.ics', color: '#3E5FCB' })).status, 400);
    const secret = 'https://calendar.google.com/calendar/ical/abc%40group.calendar.google.com/private-0123456789abcdef/basic.ics';
    const made = await call('POST', '/api/calendars', { name: 'Exchange', url: secret.replace('https://', 'webcal://'), color: '#3E5FCB' });
    assert.equal(made.status, 201);
    const listed = (await call('GET', '/api/calendars')).data;
    assert.equal(listed.length, 1);
    assert.ok(!JSON.stringify(listed).includes('private-0123456789abcdef'), 'the secret link never comes back');
    const day = (await call('GET', '/api/events?date=2026-12-07')).data;
    assert.equal(day.connected, 1);
    assert.deepEqual(day.events.map((e: any) => [e.title, e.calendar, e.color]), [['Bid review', 'Exchange', '#3E5FCB']]);
    // Tapping the event makes its meeting note once, then reopens it.
    const ev = day.events[0];
    const first = await call('POST', '/api/events/note', { title: ev.title, start: ev.start, end: ev.end, allDay: false });
    const again = await call('POST', '/api/events/note', { title: ev.title, start: ev.start, end: ev.end, allDay: false });
    assert.equal(first.status, 201);
    assert.equal(again.data.id, first.data.id);
    const note = (await call('GET', `/api/notes/${first.data.id}`)).data.note;
    assert.deepEqual([note.kind, note.date, note.startTime?.slice(0, 5), note.endTime?.slice(0, 5)], ['meeting', '2026-12-07', '13:30', '14:30']);
    await call('DELETE', `/api/calendars/${made.data.id}`);
    assert.equal((await call('GET', '/api/calendars')).data.length, 0);
  } finally {
    globalThis.fetch = real;
  }
});

test('calendars: a rate-limited Google link is kept and retried, and the last copy covers later limits', async () => {
  const ics = 'BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:b@test\nSUMMARY:Board prep\nDTSTART:20261208T150000Z\nDTEND:20261208T160000Z\nEND:VEVENT\nEND:VCALENDAR\n';
  const real = globalThis.fetch;
  let calls = 0;
  let limited = true;
  globalThis.fetch = (async () => {
    calls++;
    return limited ? new Response('slow down', { status: 429, headers: { 'Retry-After': '0' } }) : new Response(ics, { status: 200 });
  }) as typeof fetch;
  try {
    const url = 'https://calendar.google.com/calendar/ical/x%40gmail.com/private-feedface/basic.ics';
    const made = await call('POST', '/api/calendars', { name: 'Personal', url, color: '#1F6F68' });
    assert.equal(made.status, 201);
    assert.equal(made.data.pending, true);
    assert.equal(calls, 3, 'tried three times before giving up for now');
    // While resting, Today reports it without asking Google again.
    const resting = (await call('GET', '/api/events?date=2026-12-08')).data;
    assert.equal(calls, 3);
    assert.equal(resting.errors[0].calendar, 'Personal');
    // Not a Google link: a 429 at connect time is still an error.
    assert.equal((await call('POST', '/api/calendars', { name: 'Other', url: 'https://example.com/cal.ics', color: '#1F6F68' })).status, 400);
    await call('DELETE', `/api/calendars/${made.data.id}`);
    // Re-adding clears the rest; once Google allows it, events load.
    limited = false;
    const again = await call('POST', '/api/calendars', { name: 'Personal', url, color: '#1F6F68' });
    assert.equal(again.data.pending, false);
    assert.deepEqual((await call('GET', '/api/events?date=2026-12-08')).data.events.map((e: any) => e.title), ['Board prep']);
    await call('DELETE', `/api/calendars/${again.data.id}`);
  } finally {
    globalThis.fetch = real;
  }
});

test('@ mentions: suggestions, links by id, and renames carry through', async () => {
  const t = (await call('POST', '/api/tasks', { title: 'Bid package review', area: 'home' })).data;
  const p = (await call('POST', '/api/people', { name: 'Robin Mention' })).data;
  const m = (await call('POST', '/api/notes', { kind: 'meeting', title: 'Kickoff with Robin', date: '2026-12-09' })).data;

  // Empty @ offers recent things of every type; a type word filters; typing narrows.
  const recent = (await call('GET', '/api/mentions?q=')).data;
  assert.ok(recent.length > 0 && recent.length <= 8);
  assert.ok(['task', 'person', 'note'].every((type) => recent.some((h: any) => h.type === type)));
  const people = (await call('GET', '/api/mentions?q=person%20rob')).data;
  assert.ok(people.length && people.every((h: any) => h.type === 'person'));
  assert.equal(people[0].label, 'Robin Mention');
  const meetings = (await call('GET', '/api/mentions?q=meeting')).data;
  assert.ok(meetings.length && meetings.every((h: any) => h.kind === 'meeting'));
  assert.equal((await call('GET', '/api/mentions?q=bid%20pack')).data[0].id, t.id);

  // A note mentioning all three: backlinks and resolving work by id.
  const body = `- Ask [[person:${p.id}|Robin Mention]] about [[task:${t.id}|Bid package review]] from [[note:${m.id}|Kickoff with Robin]]\n`;
  const n = (await call('POST', '/api/notes', { kind: 'note', title: 'Mention test', body })).data;
  assert.deepEqual((await call('GET', `/api/resolve?text=person:${p.id}`)).data, { type: 'person', id: p.id, label: 'Robin Mention' });
  const back = (await call('GET', `/api/people/${p.id}`)).data;
  assert.ok(JSON.stringify(back).includes('Mention test'), 'the person shows the note that mentions them');

  // Renames update the labels everywhere.
  await call('PATCH', `/api/people/${p.id}`, { name: 'Robin Field-Mention' });
  await call('PATCH', `/api/tasks/${t.id}`, { title: 'Bid package final review' });
  await call('PATCH', `/api/notes/${m.id}`, { title: 'Kickoff (moved)' });
  const after = (await call('GET', `/api/notes/${n.id}`)).data.note.body;
  assert.equal(after, `- Ask [[person:${p.id}|Robin Field-Mention]] about [[task:${t.id}|Bid package final review]] from [[note:${m.id}|Kickoff (moved)]]\n`);
});

test('Review: move everything overdue at once, with undo', async () => {
  const day = '2026-12-10';
  const a = (await call('POST', '/api/tasks', { title: 'Old one', area: 'home', dueDate: '2026-12-01' })).data;
  const b = (await call('POST', '/api/tasks', { title: 'Older one', area: 'home', dueDate: '2026-11-20' })).data;
  const moved = (await call('POST', `/api/review/move?date=${day}`, { to: day })).data.moved;
  assert.ok(moved.some((m: any) => m.id === a.id && m.dueDate === '2026-12-01'));
  assert.equal((await call('GET', `/api/tasks/${a.id}`)).data.task.dueDate, day);
  assert.equal((await call('GET', `/api/review?date=${day}`)).data.length, 0);
  await call('POST', '/api/review/restore', { moved });
  assert.equal((await call('GET', `/api/tasks/${b.id}`)).data.task.dueDate, '2026-11-20');
});

test('capture #tags match areas by id or by name', () => {
  const AREAS = [
    { id: 'work', name: 'Work' },
    { id: 'side-projects', name: 'Side Projects' },
  ];
  assert.equal((parseCapture('ship it #SideProjects', D, AREAS) as any).area, 'side-projects');
  assert.equal((parseCapture('ship it #side-projects', D, AREAS) as any).area, 'side-projects');
  const unknown = parseCapture('fix #bug in parser', D, AREAS) as any;
  assert.equal(unknown.area, null);
  assert.equal(unknown.title, 'fix #bug in parser');
});

test('areas: seeded, created with unique slugs, renamed in place, reordered, and capped at 10', async () => {
  const list = await call('GET', '/api/areas');
  assert.deepEqual(
    list.data.map((a: any) => a.id),
    ['work', 'home', 'family', 'health', 'personal'],
  );
  assert.equal(typeof list.data[0].open, 'number');

  const made = await call('POST', '/api/areas', { name: 'Side Projects!', icon: 'rocket', color: '#2B8AC2' });
  assert.equal(made.status, 201);
  assert.equal(made.data.id, 'side-projects');
  const dupe = await call('POST', '/api/areas', { name: 'side projects' });
  assert.equal(dupe.status, 400);
  const renamed = await call('PATCH', '/api/areas/side-projects', { name: 'Projects' });
  assert.equal(renamed.data.id, 'side-projects');
  assert.equal(renamed.data.name, 'Projects');
  // A new area named like the old one gets its own slug.
  const again = await call('POST', '/api/areas', { name: 'Side projects' });
  assert.equal(again.data.id, 'side-projects-2');
  const badColor = await call('PATCH', '/api/areas/home', { color: 'red' });
  assert.equal(badColor.status, 400);

  // Capture finds the new area by name.
  const cap = await call('POST', '/api/capture', { text: 'Sketch logo #projects', date: D });
  assert.equal(cap.data.task.area, 'side-projects');
  assert.equal(cap.data.task.title, 'Sketch logo');

  for (const name of ['Six', 'Seven', 'Eight']) assert.equal((await call('POST', '/api/areas', { name })).status, 201);
  const full = await call('POST', '/api/areas', { name: 'Eleven' });
  assert.equal(full.status, 400);
  assert.match(full.data.error, /up to 10/);

  const ids = (await call('GET', '/api/areas')).data.map((a: any) => a.id);
  assert.equal(ids.length, 10);
  await call('PUT', '/api/areas/order', { ids: [...ids].reverse() });
  assert.equal((await call('GET', '/api/areas')).data[0].id, ids[9]);
  await call('PUT', '/api/areas/order', { ids });

  for (const id of ['six', 'seven', 'eight', 'side-projects-2']) assert.equal((await call('DELETE', `/api/areas/${id}`)).status, 200);
  const unknownArea = await call('POST', '/api/tasks', { title: 'Nowhere', area: 'nope' });
  assert.equal(unknownArea.status, 400);
});

test('areas: removing one moves its tasks and notes first', async () => {
  await call('POST', '/api/areas', { name: 'Garden' });
  const t = await call('POST', `/api/tasks?date=${D}`, { title: 'Plant bulbs', area: 'garden' });
  const n = await call('POST', '/api/notes', { title: 'Seed list', area: 'garden' });
  const counts = (await call('GET', '/api/areas')).data.find((a: any) => a.id === 'garden');
  assert.equal(counts.open, 1);
  assert.equal(counts.notes, 1);
  assert.equal((await call('DELETE', '/api/areas/garden?moveTo=garden')).status, 400);
  assert.equal((await call('DELETE', '/api/areas/garden?moveTo=missing')).status, 400);
  assert.equal((await call('DELETE', '/api/areas/garden?moveTo=home')).status, 200);
  assert.equal((await call('GET', `/api/tasks/${t.data.id}`)).data.task.area, 'home');
  assert.equal((await call('GET', `/api/notes/${n.data.id}`)).data.note.area, 'home');
  assert.equal((await call('GET', '/api/areas/garden')).status, 400);

  // Removing to "No area" leaves them unfiled.
  await call('POST', '/api/areas', { name: 'Garden' });
  const t2 = await call('POST', `/api/tasks?date=${D}`, { title: 'Mulch', area: 'garden' });
  assert.equal((await call('DELETE', '/api/areas/garden')).status, 200);
  assert.equal((await call('GET', `/api/tasks/${t2.data.id}`)).data.task.area, null);
});

test('dragging tasks saves their order, and only those tasks change', async () => {
  const day = '2026-12-11';
  const mk = async (title: string) => (await call('POST', '/api/tasks', { title, area: 'family', dueDate: day })).data;
  const a = await mk('Reorder A');
  const b = await mk('Reorder B');
  const c = await mk('Reorder C');
  const other = await mk('Reorder untouched');
  const titles = async () => (await call('GET', `/api/today?date=${day}`)).data.items.map((i: any) => i.title).filter((t: string) => t.startsWith('Reorder'));
  assert.deepEqual(await titles(), ['Reorder A', 'Reorder B', 'Reorder C', 'Reorder untouched']);
  assert.equal((await call('POST', '/api/tasks/reorder', { ids: [c.id, a.id, b.id] })).status, 200);
  // Placed tasks first in their new order; never-placed ones after.
  assert.deepEqual(await titles(), ['Reorder C', 'Reorder A', 'Reorder B', 'Reorder untouched']);
  assert.equal((await call('GET', `/api/tasks/${other.id}`)).data.task.sort, 0);
  const area = (await call('GET', '/api/areas/family')).data.tasks.map((i: any) => i.title).filter((t: string) => t.startsWith('Reorder'));
  assert.deepEqual(area, ['Reorder C', 'Reorder A', 'Reorder B', 'Reorder untouched']);
  assert.equal((await call('POST', '/api/tasks/reorder', { ids: [a.id, a.id] })).status, 400);
});

test('sub-tasks keep a dragged order', async () => {
  const p = (await call('POST', '/api/tasks', { title: 'Reorder parent', area: 'home' })).data;
  const s1 = (await call('POST', '/api/tasks', { title: 'first', parentId: p.id })).data;
  const s2 = (await call('POST', '/api/tasks', { title: 'second', parentId: p.id })).data;
  await call('POST', '/api/tasks/reorder', { ids: [s2.id, s1.id] });
  assert.deepEqual((await call('GET', `/api/tasks/${p.id}`)).data.subtasks.map((x: any) => x.title), ['second', 'first']);
});

test('people are one list: no kinds needed, no gift ideas, events together on the person', async () => {
  const p = (await call('POST', '/api/people', { name: 'Sam Plain', title: 'Neighbor' })).data;
  assert.equal(p.title, 'Neighbor');
  const ev = (await call('POST', '/api/events', { title: 'Coffee with Sam', date: D, startTime: '09:00', endTime: '09:30', personIds: [p.id] })).data;
  const detail = (await call('GET', `/api/people/${p.id}`)).data;
  assert.equal(detail.gifts, undefined);
  assert.deepEqual(detail.events.map((e: any) => e.id), [ev.id]);
  assert.equal((await call('GET', '/api/gifts')).status, 404);
  assert.equal((await call('POST', `/api/people/${p.id}/gifts`, { title: 'Mug' })).status, 404);
  const names = (await call('GET', '/api/people')).data.map((x: any) => x.name);
  assert.deepEqual(names, [...names].sort((a: string, b: string) => a.localeCompare(b)));
});

test('task times: a time needs a day (today if none), and clearing the day clears the time', async () => {
  const D2 = '2026-12-08';
  const a = await call('POST', `/api/tasks?date=${D2}`, { title: 'Timed', dueTime: '15:00' });
  assert.equal(a.data.dueDate, D2);
  assert.equal(a.data.dueTime, '15:00');
  const b = await call('PATCH', `/api/tasks/${a.data.id}?date=${D2}`, { dueDate: null });
  assert.equal(b.data.dueDate, null);
  assert.equal(b.data.dueTime, null);
  assert.equal((await call('POST', `/api/tasks?date=${D2}`, { title: 'Bad', dueTime: '25:00' })).status, 400);
  const cap = await call('POST', `/api/capture?date=${D2}`, { text: 'Dentist friday at 2pm #home', date: D2 });
  assert.equal(cap.data.task.dueDate, '2026-12-11');
  assert.equal(cap.data.task.dueTime, '14:00');
  assert.equal(cap.data.task.title, 'Dentist');
});

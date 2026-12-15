import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');
const { renderVault, VAULT_FOLDERS } = await import('../server/export/markdown.js');
const { MANAGED } = await import('../server/export/vault.js');
const { crc32, zipFiles } = await import('../server/export/zip.js');
const { setSetting } = await import('../server/lib/settings.js');

const D = '2026-12-08';

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  return { status: res.status, data: data as any };
}

/** Read a zip's central directory back into names and contents (deflated or stored). */
function unzip(buf: Buffer) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, 'has an end of central directory');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50);
    const method = buf.readUInt16LE(at + 10);
    const crc = buf.readUInt32LE(at + 16);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString('utf8');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    const data = method === 8 ? inflateRawSync(raw) : raw;
    assert.equal(crc32(data), crc, `crc matches for ${name}`);
    out.set(name, data.toString('utf8'));
    at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return out;
}

let ids: { task: string; event: string; person: string; note: string };

test('the vault has timed tasks with steps, events, notes, and people, all linked', async () => {
  const person = await call('POST', '/api/people', { firstName: 'Pat', lastName: 'Example', area: 'work', fields: { email: 'pat@example.com' } });
  const task = await call('POST', `/api/tasks?date=${D}`, { title: 'Q1 planning', area: 'work', dueDate: '2026-12-10', dueTime: '14:30', flagged: true, recurrence: 'weekly:1,4' });
  await call('POST', `/api/tasks?date=${D}`, { title: 'Draft outline', parentId: task.data.id });
  const event = await call('POST', '/api/events', {
    title: 'Dentist',
    date: D,
    startTime: '09:00',
    endTime: '10:00',
    location: 'Main St Dental',
    area: 'health',
    recurrence: 'monthly',
    personIds: [person.data.id],
    body: `- Ask about [[task:${task.data.id}|Q1 planning]]`,
  });
  const note = await call('POST', '/api/notes', {
    kind: 'note',
    title: 'Bid strategy',
    area: 'work',
    taskId: task.data.id,
    body: `- Call [[person:${person.data.id}|Pat Example]] after the [[event:${event.data.id}|Dentist]]`,
  });
  await call('PUT', `/api/daily/${D}`, { body: '- **Professional**\n\t- Wrapped the bid' });
  ids = { task: task.data.id, event: event.data.id, person: person.data.id, note: note.data.id };

  const files = await renderVault();
  const paths = [...files.keys()];

  // A timed, flagged, repeating task in the Obsidian Tasks format, with its step nested under it.
  const work = files.get('Tasks/Work.md')!;
  assert.match(work, /- \[ \] \[\[Q1 planning\]\] ⏰ 2:30 PM ⏫ 🔁 every week on Monday, Thursday 📅 2026-12-10/);
  assert.match(work, /\n\t- \[ \] Draft outline/);
  const page = files.get('Tasks/Work/Q1 planning.md')!;
  assert.match(page, /time: "14:30"/);
  assert.match(page, /flagged: true/);
  assert.match(page, /area: "Work"/);
  assert.match(page, /## Sub-tasks\n\n- \[ \] Draft outline/);
  assert.match(page, /## Notes\n\n- \[\[Bid strategy\]\]/);
  assert.match(page, /\[\[2026-12-08 Dentist\]\]/, 'the event that mentions it');

  // The event: when, where, repeats, who, and its notes with the mention turned into a link.
  const ev = files.get('Events/2026-12-08 Dentist.md')!;
  assert.ok(ev, `event file in ${paths.join(', ')}`);
  assert.match(ev, /start: "09:00"/);
  assert.match(ev, /\*\*When:\*\* Tuesday, December 8, 2026, 9:00 AM to 10:00 AM/);
  assert.match(ev, /\*\*Repeats:\*\* Every month/);
  assert.match(ev, /\*\*Where:\*\* Main St Dental/);
  assert.match(ev, /\*\*With:\*\* \[\[Pat Example\]\]/);
  assert.match(ev, /- Ask about \[\[Q1 planning\]\]/);
  assert.match(ev, /## Mentioned in\n\n- \[\[Bid strategy\]\]/, 'the note that links it');

  const n = files.get('Notes/Bid strategy.md')!;
  assert.match(n, /task: "\[\[Q1 planning\]\]"/);
  assert.match(n, /Call \[\[Pat Example\]\] after the \[\[2026-12-08 Dentist\|Dentist\]\]/);
  assert.doesNotMatch(n, /\[\[(task|person|event):/, 'no raw mentions left');

  const p = files.get('People/Pat Example.md')!;
  assert.match(p, /email: "pat@example.com"/);
  assert.match(p, /## Events\n\n- \[\[2026-12-08 Dentist\]\]/);

  // The day's page shows the event on the schedule.
  assert.match(files.get(`Daily/${D}.md`)!, /## Schedule\n\n- 9:00 AM: \[\[2026-12-08 Dentist\|Dentist\]\]/);

  // Nothing stale: no Projects folder and no A-numbers.
  assert.ok(!paths.some((x) => x.startsWith('Projects/')));
  assert.ok(![...files.values()].some((c) => /\bA\d{6}\b/.test(c)));
  assert.match(files.get('README.md')!, /## What’s inside/);
});

test('every file the vault renders is one sync manages, so old files get cleaned up', async () => {
  const files = await renderVault();
  for (const path of files.keys()) assert.ok(MANAGED.some((m) => path === m || path.startsWith(m)), `${path} is managed`);
  for (const f of VAULT_FOLDERS) assert.ok(MANAGED.includes(f), `${f} is managed`);
  assert.ok(MANAGED.includes('Projects/'), 'the retired Projects folder still gets cleared out');
});

test('the readable copy downloads as a zip of the vault', async () => {
  await setSetting('captureToken', 'secret-capture-token');
  await setSetting('calendars', [{ id: 'c1', name: 'Work', color: '#3E5FCB', url: 'https://example.com/private-calendar.ics' }]);
  const res = await app.request('/api/export/markdown');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/zip');
  assert.match(res.headers.get('content-disposition') ?? '', /attachment; filename="doin-my-best-\d{4}-\d{2}-\d{2}\.zip"/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.subarray(0, 2).toString('latin1'), 'PK');

  const files = unzip(buf);
  assert.match(files.get('README.md')!, /made on \w+day, \w+ \d+, \d{4}/);
  assert.ok(files.has('Tasks/'), 'folders are listed too');
  assert.match(files.get('Events/2026-12-08 Dentist.md')!, /# Dentist/);
  assert.match(files.get('Tasks/Work/Q1 planning.md')!, /Draft outline/);
  const all = [...files.values()].join('\n');
  assert.doesNotMatch(all, /secret-capture-token|private-calendar/);
});

test('zipping keeps unicode names and contents, deflating only when it helps', () => {
  const zip = Buffer.from(zipFiles([['Notes/Café ☕.md', '# Café\n\n- ünïcödé ✅\n'], ['Big.md', 'x'.repeat(5000)]]));
  const files = unzip(zip);
  assert.equal(files.get('Notes/Café ☕.md'), '# Café\n\n- ünïcödé ✅\n');
  assert.equal(files.get('Big.md'), 'x'.repeat(5000));
  assert.ok(files.has('Notes/'));
  assert.ok(zip.length < 1000, 'the repetitive file got deflated');
});

test('the full backup has events and the people at them, and no secrets', async () => {
  const res = await call('GET', '/api/export');
  assert.equal(res.status, 200);
  const x = res.data;
  assert.ok(x.events.some((e: any) => e.id === ids.event && e.title === 'Dentist' && e.recurrence === 'monthly'));
  assert.ok(x.eventPeople.some((ep: any) => ep.eventId === ids.event && ep.personId === ids.person));
  assert.ok(x.tasks.some((t: any) => t.id === ids.task && t.dueTime === '14:30'));
  assert.ok(x.notes.some((n: any) => n.id === ids.note));
  for (const k of ['areas', 'people', 'notePeople', 'links', 'lists', 'listItems', 'habits', 'habitLogs', 'days', 'messages']) assert.ok(Array.isArray(x[k]), `has ${k}`);
  assert.equal(x.settings.captureToken, undefined);
  assert.equal(x.settings.calendars[0].url, undefined);
  for (const k of ['credentials', 'sessions', 'challenges']) assert.equal(x[k], undefined, `no ${k}`);
});

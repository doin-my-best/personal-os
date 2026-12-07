import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';
process.env.APP_TZ = 'America/New_York';

const { app } = await import('../server/index.js');
const { db } = await import('../server/db/client.js');
const { people } = await import('../server/db/schema.js');
const { backfillPeople } = await import('../server/lib/seed.js');
const { splitName, displayName, fieldsFor, dueToCatchUp, DEFAULT_PERSON_FIELDS } = await import('../server/lib/people.js');
const { addDays, todayIn } = await import('../server/lib/dates.js');
const { eq } = await import('drizzle-orm');

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

test('people: names split on the last space, and one word is a first name', () => {
  assert.deepEqual(splitName('Ada Lovelace'), {
    firstName: 'Ada',
    lastName: 'Lovelace',
  });
  assert.deepEqual(splitName('  Mary  Ann   Smith '), {
    firstName: 'Mary Ann',
    lastName: 'Smith',
  });
  assert.deepEqual(splitName('Grandma'), {
    firstName: 'Grandma',
    lastName: null,
  });
  assert.equal(displayName('Ada', 'Lovelace'), 'Ada Lovelace');
  assert.equal(displayName('Coach', null), 'Coach');
});

test('people: a first name and an area are required, nothing else', async () => {
  const noFirst = await call('POST', '/api/people', {
    firstName: '  ',
    area: 'work',
  });
  assert.equal(noFirst.status, 400);
  assert.match(noFirst.data.error, /first name/i);

  const noArea = await call('POST', '/api/people', { firstName: 'Pat' });
  assert.equal(noArea.status, 400);
  assert.match(noArea.data.error, /area/i);

  const badArea = await call('POST', '/api/people', {
    firstName: 'Pat',
    area: 'nowhere',
  });
  assert.equal(badArea.status, 400);

  const ok = await call('POST', '/api/people', {
    firstName: 'Pat',
    lastName: 'Lee',
    area: 'family',
  });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.name, 'Pat Lee');
  assert.equal(ok.data.firstName, 'Pat');
  assert.equal(ok.data.lastName, 'Lee');
  assert.equal(ok.data.area, 'family');

  const single = await call('POST', '/api/people', {
    firstName: 'Coach',
    area: 'personal',
  });
  assert.equal(single.data.name, 'Coach');
  assert.equal(single.data.lastName, null);
});

test('people: a create sent twice with the same id makes one person', async () => {
  const id = randomUUID();
  const a = await call('POST', '/api/people', {
    id,
    firstName: 'Twice',
    area: 'work',
  });
  const b = await call('POST', '/api/people', {
    id,
    firstName: 'Twice',
    area: 'work',
  });
  assert.equal(a.data.id, id);
  assert.equal(b.data.id, id);
  const rows = await db.select().from(people).where(eq(people.id, id));
  assert.equal(rows.length, 1);
});

test('people: an older save with just a name still lands, split, in the first area', async () => {
  const r = await call('POST', '/api/people', { name: 'Jamie Rivera' });
  assert.equal(r.status, 201);
  assert.equal(r.data.firstName, 'Jamie');
  assert.equal(r.data.lastName, 'Rivera');
  assert.equal(r.data.area, 'work');
});

test('people: edits keep the display name in step and details merge', async () => {
  const p = (
    await call('POST', '/api/people', {
      firstName: 'Sam',
      area: 'work',
      organization: 'Acme',
      fields: { email: 'sam@example.com' },
    })
  ).data;
  assert.equal(p.company, 'Acme');
  assert.equal(p.fields.email, 'sam@example.com');

  const renamed = await call('PATCH', `/api/people/${p.id}`, {
    lastName: 'Okafor',
  });
  assert.equal(renamed.data.name, 'Sam Okafor');

  const more = await call('PATCH', `/api/people/${p.id}`, {
    fields: { phone: '555 0100' },
  });
  assert.equal(more.data.fields.email, 'sam@example.com', 'other details stay');
  assert.equal(more.data.fields.phone, '555 0100');

  const cleared = await call('PATCH', `/api/people/${p.id}`, {
    fields: { email: '' },
    organization: '',
  });
  assert.equal(cleared.data.fields.email, undefined, 'blank clears');
  assert.equal(cleared.data.company, null);

  const blankFirst = await call('PATCH', `/api/people/${p.id}`, {
    firstName: '',
  });
  assert.equal(blankFirst.status, 400);

  const dates = await call('PATCH', `/api/people/${p.id}`, {
    fields: { dates: [{ label: 'Anniversary', date: '2015-06-20' }] },
  });
  assert.deepEqual(dates.data.fields.dates, [{ label: 'Anniversary', date: '2015-06-20' }]);

  const moved = await call('PATCH', `/api/people/${p.id}`, { area: 'family' });
  assert.equal(moved.data.area, 'family');
});

test('people: details per area default to email and phone, and only known ones save', async () => {
  assert.deepEqual(fieldsFor('work', {}), DEFAULT_PERSON_FIELDS);
  assert.deepEqual(fieldsFor('work', { work: ['title', 'organization'] }), ['title', 'organization']);
  assert.deepEqual(fieldsFor(null, { work: ['title'] }), DEFAULT_PERSON_FIELDS);

  const before = await call('GET', '/api/settings');
  assert.deepEqual(before.data.peopleFields, {});
  const ok = await call('PATCH', '/api/settings', {
    peopleFields: { family: ['phone', 'partner', 'kids', 'dates'] },
  });
  assert.equal(ok.status, 200);
  const after = await call('GET', '/api/settings');
  assert.deepEqual(after.data.peopleFields, {
    family: ['phone', 'partner', 'kids', 'dates'],
  });
  const bad = await call('PATCH', '/api/settings', {
    peopleFields: { family: ['shoeSize'] },
  });
  assert.equal(bad.status, 400);
});

test('people: keep in touch comes due after the weeks pass, and a catch up resets it', async () => {
  const today = '2027-03-01';
  const base = { addedOn: '2026-12-01', lastEvent: null, lastCaughtUp: null };
  const due = dueToCatchUp(
    [
      { id: 'a', ...base, keepInTouchWeeks: 2, lastCaughtUp: '2027-02-20' },
      { id: 'b', ...base, keepInTouchWeeks: 2, lastCaughtUp: '2027-02-10' },
      { id: 'c', ...base, keepInTouchWeeks: 4, lastEvent: '2027-02-25' },
      { id: 'd', ...base, keepInTouchWeeks: 4 },
      { id: 'e', ...base, keepInTouchWeeks: null },
      {
        id: 'f',
        ...base,
        keepInTouchWeeks: 1,
        lastEvent: '2027-03-10',
        lastCaughtUp: '2027-02-01',
      },
    ],
    today,
  );
  // b: 19 days since; d: never, added 90 days ago; f: a future event doesn't count, last real contact 28 days ago.
  assert.deepEqual(
    due.map((p) => p.id),
    ['d', 'f', 'b'],
  );

  const p = (
    await call('POST', '/api/people', {
      firstName: 'Robin',
      area: 'personal',
      keepInTouchWeeks: 1,
      lastCaughtUp: addDays(todayIn(), -10),
    })
  ).data;
  let list = (await call('GET', '/api/people/keep-in-touch')).data;
  assert.ok(list.some((x: any) => x.id === p.id && x.daysSince === 10));
  const caught = await call('POST', `/api/people/${p.id}/caught-up`, {});
  assert.equal(caught.data.lastCaughtUp, todayIn());
  list = (await call('GET', '/api/people/keep-in-touch')).data;
  assert.ok(!list.some((x: any) => x.id === p.id));

  const off = await call('PATCH', `/api/people/${p.id}`, {
    keepInTouchWeeks: 3,
  });
  assert.equal(off.status, 400, 'only the offered cadences');
});

test('people: rows from before names were split get first, last, and an area', async () => {
  const [old] = await db.insert(people).values({ name: 'Morgan Ellis Grant', kind: 'personal', firstName: '' }).returning();
  const [old2] = await db.insert(people).values({ name: 'Prince', kind: 'work', firstName: '' }).returning();
  await backfillPeople();
  const [a] = await db.select().from(people).where(eq(people.id, old.id));
  assert.equal(a.firstName, 'Morgan Ellis');
  assert.equal(a.lastName, 'Grant');
  assert.equal(a.area, 'personal');
  const [b] = await db.select().from(people).where(eq(people.id, old2.id));
  assert.equal(b.firstName, 'Prince');
  assert.equal(b.lastName, null);
  assert.equal(b.area, 'work');
});

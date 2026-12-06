import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';
process.env.APP_TZ = 'America/New_York';

const { app } = await import('../server/index.js');

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

test('calendar: birthdays show in a range when asked, with an age when the year is known', async () => {
  const pat = (await call('POST', '/api/people', { name: 'Pat Example', birthday: '1987-01-18' })).data;
  const sam = (await call('POST', '/api/people', { name: 'Sam Doe', birthday: '--12-20' })).data;
  const leap = (await call('POST', '/api/people', { name: 'Lee Leap', birthday: '2000-02-29' })).data;
  assert.ok(pat.id && sam.id && leap.id);

  // Not asked: no birthdays, so Today's schedule is unchanged.
  const plain = await call('GET', '/api/events?from=2026-12-15&to=2027-01-31');
  assert.equal(plain.data.events.filter((e: any) => e.source === 'birthday').length, 0);

  const r = await call('GET', '/api/events?from=2026-12-15&to=2027-01-31&birthdays=1');
  const b = r.data.events.filter((e: any) => e.source === 'birthday');
  const samB = b.find((e: any) => e.personId === sam.id);
  assert.equal(samB.start, '2026-12-20');
  assert.equal(samB.end, '2026-12-21');
  assert.equal(samB.allDay, true);
  assert.equal(samB.age, null);
  assert.equal(samB.title, 'Sam’s birthday');
  const patB = b.find((e: any) => e.personId === pat.id);
  assert.equal(patB.start, '2027-01-18');
  assert.equal(patB.title, 'Pat turns 40');
  assert.equal(patB.age, 40);

  // Feb 29 lands on Feb 28 outside leap years.
  const feb = await call('GET', '/api/events?from=2027-02-01&to=2027-03-01&birthdays=1');
  const leapB = feb.data.events.find((e: any) => e.personId === leap.id);
  assert.equal(leapB.start, '2027-02-28');
  assert.equal(leapB.title, 'Lee turns 27');
});

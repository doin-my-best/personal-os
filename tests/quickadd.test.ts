import assert from 'node:assert/strict';
import { test } from 'node:test';

const { parseQuick } = await import('../server/lib/quickadd.js');

// Sunday, December 6, 2026.
const today = '2026-12-06';
const areas = [
  { id: 'work', name: 'Work' },
  { id: 'family', name: 'Family' },
  { id: 'health', name: 'Health' },
];
const people = [
  { id: 'p1', name: 'Pat Smith' },
  { id: 'p2', name: 'Sam Lee' },
  { id: 'p3', name: 'Pat Jones' },
];
const q = (text: string) => parseQuick(text, { today, areas, people });

test('quick add: the example from the placeholder', () => {
  const r = q('Lunch with Pat Friday at noon #family');
  assert.equal(r.title, 'Lunch with Pat');
  assert.equal(r.date, '2026-12-11');
  assert.equal(r.startTime, '12:00');
  assert.equal(r.endTime, '13:00');
  assert.equal(r.area, 'family');
  assert.deepEqual(
    r.people.map((p) => p.id),
    ['p1'],
  );
  assert.deepEqual(r.found, { date: true, time: true, area: true, people: true });
});

test('quick add: relative days', () => {
  assert.equal(q('Dentist today').date, today);
  assert.equal(q('Dentist tomorrow').date, '2026-12-07');
  assert.equal(q('Call mom tmrw').date, '2026-12-07');
  assert.equal(q('Pick up cake day after tomorrow').date, '2026-12-08');
  assert.equal(q('Follow up in 3 days').date, '2026-12-09');
  assert.equal(q('Review in 2 weeks').date, '2026-12-20');
  assert.equal(q('Dinner tonight at 7').startTime, '19:00');
});

test('quick add: weekdays, this week and next', () => {
  assert.equal(q('Standup Tuesday').date, '2026-12-08');
  assert.equal(q('Standup on tue').date, '2026-12-08');
  // Sunday counts as today when it is Sunday.
  assert.equal(q('Brunch Sunday').date, today);
  // "next Tuesday" skips the one this week.
  assert.equal(q('Review next Tuesday').date, '2026-12-15');
  // From a Friday, "next Tuesday" is simply the coming one (it's already in next week).
  assert.equal(parseQuick('Review next Tuesday', { today: '2026-12-11' }).date, '2026-12-15');
  assert.equal(q('Standup Tuesday').title, 'Standup');
});

test('quick add: calendar dates', () => {
  assert.equal(q('Party Dec 12').date, '2026-12-12');
  assert.equal(q('Party December 12th').date, '2026-12-12');
  assert.equal(q('Party 12 Dec').date, '2026-12-12');
  assert.equal(q('Party 12/12').date, '2026-12-12');
  // A month and day already past rolls to next year.
  assert.equal(q('Taxes Apr 15').date, '2027-04-15');
  assert.equal(q('Taxes 4/15').date, '2027-04-15');
  assert.equal(q('Trip 2027-01-18').date, '2027-01-18');
  assert.equal(q('Trip 1/18/2027').date, '2027-01-18');
  assert.equal(q('Party Dec 12').title, 'Party');
  // Not a real date: left as text and no date found.
  assert.equal(q('Party Feb 30').found.date, false);
});

test('quick add: times and ranges', () => {
  assert.deepEqual([q('Call at 3').startTime, q('Call at 3').endTime], ['15:00', '16:00']);
  assert.equal(q('Gym at 9').startTime, '09:00');
  assert.equal(q('Call 3pm').startTime, '15:00');
  assert.equal(q('Call 3 pm').startTime, '15:00');
  assert.equal(q('Call 9:30am').startTime, '09:30');
  assert.equal(q('Call 15:00').startTime, '15:00');
  assert.equal(q('Coffee noon').startTime, '12:00');
  assert.deepEqual([q('Workshop from 2 to 3pm').startTime, q('Workshop from 2 to 3pm').endTime], ['14:00', '15:00']);
  assert.deepEqual([q('Workshop 2-3pm').startTime, q('Workshop 2-3pm').endTime], ['14:00', '15:00']);
  assert.deepEqual([q('Workshop 2pm-3:30pm').startTime, q('Workshop 2pm-3:30pm').endTime], ['14:00', '15:30']);
  assert.deepEqual([q('Brunch 11-1pm').startTime, q('Brunch 11-1pm').endTime], ['11:00', '13:00']);
  assert.deepEqual([q('Planning 9 to 10').startTime, q('Planning 9 to 10').endTime], ['09:00', '10:00']);
  assert.equal(q('Workshop from 2 to 3pm').title, 'Workshop');
  // A late start ends at the end of the day, not the next morning.
  assert.equal(q('Movie at 11:30pm').endTime, '23:59');
});

test('quick add: no time means all day, and numbers that are not times stay', () => {
  const r = q('Buy 2 tickets Friday');
  assert.equal(r.title, 'Buy 2 tickets');
  assert.equal(r.startTime, null);
  assert.equal(r.endTime, null);
  assert.equal(r.found.time, false);
  const plain = q('Think about the offsite');
  assert.equal(plain.title, 'Think about the offsite');
  assert.equal(plain.date, today);
  assert.deepEqual(plain.found, { date: false, time: false, area: false, people: false });
});

test('quick add: areas by tag', () => {
  assert.equal(q('Run #health').area, 'health');
  assert.equal(q('Run #Health').area, 'health');
  assert.equal(q('Review #wor').area, 'work');
  assert.equal(q('Review #work').title, 'Review');
  // An unknown tag stays in the title.
  const r = q('Review #budget');
  assert.equal(r.area, null);
  assert.equal(r.title, 'Review #budget');
});

test('quick add: people by full or first name', () => {
  assert.deepEqual(
    q('Coffee with Pat Jones tomorrow').people.map((p) => p.id),
    ['p3'],
  );
  assert.deepEqual(
    q('Coffee with Sam and Pat Smith').people.map((p) => p.id),
    ['p2', 'p1'],
  );
  assert.deepEqual(
    q('Coffee with Sam about the budget').people.map((p) => p.id),
    ['p2'],
  );
  assert.equal(q('Coffee with Sam about the budget').title, 'Coffee with Sam about the budget');
  assert.equal(q('Coffee with Morgan').people.length, 0);
  assert.equal(q('Coffee with Morgan').title, 'Coffee with Morgan');
});

test('task dates: plain words anywhere become the date, and the title keeps the rest', async () => {
  const { parseTaskWhen } = await import('../server/lib/quickadd.js');
  assert.deepEqual(parseTaskWhen('Call the bank friday', today), { title: 'Call the bank', date: '2026-12-11', time: null, flagged: false });
  assert.deepEqual(parseTaskWhen('Renew passport by dec 12', today), { title: 'Renew passport', date: '2026-12-12', time: null, flagged: false });
  assert.deepEqual(parseTaskWhen('Water plants in 3 days', today), { title: 'Water plants', date: '2026-12-09', time: null, flagged: false });
  assert.deepEqual(parseTaskWhen('next tuesday pay rent', today), { title: 'pay rent', date: '2026-12-15', time: null, flagged: false });
  assert.deepEqual(parseTaskWhen('Pick up cake tomorrow', today), { title: 'Pick up cake', date: '2026-12-07', time: null, flagged: false });
  // Short day names stay words in a task: sunscreen and sat-nav aren't dates.
  assert.deepEqual(parseTaskWhen('Buy sun screen', today), { title: 'Buy sun screen', date: null, time: null, flagged: false });
  assert.deepEqual(parseTaskWhen('Sat down with Sam', today), { title: 'Sat down with Sam', date: null, time: null, flagged: false });
  // A line that's only a date isn't a task title.
  assert.deepEqual(parseTaskWhen('tomorrow', today), { title: 'tomorrow', date: null, time: null, flagged: false });
});

test('task words: a time, a time with no day meaning today, and ! for priority', async () => {
  const { parseTaskWhen } = await import('../server/lib/quickadd.js');
  assert.deepEqual(parseTaskWhen('Call Pat friday at 3pm', today), { title: 'Call Pat', date: '2026-12-11', time: '15:00', flagged: false });
  assert.deepEqual(parseTaskWhen('Take meds at 9:30am', today), { title: 'Take meds', date: today, time: '09:30', flagged: false });
  assert.deepEqual(parseTaskWhen('Pay rent ! tomorrow', today), { title: 'Pay rent', date: '2026-12-07', time: null, flagged: true });
  assert.deepEqual(parseTaskWhen('Fix the sink !', today), { title: 'Fix the sink', date: null, time: null, flagged: true });
  assert.deepEqual(parseTaskWhen('Buy 2 tickets', today), { title: 'Buy 2 tickets', date: null, time: null, flagged: false });
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.APP_TZ = 'America/New_York';
const { eventsOnDay, startOfDay, clockIn } = await import('../server/lib/calendar.js');

const ics = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Google Inc//Google Calendar 70.9054//EN
X-WR-TIMEZONE:America/New_York
BEGIN:VTIMEZONE
TZID:America/New_York
BEGIN:DAYLIGHT
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
TZNAME:EDT
DTSTART:19700308T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
TZNAME:EST
DTSTART:19701101T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:standup@test
SUMMARY:Team standup
DTSTART;TZID=America/New_York:20260105T090000
DTEND;TZID=America/New_York:20260105T091500
RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR
EXDATE;TZID=America/New_York:20261204T090000
END:VEVENT
BEGIN:VEVENT
UID:standup@test
RECURRENCE-ID;TZID=America/New_York:20261207T090000
SUMMARY:Team standup (moved)
DTSTART;TZID=America/New_York:20261207T103000
DTEND;TZID=America/New_York:20261207T104500
END:VEVENT
BEGIN:VEVENT
UID:review@test
SUMMARY:Proposal review
LOCATION:North conference room
DTSTART:20261207T183000Z
DTEND:20261207T193000Z
END:VEVENT
BEGIN:VEVENT
UID:trip@test
SUMMARY:Site visit trip
DTSTART;VALUE=DATE:20261206
DTEND;VALUE=DATE:20261208
END:VEVENT
BEGIN:VEVENT
UID:cancelled@test
SUMMARY:Cancelled thing
STATUS:CANCELLED
DTSTART:20261207T150000Z
DTEND:20261207T160000Z
END:VEVENT
END:VCALENDAR`;

test('day boundaries follow the app time zone', () => {
  assert.equal(startOfDay('2026-12-07').toISOString(), '2026-12-07T05:00:00.000Z');
  assert.equal(startOfDay('2026-07-07').toISOString(), '2026-07-07T04:00:00.000Z');
  assert.equal(clockIn(new Date('2026-12-07T18:30:00Z')), '13:30');
});

test('a day shows repeats, moved occurrences, and all-day events, but not cancelled or deleted ones', () => {
  const mon = eventsOnDay(ics, 'c1', '2026-12-07');
  assert.deepEqual(
    mon.map((e) => [e.title, e.allDay ? e.start : clockIn(new Date(e.start)), e.allDay ? e.end : clockIn(new Date(e.end))]),
    [
      ['Site visit trip', '2026-12-06', '2026-12-08'],
      ['Team standup (moved)', '10:30', '10:45'],
      ['Proposal review', '13:30', '14:30'],
    ],
  );
  assert.equal(mon.find((e) => e.title === 'Proposal review')?.location, 'North conference room');
  // Friday Dec 4 was deleted from the series; Wednesday Dec 2 wasn't.
  assert.equal(eventsOnDay(ics, 'c1', '2026-12-04').length, 0);
  assert.deepEqual(eventsOnDay(ics, 'c1', '2026-12-02').map((e) => [e.title, clockIn(new Date(e.start))]), [['Team standup', '09:00']]);
  // Summer: still 9:00 local, across the daylight-saving change.
  assert.deepEqual(eventsOnDay(ics, 'c1', '2026-07-08').map((e) => clockIn(new Date(e.start))), ['09:00']);
  // The all-day trip ends before Dec 8.
  assert.ok(!eventsOnDay(ics, 'c1', '2026-12-08').some((e) => e.allDay));
});

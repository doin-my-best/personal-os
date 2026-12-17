import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

await import('../server/index.js');
const { db } = await import('../server/db/client.js');
const { events, tasks } = await import('../server/db/schema.js');
const { asOwner } = await import('../server/lib/accounts.js');
const { getSetting, setSetting } = await import('../server/lib/settings.js');
const { todayIn } = await import('../server/lib/dates.js');
const { instant } = await import('../server/lib/events.js');
const push = await import('../server/api/push.js');

/** Every notification that would have gone out, by title. Nothing leaves the machine. */
let outbox: { title: string; tag: string }[] = [];
push.setPushSenderForTests(async (_sub, body) => {
  const p = JSON.parse(body);
  outbox.push({ title: p.title, tag: p.tag });
});
await push.loadPushKeys();

const sub = { endpoint: 'https://push.example/1', keys: { p256dh: 'x', auth: 'y' }, device: 'iPhone, Safari', added: new Date().toISOString() };
let today = '';
/** A clean slate: one device, these preferences, and nothing sent yet. Checks run as if it were `at` (HH:MM today). */
async function fresh(prefs: Record<string, unknown> = {}) {
  outbox = [];
  await asOwner(async () => {
    today = todayIn();
    await db.delete(tasks);
    await db.delete(events);
    await setSetting('push:subs', [sub]);
    await setSetting('push:prefs', { events: 10, tasks: true, daybreak: null, recap: false, quiet: false, ...prefs });
    await setSetting('push:sent', {});
    await setSetting('plan', { tier: 'free', trialUsed: true });
  });
}
/** Runs a check at HH:MM today, looking back to `since` (HH:MM). */
const checkAt = (at: string, since: string) =>
  asOwner(async () => {
    await setSetting('push:last', instant(today, since).toISOString());
    return push.checkDue(instant(today, at));
  });

test('an event gets a heads-up its set number of minutes before, once', async () => {
  await fresh({ events: 10 });
  await asOwner(() => db.insert(events).values({ title: 'Site walk', date: today, startTime: '13:00' }));
  assert.equal((await checkAt('12:40', '12:30')).due, 0);
  assert.deepEqual((await checkAt('12:51', '12:45')).due, 1);
  assert.equal(outbox[0].title, 'Site walk');
  // The next minute's check doesn't send it again.
  assert.equal((await checkAt('12:52', '12:49')).due, 0);
  assert.equal(outbox.length, 1);
});

test('a task with a time is sent when its time comes; done tasks and untimed ones are not', async () => {
  await fresh();
  await asOwner(() =>
    db.insert(tasks).values([
      { title: 'Call the printer', dueDate: today, dueTime: '14:00' },
      { title: 'Already handled', dueDate: today, dueTime: '14:00', status: 'done' },
      { title: 'Sometime today', dueDate: today },
    ]),
  );
  await checkAt('14:01', '13:55');
  assert.deepEqual(outbox.map((o) => o.title), ['Call the printer']);
  // Turned off, nothing.
  await fresh({ tasks: false });
  await asOwner(() => db.insert(tasks).values({ title: 'Quiet one', dueDate: today, dueTime: '14:00' }));
  await checkAt('14:01', '13:55');
  assert.equal(outbox.length, 0);
});

test('the Daybreak nudge comes at its time', async () => {
  await fresh({ daybreak: '09:30' });
  await checkAt('09:31', '09:25');
  assert.deepEqual(outbox.map((o) => o.title), ['Good morning']);
});

test('the recap nudge follows the day and hour set in Settings › Recap', async () => {
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' }).format(new Date()));
  await fresh({ recap: true });
  await asOwner(async () => {
    await setSetting('recapDay', weekday);
    await setSetting('recapHour', 15);
  });
  // Not at the old fixed time of 6 PM.
  await checkAt('18:01', '17:55');
  assert.equal(outbox.length, 0);
  await checkAt('15:01', '14:55');
  assert.deepEqual(outbox.map((o) => o.tag), [`recap:${today}`]);
  // Another day of the week: nothing today.
  await fresh({ recap: true });
  await asOwner(() => setSetting('recapDay', (weekday + 3) % 7));
  await checkAt('15:01', '14:55');
  assert.equal(outbox.length, 0);
});

test('quiet hours hold things back, and they aren’t sent later in a pile', async () => {
  await fresh({ quiet: true, quietFrom: '12:00', quietTo: '13:00' });
  await asOwner(() => db.insert(tasks).values({ title: 'During quiet', dueDate: today, dueTime: '12:30' }));
  const r = await checkAt('12:31', '12:25');
  assert.equal(r.due, 1);
  assert.equal(r.sent, 0);
  assert.equal(outbox.length, 0);
  await checkAt('13:01', '12:55');
  assert.equal(outbox.length, 0);
  // It's marked as handled, so it won't arrive late.
  const sent = await asOwner(() => getSetting<Record<string, string>>('push:sent', {}));
  assert.ok(Object.keys(sent).some((k) => k.startsWith('task:')));
});

test('a device the phone has turned off is dropped; a brief failure keeps it', async () => {
  await fresh({ daybreak: '10:00' });
  const gone = { ...sub, endpoint: 'https://push.example/gone' };
  await asOwner(() => setSetting('push:subs', [sub, gone]));
  push.setPushSenderForTests(async (s) => {
    if (s.endpoint.endsWith('gone')) throw Object.assign(new Error('Gone'), { statusCode: 410 });
    throw Object.assign(new Error('Busy'), { statusCode: 503 });
  });
  await checkAt('10:01', '09:55');
  const left = await asOwner(() => getSetting<{ endpoint: string }[]>('push:subs', []));
  assert.deepEqual(left.map((s) => s.endpoint), [sub.endpoint]);
});

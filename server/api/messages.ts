import { and, eq, isNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { db } from '../db/client.js';
import { messages } from '../db/schema.js';
import { todayIn } from '../lib/dates.js';
import { catchUpMessages, listMessages } from '../lib/messages.js';
import { hourIn, lastReady, recapSchedule } from './recap.js';

export const messagesApi = new Hono();

const isId = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

/** Everything in the message center, newest first, after adding any messages that are due. */
messagesApi.get('/messages', async (c) => {
  const s = await recapSchedule();
  const today = todayIn();
  await catchUpMessages(db, lastReady(today, hourIn(), s.recapDay, s.recapHour), s.recapSeen, today);
  return c.json(await listMessages(db));
});

messagesApi.post('/messages/read-all', async (c) => {
  await db.update(messages).set({ readAt: new Date() }).where(isNull(messages.readAt));
  return c.json({ ok: true });
});

messagesApi.post('/messages/:id/read', async (c) => {
  const id = c.req.param('id');
  if (!isId(id)) return c.json({ error: 'We couldn’t find that message.' }, 404);
  await db
    .update(messages)
    .set({ readAt: new Date() })
    .where(and(eq(messages.id, id), isNull(messages.readAt)));
  return c.json({ ok: true });
});

messagesApi.delete('/messages/:id', async (c) => {
  const id = c.req.param('id');
  if (!isId(id)) return c.json({ error: 'We couldn’t find that message.' }, 404);
  // Kept out of sight rather than removed, so a one-time message can't arrive a second time.
  const gone = await db
    .update(messages)
    .set({ hiddenAt: new Date(), readAt: sql`coalesce(${messages.readAt}, now())` })
    .where(and(eq(messages.id, id), isNull(messages.hiddenAt)))
    .returning({ id: messages.id });
  if (!gone.length) return c.json({ error: 'We couldn’t find that message.' }, 404);
  return c.json({ ok: true });
});

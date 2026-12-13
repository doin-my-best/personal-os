import { and, desc, isNull, sql } from 'drizzle-orm';
import type { db as Db } from '../db/client.js';
import { messages } from '../db/schema.js';
import { addDays, todayIn } from './dates.js';
import { getSetting, setSetting } from './settings.js';

export type MessageKind = 'recap' | 'welcome' | 'unlock' | 'news';
export type NewMessage = { kind: MessageKind; title: string; body?: string | null; link?: string | null; key?: string | null; read?: boolean };

/**
 * Leave a message in the message center. With a `key`, it's one-time: sending the same key again does nothing,
 * so anything (a recap, an unlock) can call this freely. Returns true when a new message was added.
 */
export async function notify(db: typeof Db, m: NewMessage) {
  const rows = await db
    .insert(messages)
    .values({ kind: m.kind, title: m.title, body: m.body ?? null, link: m.link ?? null, key: m.key ?? null, readAt: m.read ? new Date() : null })
    .onConflictDoNothing({ target: messages.key })
    .returning({ id: messages.id });
  return rows.length > 0;
}

/** The key for a week's recap message, named by the week's first day. */
export const recapKey = (weekEnd: string) => `recap:${addDays(weekEnd, -6)}`;

/**
 * Messages that come from the calendar rather than from anything you did: a welcome the first time, and a
 * note each week once the recap arrives. No timers: this runs when messages are asked for. Recaps only count
 * weeks that began on or after the first day the message center ran, so a new account doesn't hear about a
 * week from before it began.
 */
export async function catchUpMessages(db: typeof Db, ready: string, recapSeen: string | null, today = todayIn()) {
  let since = await getSetting<string | null>('messagesSince', null);
  if (!since) {
    since = today;
    await setSetting('messagesSince', since);
  }
  await notify(db, {
    kind: 'welcome',
    key: 'welcome',
    title: 'Welcome in',
    body: 'Glad you’re here. Take the quick tour any time to see where everything lives.',
    link: '/tour',
  });
  // Only whole weeks that began on or after that first day: a week that started before the account did isn't theirs.
  if (addDays(ready, -6) >= since) {
    await notify(db, {
      kind: 'recap',
      key: recapKey(ready),
      title: 'Your recap is ready',
      body: 'Take a minute to look back at everything you got done this week.',
      link: `/recap?week=${ready}`,
      read: recapSeen === ready,
    });
  }
}

export async function listMessages(db: typeof Db) {
  const rows = await db.select().from(messages).where(isNull(messages.hiddenAt)).orderBy(desc(messages.createdAt), desc(messages.id));
  return {
    messages: rows.map(({ hiddenAt: _hidden, ...m }) => ({ ...m, createdAt: m.createdAt.toISOString(), readAt: m.readAt?.toISOString() ?? null })),
    unread: rows.filter((m) => !m.readAt).length,
  };
}

/** Seeing a week's recap counts as reading its message. */
export async function markRecapRead(db: typeof Db, weekEnd: string) {
  await db.update(messages).set({ readAt: new Date() }).where(sql`${messages.key} = ${recapKey(weekEnd)} and ${messages.readAt} is null`);
}


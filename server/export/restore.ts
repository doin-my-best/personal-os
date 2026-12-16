import { getTableColumns, notInArray } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { db } from '../db/client.js';
import {
  areas,
  counters,
  days,
  eventPeople,
  events,
  habitLogs,
  habits,
  links,
  listItems,
  lists,
  meetingPeople,
  messages,
  notes,
  people,
  settings,
  tasks,
} from '../db/schema.js';

/*
 * Import: puts an account back exactly as a full backup (the .json from Settings › Data › Export) left it.
 * It replaces what's here, all in one go: if anything in the file doesn't fit, nothing changes.
 *
 * Some settings never come from a file: sign-in and backup plumbing, the plan and billing (a file can't buy
 * Doin' More), notifications (they belong to this device's subscription), and what you've earned.
 */
const NEVER = [
  'ownerId',
  'captureToken',
  'vaultDirty',
  'vaultLastSync',
  'vaultLastError',
  'tz',
  'billing',
  'billing:customerKey',
  'billing:events',
  'plan',
  'push:last',
  'push:prefs',
  'push:sent',
  'push:subs',
  'push:tick',
  'push:vapid',
  'collection',
  'seeded',
  'startupTidy',
  'backup:email',
];

/** In the order rows can go in: anything a row points at goes in first. */
const ORDER: [string, PgTable][] = [
  ['areas', areas],
  ['people', people],
  ['tasks', tasks],
  ['notes', notes],
  ['events', events],
  ['eventPeople', eventPeople],
  ['notePeople', meetingPeople],
  ['links', links],
  ['lists', lists],
  ['listItems', listItems],
  ['habits', habits],
  ['habitLogs', habitLogs],
  ['days', days],
  ['messages', messages],
];

export class RestoreError extends Error {}

/** A row from the file, made ready for its table: only columns the table has, dates as dates. */
function rowFor(table: PgTable, raw: unknown) {
  if (!raw || typeof raw !== 'object') throw new RestoreError('Part of that file isn’t a backup row.');
  const cols = getTableColumns(table);
  const out: Record<string, unknown> = {};
  for (const [key, col] of Object.entries(cols)) {
    if (!(key in (raw as object))) continue;
    let v = (raw as Record<string, unknown>)[key];
    if (v != null && col.columnType === 'PgTimestamp' && typeof v === 'string') v = new Date(v);
    out[key] = v;
  }
  return out;
}

export async function restoreAll(file: unknown) {
  const f = file as Record<string, unknown> | null;
  if (!f || f.app !== 'Doin’ My Best' || f.version !== 1) throw new RestoreError('That doesn’t look like a Doin’ My Best backup (.json from Export).');
  for (const [key] of ORDER) if (f[key] !== undefined && !Array.isArray(f[key])) throw new RestoreError(`The “${key}” part of that file is damaged.`);
  const prefs = (f.settings && typeof f.settings === 'object' ? f.settings : {}) as Record<string, unknown>;

  let count = 0;
  await db.transaction(async (tx) => {
    // Clear what's here (children first), keeping the plumbing.
    for (const [, t] of [...ORDER].reverse()) await tx.delete(t);
    await tx.delete(counters);
    await tx.delete(settings).where(notInArray(settings.key, NEVER));
    for (const [key, t] of ORDER) {
      let rows = ((f[key] as unknown[]) ?? []).map((r) => rowFor(t, r));
      // Tasks before their sub-tasks.
      if (key === 'tasks') rows = [...rows.filter((r) => !r.parentId), ...rows.filter((r) => !!r.parentId)];
      // In batches, so a big backup doesn't make one enormous statement.
      for (let i = 0; i < rows.length; i += 200) {
        const batch = rows.slice(i, i + 200);
        if (batch.length) await tx.insert(t).values(batch as never);
      }
      count += rows.length;
    }
    const keep = Object.entries(prefs).filter(([k]) => !NEVER.includes(k));
    for (const [key, value] of keep) await tx.insert(settings).values({ key, value } as never);
  });
  return { rows: count };
}

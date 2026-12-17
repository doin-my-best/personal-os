import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const STATUSES = ['open', 'waiting', 'someday', 'done', 'dropped'] as const;
export type Status = (typeof STATUSES)[number];

export const statusEnum = pgEnum('item_status', STATUSES);

const stamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

/**
 * Areas of life you define (Work, Home, ...): each has a task list and notes. The id is a slug made
 * from the first name and never changes. `numbered` areas give their top-level tasks A-numbers.
 */
export const areas = pgTable('areas', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  icon: text('icon').notNull().default('folder'),
  color: text('color').notNull().default('#6B7280'),
  sort: integer('sort').notNull().default(0),
  numbered: boolean('numbered').notNull().default(false),
  ...stamps,
});
export type AreaRow = typeof areas.$inferSelect;

/**
 * Everything is a task. A task can have sub-tasks (one level, via parentId).
 * Top-level tasks in a numbered area get an A-number (A + two-digit year + four-digit count); sub-tasks don't.
 * A top-level task with no area is in the Inbox. Sub-tasks take their area from their parent.
 */
export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: text('number').unique(),
    title: text('title').notNull(),
    parentId: uuid('parent_id').references((): AnyPgColumn => tasks.id, { onDelete: 'cascade' }),
    area: text('area').references(() => areas.id, { onDelete: 'set null' }),
    status: statusEnum('status').notNull().default('open'),
    dueDate: date('due_date', { mode: 'string' }),
    /** Optional: the day to start working on it. From here until the due date it shows on Today each day. */
    startDate: date('start_date', { mode: 'string' }),
    /** An optional time of day, HH:MM, for a task that happens at a set time. */
    dueTime: text('due_time'),
    flagged: boolean('flagged').notNull().default(false),
    recurrence: text('recurrence'),
    body: text('body').notNull().default(''),
    sort: integer('sort').notNull().default(0),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    /** One of your own status labels (Settings › Organize › Tasks), by its id; none until you use them. */
    stage: text('stage'),
    ...stamps,
  },
  (t) => [index('tasks_status_due').on(t.status, t.dueDate), index('tasks_parent').on(t.parentId)],
);

export const counters = pgTable('counters', {
  key: text('key').primaryKey(),
  value: integer('value').notNull(),
});

/** kind: note | meeting | daily. Meetings carry a date and times; daily notes are one per date. */
export const notes = pgTable(
  'notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').notNull().default('note'),
    title: text('title').notNull().default(''),
    body: text('body').notNull().default(''),
    date: date('date', { mode: 'string' }),
    startTime: text('start_time'),
    endTime: text('end_time'),
    taskId: uuid('task_id').references(() => tasks.id, { onDelete: 'set null' }),
    area: text('area').references(() => areas.id, { onDelete: 'set null' }),
    ...stamps,
  },
  (t) => [
    index('notes_kind_date').on(t.kind, t.date),
    uniqueIndex('notes_daily_date').on(t.date).where(sql`kind = 'daily'`),
  ],
);

/**
 * People. `name` is the display name, always "First Last", kept in step with first and last name by the API so
 * events, mentions, search, and birthdays can keep reading it. Each person belongs to one area. The optional
 * details (email, phone, address, and so on) live in `fields`; which ones show is set per area in Settings.
 * `kind` is from before areas and is no longer used.
 */
export const people = pgTable('people', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  firstName: text('first_name').notNull().default(''),
  lastName: text('last_name'),
  area: text('area').references(() => areas.id, { onDelete: 'set null' }),
  kind: text('kind').notNull().default('work'),
  body: text('body').notNull().default(''),
  /** YYYY-MM-DD, or --MM-DD when the year isn't known (the ISO 8601 form for a date without a year). */
  birthday: text('birthday'),
  title: text('title'),
  /** Shown as "Organization". */
  company: text('company'),
  fields: jsonb('fields').$type<PersonFields>().notNull().default({}),
  /** Keep in touch: a gentle nudge after this many weeks without catching up. Null is off. */
  keepInTouchWeeks: integer('keep_in_touch_weeks'),
  /** YYYY-MM-DD of the last "We caught up" tap. */
  lastCaughtUp: text('last_caught_up'),
  ...stamps,
});

export type PersonFields = {
  email?: string;
  phone?: string;
  address?: string;
  nickname?: string;
  pronouns?: string;
  howMet?: string;
  website?: string;
  partner?: string;
  kids?: string;
  /** Important dates, like an anniversary. */
  dates?: { label: string; date: string }[];
};

export const meetingPeople = pgTable(
  'meeting_people',
  {
    noteId: uuid('note_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.noteId, t.personId] })],
);

/**
 * Your own calendar. A timed event has start and end clock times ("13:30"); an all-day one has neither.
 * endDate is set only when an event spans more than one day. recurrence uses the same rules as
 * repeating actions, plus yearly. The event's notes live in its own body, as an outline.
 */
export const events = pgTable(
  'events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: text('title').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }),
    startTime: text('start_time'),
    endTime: text('end_time'),
    location: text('location'),
    area: text('area').references(() => areas.id, { onDelete: 'set null' }),
    recurrence: text('recurrence'),
    /** Last date a repeating event can occur on, inclusive. */
    until: date('until', { mode: 'string' }),
    body: text('body').notNull().default(''),
    ...stamps,
  },
  (t) => [index('events_date').on(t.date)],
);
export type EventRow = typeof events.$inferSelect;

export const eventPeople = pgTable(
  'event_people',
  {
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.personId] })],
);

/** [[wikilinks]] found in a note's body, resolved to tasks, people, or notes. */
export const links = pgTable(
  'links',
  {
    fromId: uuid('from_id').notNull(),
    toType: text('to_type').notNull(),
    toId: uuid('to_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.fromId, t.toType, t.toId] }), index('links_to').on(t.toId)],
);

/** section: hobbies | home | gifts. Gift lists belong to a person. */
export const lists = pgTable('lists', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  section: text('section').notNull(),
  personId: uuid('person_id').references(() => people.id, { onDelete: 'cascade' }),
  sort: integer('sort').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const listItems = pgTable(
  'list_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    listId: uuid('list_id')
      .notNull()
      .references(() => lists.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    done: boolean('done').notNull().default(false),
    sort: integer('sort').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    doneAt: timestamp('done_at', { withTimezone: true }),
  },
  (t) => [index('list_items_list').on(t.listId)],
);

/**
 * kind: check (once a day) | count (reach a target, like 8 glasses of water, with a unit label).
 * days: which weekdays it applies to, as bits with Sunday = 1, Monday = 2, ... Saturday = 64 (127 = every day).
 */
export const habits = pgTable('habits', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  kind: text('kind').notNull().default('check'),
  target: integer('target').notNull().default(1),
  unit: text('unit').notNull().default(''),
  days: integer('days').notNull().default(127),
  area: text('area').references(() => areas.id, { onDelete: 'set null' }),
  note: text('note').notNull().default(''),
  sort: integer('sort').notNull().default(0),
  archived: boolean('archived').notNull().default(false),
});

export const habitLogs = pgTable(
  'habit_logs',
  {
    habitId: uuid('habit_id')
      .notNull()
      .references(() => habits.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    value: integer('value').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.habitId, t.date] })],
);

/**
 * Everyone with an account. Shared across the app (in the public schema), like the sign-in tables below.
 * Each person's own data (tasks, notes, settings, and the rest) lives in their own Postgres schema,
 * named in `schema`, so one person's data can never turn up in another's.
 */
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').unique(),
  schema: text('schema').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export type UserRow = typeof users.$inferSelect;

export const credentials = pgTable('credentials', {
  id: text('id').primaryKey(),
  userId: uuid('user_id'),
  publicKey: text('public_key').notNull(),
  counter: integer('counter').notNull().default(0),
  transports: text('transports'),
  label: text('label'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: uuid('user_id'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  /** The browser it signed in from, to name the device in Settings › Devices. */
  userAgent: text('user_agent'),
  /** When it was last used, updated at most every few minutes. */
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
});

/** A one-time sign-in code sent by email: only its hash is kept, it expires in 10 minutes, and wrong guesses are counted. */
export const emailCodes = pgTable('email_codes', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull(),
  codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const challenges = pgTable('challenges', {
  id: text('id').primaryKey(),
  challenge: text('challenge').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
});

/** A day closed with "That'll do": when, how many actions got done, and an optional line on what went well. */
export const days = pgTable('days', {
  date: date('date', { mode: 'string' }).primaryKey(),
  closedAt: timestamp('closed_at', { withTimezone: true }).notNull().defaultNow(),
  wentWell: text('went_well').notNull().default(''),
  doneCount: integer('done_count').notNull().default(0),
});

/**
 * The message center: notes from the app to you, like "Your recap is ready". A `key` keeps one-time
 * messages one-time (welcome, one recap per week, one per unlock), even after they're deleted.
 */
export const messages = pgTable('messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  body: text('body'),
  link: text('link'),
  key: text('key').unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  readAt: timestamp('read_at', { withTimezone: true }),
  /** Deleted, but kept so a one-time message (by key) can't come back. */
  hiddenAt: timestamp('hidden_at', { withTimezone: true }),
});

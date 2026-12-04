import { sql } from 'drizzle-orm';
import {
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

export const AREAS = ['work', 'home', 'family', 'health', 'personal'] as const;
export type Area = (typeof AREAS)[number];

export const STATUSES = ['open', 'waiting', 'someday', 'done', 'dropped'] as const;
export type Status = (typeof STATUSES)[number];

export const areaEnum = pgEnum('area', AREAS);
export const statusEnum = pgEnum('item_status', STATUSES);

const stamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

/** Work projects get an A-number (A + two-digit year + four-digit count). Other areas never do. */
export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: text('number').unique(),
    title: text('title').notNull(),
    area: areaEnum('area').notNull().default('work'),
    status: statusEnum('status').notNull().default('open'),
    dueDate: date('due_date', { mode: 'string' }),
    flagged: boolean('flagged').notNull().default(false),
    body: text('body').notNull().default(''),
    sort: integer('sort').notNull().default(0),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    ...stamps,
  },
  (t) => [index('projects_status_due').on(t.status, t.dueDate)],
);

/** A task with no area and no project is in the Inbox. */
export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: text('title').notNull(),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    area: areaEnum('area'),
    status: statusEnum('status').notNull().default('open'),
    dueDate: date('due_date', { mode: 'string' }),
    flagged: boolean('flagged').notNull().default(false),
    recurrence: text('recurrence'),
    body: text('body').notNull().default(''),
    sort: integer('sort').notNull().default(0),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    ...stamps,
  },
  (t) => [index('tasks_status_due').on(t.status, t.dueDate), index('tasks_project').on(t.projectId)],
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
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    area: areaEnum('area'),
    ...stamps,
  },
  (t) => [
    index('notes_kind_date').on(t.kind, t.date),
    uniqueIndex('notes_daily_date').on(t.date).where(sql`kind = 'daily'`),
  ],
);

export const people = pgTable('people', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  kind: text('kind').notNull().default('work'),
  body: text('body').notNull().default(''),
  ...stamps,
});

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

/** [[wikilinks]] found in a note's body, resolved to projects, people, or notes. */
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

/** kind: check (done or not) | count (reach a target, like 8 glasses of water). */
export const habits = pgTable('habits', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  kind: text('kind').notNull().default('check'),
  target: integer('target').notNull().default(1),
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

export const credentials = pgTable('credentials', {
  id: text('id').primaryKey(),
  publicKey: text('public_key').notNull(),
  counter: integer('counter').notNull().default(0),
  transports: text('transports'),
  label: text('label'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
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

import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Accounts, kept apart at the database level.
 *
 * Each person's data lives in their own Postgres schema (u_<short id>), with the same tables as everyone
 * else's. The sign-in tables (users, credentials, sessions, challenges) are shared, in `public`.
 * A request runs on a connection whose search_path is that person's schema, then `public`, so the app's
 * queries, written without any "whose is this?" filter, can only ever see that one person's rows.
 * `public` holds no one's data, so a query made outside a person's context fails loudly instead of
 * quietly reading someone else's.
 *
 * Migrations are drizzle-kit's SQL files, applied by the runner below: statements about the shared
 * tables run once in `public`; everything else runs in every person's schema.
 */

export const SHARED_TABLES = ['users', 'credentials', 'sessions', 'challenges', 'email_codes'] as const;
const SHARED = new RegExp(`"(?:${SHARED_TABLES.join('|')})"`);

/** One SQL connection: a query runner the migration code can use on Postgres and PGlite alike. */
export type Exec = (text: string) => Promise<{ rows: Record<string, unknown>[] }>;

export type Tenant = { userId: string; schema: string };

type Store = Tenant & { db: unknown };
const als = new AsyncLocalStorage<Store>();

/** The person this request (or background job) is working for, if any. */
export const currentTenant = (): Tenant | null => {
  const s = als.getStore();
  return s ? { userId: s.userId, schema: s.schema } : null;
};
export const tenantDb = () => als.getStore()?.db;

/** A schema name is only ever one the app made, but it's still checked before it goes into SQL. */
export const safeSchema = (s: string) => {
  if (!/^u_[a-z0-9]{6,32}$/.test(s)) throw new Error('Bad schema name');
  return s;
};

/**
 * How to borrow a connection for one person: `open` gives a drizzle instance on a connection already
 * pointed at their schema, and a `close` to hand it back. Set up once by the database client.
 */
type Opener = (schema: string) => Promise<{ db: unknown; close: () => Promise<void> }>;
let opener: Opener | null = null;
export const setOpener = (o: Opener) => {
  opener = o;
};

/** Runs `fn` as this person. Nested calls for the same person reuse the connection they already have. */
export async function withTenant<T>(t: Tenant, fn: () => Promise<T>): Promise<T> {
  const cur = als.getStore();
  if (cur && cur.schema === t.schema) return fn();
  if (!opener) throw new Error('Database not ready');
  const { db, close } = await opener(safeSchema(t.schema));
  try {
    return await als.run({ ...t, db }, fn);
  } finally {
    await close();
  }
}

/* ---------- migrations ---------- */

type Journal = { entries: { tag: string }[] };

function readMigrations(folder: string) {
  const journal = JSON.parse(readFileSync(path.join(folder, 'meta', '_journal.json'), 'utf8')) as Journal;
  return journal.entries.map(({ tag }) => {
    const statements = readFileSync(path.join(folder, `${tag}.sql`), 'utf8')
      .split('--> statement-breakpoint')
      .map((x) => x.trim())
      .filter(Boolean);
    return {
      tag,
      shared: statements.filter((x) => SHARED.test(x)),
      personal: statements.filter((x) => !SHARED.test(x)),
    };
  });
}

/** A person's statements, with drizzle's "public". prefixes (on enum types and foreign keys) pointed at their schema. */
const forSchema = (statement: string, schema: string) => statement.replaceAll('"public".', `"${schema}".`);

const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;

async function applied(exec: Exec, scope: string) {
  const { rows } = await exec(`select tag from public.__dmb_migrations where scope = ${quote(scope)}`);
  return new Set(rows.map((r) => String(r.tag)));
}

async function record(exec: Exec, scope: string, tag: string) {
  await exec(`insert into public.__dmb_migrations (scope, tag) values (${quote(scope)}, ${quote(tag)}) on conflict do nothing`);
}

/** Brings one person's schema up to date (creating it if it's new). */
export async function migrateSchema(exec: Exec, folder: string, schema: string) {
  safeSchema(schema);
  const all = readMigrations(folder);
  await exec(`create schema if not exists "${schema}"`);
  const done = await applied(exec, schema);
  for (const m of all) {
    if (done.has(m.tag)) continue;
    await exec('begin');
    try {
      await exec(`set local search_path to "${schema}", public`);
      for (const st of m.personal) await exec(forSchema(st, schema));
      await record(exec, schema, m.tag);
      await exec('commit');
    } catch (e) {
      await exec('rollback');
      throw new Error(`Migration ${m.tag} failed for ${schema}: ${(e as Error).message}`);
    }
  }
}

/**
 * Runs at startup. Brings the shared tables up to date, moves an older single-person install's data out
 * of `public` into its owner's own schema (a one-time move), then brings every person's schema up to date.
 */
export async function migrateAll(exec: Exec, folder: string) {
  const all = readMigrations(folder);
  await exec('create table if not exists public.__dmb_migrations (scope text not null, tag text not null, primary key (scope, tag))');

  // An install from before accounts: drizzle's own record says which files already ran. Those count as done
  // for the shared tables and for the owner's data, which is about to move into the owner's schema.
  const legacy = await exec(`select to_regclass('drizzle.__drizzle_migrations') as t, to_regclass('public.tasks') as tasks`);
  const isLegacy = !!legacy.rows[0]?.t && !!legacy.rows[0]?.tasks;
  let legacyDone: string[] = [];
  if (isLegacy) {
    const { rows } = await exec('select count(*)::int as n from drizzle.__drizzle_migrations');
    const n = Number(rows[0]?.n ?? 0);
    legacyDone = all.slice(0, n).map((m) => m.tag);
    for (const tag of legacyDone) await record(exec, 'public', tag);
  }

  // Shared tables.
  const sharedDone = await applied(exec, 'public');
  for (const m of all) {
    if (sharedDone.has(m.tag)) continue;
    await exec('begin');
    try {
      await exec('set local search_path to public');
      for (const st of m.shared) await exec(st);
      await record(exec, 'public', m.tag);
      await exec('commit');
    } catch (e) {
      await exec('rollback');
      throw new Error(`Migration ${m.tag} failed for shared tables: ${(e as Error).message}`);
    }
  }

  if (isLegacy) await adoptOwner(exec, legacyDone);

  // A brand-new install gets its owner straight away, so sign-in with the setup code works as before.
  const { rows: anyUser } = await exec('select id from public.users limit 1');
  if (!anyUser.length) await createUser(exec, folder, null);

  const { rows: people } = await exec('select schema from public.users order by created_at');
  for (const p of people) await migrateSchema(exec, folder, String(p.schema));
}

/** A short random name for a person's schema. */
export const newSchemaName = () => `u_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

/** Makes a person: their row in `users`, and their own schema with every table. Returns their id and schema. */
export async function createUser(exec: Exec, folder: string, email: string | null): Promise<Tenant> {
  const schema = newSchemaName();
  const { rows } = await exec(
    `insert into public.users (email, schema) values (${email ? quote(email) : 'null'}, ${quote(schema)}) returning id`,
  );
  await migrateSchema(exec, folder, schema);
  return { userId: String(rows[0].id), schema };
}

/** The one-time move: the owner's tables and types go from `public` into their own schema, untouched. */
async function adoptOwner(exec: Exec, doneTags: string[]) {
  const schema = newSchemaName();
  await exec('begin');
  try {
    const { rows: u } = await exec(`insert into public.users (schema) values (${quote(schema)}) returning id`);
    const userId = String(u[0].id);
    await exec(`create schema "${schema}"`);
    const keep = [...SHARED_TABLES, '__dmb_migrations'].map(quote).join(',');
    const { rows: tables } = await exec(
      `select tablename from pg_tables where schemaname = 'public' and tablename not in (${keep})`,
    );
    for (const t of tables) await exec(`alter table public."${t.tablename}" set schema "${schema}"`);
    const { rows: types } = await exec(
      `select t.typname from pg_type t join pg_namespace n on n.oid = t.typnamespace where n.nspname = 'public' and t.typtype = 'e'`,
    );
    for (const t of types) await exec(`alter type public."${t.typname}" set schema "${schema}"`);
    // Sequences owned by moved tables move with them; any loose ones go too.
    const { rows: seqs } = await exec(`select sequencename from pg_sequences where schemaname = 'public'`);
    for (const sq of seqs) await exec(`alter sequence public."${sq.sequencename}" set schema "${schema}"`);
    await exec(`update public.credentials set user_id = ${quote(userId)} where user_id is null`);
    await exec(`update public.sessions set user_id = ${quote(userId)} where user_id is null`);
    for (const tag of doneTags) await record(exec, schema, tag);
    await exec('commit');
    console.log(`Accounts: moved the owner's data into ${schema}.`);
  } catch (e) {
    await exec('rollback');
    throw e;
  }
}

/** Removes a person's schema and everything in it. Used only when they delete their account. */
export async function dropSchema(exec: Exec, schema: string) {
  safeSchema(schema);
  await exec(`drop schema "${schema}" cascade`);
  await exec(`delete from public.__dmb_migrations where scope = ${quote(schema)}`);
}

import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'drizzle-orm';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Accounts, kept apart at the database level.
 *
 * Each person's data lives in their own Postgres schema, with the same tables as everyone else's. The
 * owner (the first account, from before accounts existed) keeps theirs in `public`, right where it always
 * was; everyone else gets u_<short id>. The sign-in tables (users, credentials, sessions, challenges,
 * email_codes) are shared, also in `public`, and are only ever read through their own connection.
 * A person's request runs on a connection whose search_path is just their schema, so the app's queries,
 * written without any "whose is this?" filter, can only see that one person's rows. A table missing from
 * someone's schema is an error, never a quiet look at the owner's.
 *
 * Migrations are drizzle-kit's SQL files, applied by the runner below: statements about the shared
 * tables run once in `public`; everything else runs in every person's schema.
 */

export const SHARED_TABLES = ['users', 'credentials', 'sessions', 'challenges', 'email_codes'] as const;
const SHARED = new RegExp(`"(?:${SHARED_TABLES.join('|')})"`);

/** One SQL connection: a query runner the migration code can use on Postgres and PGlite alike. */
export type Exec = (text: string) => Promise<{ rows: Record<string, unknown>[] }>;

export type Tenant = { userId: string; schema: string };

type Store = Tenant & { db: unknown; tz: string | null; turn: { over: boolean } };
const als = new AsyncLocalStorage<Store>();

/** The person this request (or background job) is working for, if any. */
export const currentTenant = (): Tenant | null => {
  const s = als.getStore();
  return s ? { userId: s.userId, schema: s.schema } : null;
};
export const tenantDb = () => als.getStore()?.db;

/* ---------- the guard: no quiet fallback to the owner's data inside someone else's request ---------- */

/**
 * Every web request runs inside one of these. `who` is filled in once the request knows who's signed in.
 * Code that reaches for the database outside any person's turn (`db` with no tenant) falls back to `public`,
 * which is the owner's data. That's right for startup and background work, and for the owner's own requests,
 * but inside anyone else's request (or a signed-out one) it would be a leak, so it throws instead.
 */
type Req = { who: Tenant | null; ownerSchema: boolean };
const reqAls = new AsyncLocalStorage<Req>();

/** Wraps one web request. */
export const inRequest = <T>(fn: () => Promise<T>) => reqAls.run({ who: null, ownerSchema: false }, fn);

/** Records who this request is for, once they're known. */
export function markRequestFor(t: Tenant) {
  const r = reqAls.getStore();
  if (r) {
    r.who = t;
    r.ownerSchema = t.schema === 'public';
  }
}

/**
 * Called when a query has no person's connection to use. Outside a web request (startup, timers, jobs that
 * didn't pick a person) the owner's `public` is the long-standing default. Inside a request it's allowed
 * only when the owner is the one signed in.
 */
export function assertOwnerFallbackOk() {
  const r = reqAls.getStore();
  if (!r || r.ownerSchema) return;
  throw new Error('No account is set for this query, so it was stopped rather than reading the owner’s data.');
}

/** The current person's time zone, if they've set one (loaded once when their turn starts). */
export const currentTz = (): string | null => als.getStore()?.tz ?? null;

/** True for a time zone name this server knows (like America/New_York). */
export function isTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Reads the person's saved time zone with the connection just opened for them. */
async function loadTz(db: unknown): Promise<string | null> {
  try {
    const res = (await (db as { execute: (q: unknown) => Promise<unknown> }).execute(
      sql`select value from settings where key = 'tz' limit 1`,
    )) as { rows?: { value: unknown }[] } | { value: unknown }[];
    const rows = Array.isArray(res) ? res : (res.rows ?? []);
    const v = rows[0]?.value;
    return isTimeZone(v) ? v : null;
  } catch {
    return null;
  }
}

/** A schema name is only ever one the app made, but it's still checked before it goes into SQL. */
export const safeSchema = (s: string) => {
  if (s !== 'public' && !/^u_[a-z0-9]{6,32}$/.test(s)) throw new Error('Bad schema name');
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
  // A turn that's already over (a timer set during it, running later) gets a fresh connection of its own.
  if (cur && cur.schema === t.schema && !cur.turn.over) return fn();
  if (!opener) throw new Error('Database not ready');
  const { db, close } = await opener(safeSchema(t.schema));
  const turn = { over: false };
  try {
    const tz = await loadTz(db);
    // Work that runs on after this turn ends (a timer, an unawaited promise) keeps this person, with a
    // connection that's been handed back: it fails rather than falling back to someone else's data.
    return await als.run({ ...t, db: guardAfterClose(db, t, turn), tz, turn }, fn);
  } finally {
    turn.over = true;
    await close();
  }
}

/**
 * Wraps a person's connection so it refuses to be used once their turn is over. Without this, a late
 * query would go out on a connection that may already be serving someone else.
 */
function guardAfterClose(db: unknown, t: Tenant, turn: { over: boolean }) {
  const target = db as object;
  return new Proxy(target, {
    get(obj, prop) {
      if (turn.over) throw new Error(`A query for ${t.schema} ran after its request ended.`);
      const v = Reflect.get(obj, prop, obj);
      return typeof v === 'function' ? v.bind(obj) : v;
    },
  });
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
const forSchema = (statement: string, schema: string) => (schema === 'public' ? statement : statement.replaceAll('"public".', `"${schema}".`));

/**
 * Replit can apply a schema change to the production database itself when it publishes, before the app
 * starts. So for the shared tables and the owner's (both in `public`), a statement whose work is already
 * done (a table, column, or constraint that exists) is skipped rather than treated as a failure.
 */
const ALREADY = new Set(['42P07', '42701', '42710', '42P06', '42704']);
async function tolerant(exec: Exec, statement: string) {
  await exec('savepoint s');
  try {
    await exec(statement);
    await exec('release savepoint s');
  } catch (e) {
    await exec('rollback to savepoint s');
    const code = (e as { code?: string }).code;
    if (!code || !ALREADY.has(code)) throw e;
  }
}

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
  if (schema !== 'public') await exec(`create schema if not exists "${schema}"`);
  const done = await applied(exec, schema);
  for (const m of all) {
    if (done.has(m.tag)) continue;
    await exec('begin');
    try {
      await exec(`set local search_path to "${schema}"`);
      for (const st of m.personal) {
        if (schema === 'public') await tolerant(exec, st);
        else await exec(forSchema(st, schema));
      }
      await record(exec, schema, m.tag);
      await exec('commit');
    } catch (e) {
      await exec('rollback');
      throw new Error(`Migration ${m.tag} failed for ${schema}: ${(e as Error).message}`);
    }
  }
}

/**
 * Runs at startup. Brings the shared tables up to date, makes sure the owner has an account (their data
 * stays in `public`), then brings every person's schema up to date.
 */
export async function migrateAll(exec: Exec, folder: string) {
  const all = readMigrations(folder);
  await exec('create table if not exists public.__dmb_migrations (scope text not null, tag text not null, primary key (scope, tag))');

  // An install from before accounts: drizzle's own record says which files already ran, for both the
  // shared tables and the owner's data (all in `public` back then).
  const legacy = await exec(`select to_regclass('drizzle.__drizzle_migrations') as t`);
  if (legacy.rows[0]?.t) {
    const { rows } = await exec('select count(*)::int as n from drizzle.__drizzle_migrations');
    const n = Number(rows[0]?.n ?? 0);
    for (const m of all.slice(0, n)) {
      await record(exec, 'shared', m.tag);
      await record(exec, 'public', m.tag);
    }
  }

  // Shared tables.
  const sharedDone = await applied(exec, 'shared');
  for (const m of all) {
    if (sharedDone.has(m.tag)) continue;
    await exec('begin');
    try {
      await exec('set local search_path to public');
      for (const st of m.shared) await tolerant(exec, st);
      await record(exec, 'shared', m.tag);
      await exec('commit');
    } catch (e) {
      await exec('rollback');
      throw new Error(`Migration ${m.tag} failed for shared tables: ${(e as Error).message}`);
    }
  }

  await moveOwnerBackToPublic(exec);

  // The owner's account: the first one, whose data is in `public`.
  const { rows: anyUser } = await exec('select id from public.users limit 1');
  if (!anyUser.length) {
    const { rows: u } = await exec(`insert into public.users (schema) values ('public') returning id`);
    const id = quote(String(u[0].id));
    await exec(`update public.credentials set user_id = ${id} where user_id is null`);
    await exec(`update public.sessions set user_id = ${id} where user_id is null`);
  }

  const { rows: people } = await exec('select schema from public.users order by created_at');
  for (const p of people) await migrateSchema(exec, folder, String(p.schema));
}

/**
 * An earlier build moved the owner's tables out of `public` into a schema of their own. This puts them
 * back, so the owner's data is where Replit (and everything else) expects it. Only runs if that happened.
 */
async function moveOwnerBackToPublic(exec: Exec) {
  const { rows } = await exec(`select id, schema from public.users order by created_at limit 1`);
  const first = rows[0];
  if (!first || first.schema === 'public') return;
  const from = safeSchema(String(first.schema));
  await exec('begin');
  try {
    const { rows: tables } = await exec(`select tablename from pg_tables where schemaname = ${quote(from)}`);
    for (const t of tables) {
      const name = String(t.tablename);
      const clash = await exec(`select to_regclass(${quote(`public."${name}"`)}) as t`);
      if (clash.rows[0]?.t) {
        // Only an empty stand-in is ever replaced; real rows in public stop the move.
        const { rows: c } = await exec(`select count(*)::int as n from public."${name}"`);
        if (Number(c[0]?.n) > 0) throw new Error(`public.${name} already has data; not moving the owner's back`);
        await exec(`drop table public."${name}" cascade`);
      }
      await exec(`alter table "${from}"."${name}" set schema public`);
    }
    const { rows: types } = await exec(
      `select t.typname from pg_type t join pg_namespace n on n.oid = t.typnamespace where n.nspname = ${quote(from)} and t.typtype = 'e'`,
    );
    for (const t of types) await exec(`alter type "${from}"."${t.typname}" set schema public`);
    const { rows: seqs } = await exec(`select sequencename from pg_sequences where schemaname = ${quote(from)}`);
    for (const sq of seqs) await exec(`alter sequence "${from}"."${sq.sequencename}" set schema public`);
    await exec(`update public.users set schema = 'public' where id = ${quote(String(first.id))}`);
    // That build kept the shared tables' record under 'public'; now they're 'shared', and 'public' is the owner's.
    await exec(`insert into public.__dmb_migrations (scope, tag) select 'shared', tag from public.__dmb_migrations where scope = 'public' on conflict do nothing`);
    await exec(`delete from public.__dmb_migrations where scope = 'public'`);
    await exec(`update public.__dmb_migrations set scope = 'public' where scope = ${quote(from)}`);
    await exec(`drop schema "${from}"`);
    await exec('commit');
    console.log(`Accounts: moved the owner's data back into public from ${from}.`);
  } catch (e) {
    await exec('rollback');
    throw e;
  }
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

/** Removes a person's schema and everything in it. Used only when they delete their account. */
export async function dropSchema(exec: Exec, schema: string) {
  safeSchema(schema);
  await exec(`drop schema "${schema}" cascade`);
  await exec(`delete from public.__dmb_migrations where scope = ${quote(schema)}`);
}

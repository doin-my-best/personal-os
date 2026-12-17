import path from 'node:path';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema.js';
import { type Exec, assertOwnerFallbackOk, migrateAll, setOpener, tenantDb } from './tenant.js';

export type DB = NodePgDatabase<typeof schema>;

export const migrationsFolder = path.resolve(process.cwd(), 'drizzle');

/**
 * Postgres when DATABASE_URL is set (Replit), otherwise an embedded Postgres (PGlite) for local work.
 * The local module is loaded by a runtime path so the production bundle never pulls it in.
 *
 * `base` is for the shared sign-in tables. Its search_path is `public`, which is also where the owner's data
 * lives, so background code that forgets to pick a person reads the owner's, never a stranger's.
 * Everything else goes through `db` below, which follows whoever the current request or job is for
 * (see tenant.ts).
 */
async function connect(): Promise<{ base: DB; exec: Exec; onOne: <T>(fn: (exec: Exec) => Promise<T>) => Promise<T> }> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = (await import('pg')).default;
    const { drizzle } = await import('drizzle-orm/node-postgres');
    // If every connection is busy, wait at most 10 seconds for one (an error beats hanging forever), and no
    // single query may run longer than 20 seconds.
    const pool = new Pool({ connectionString: url, max: 12, connectionTimeoutMillis: 10_000, statement_timeout: 20_000, idleTimeoutMillis: 30_000 });
    // A connection the database drops (a restart, maintenance) is logged and replaced on the next query,
    // rather than taking the whole app down with it.
    pool.on('error', (err) => console.warn('Database connection dropped; it will reconnect:', err.message));
    const base = drizzle({ client: pool, schema });

    // Startup rides out a brief database blip: a few tries, a moment apart, before giving up.
    for (let attempt = 1; ; attempt++) {
      const client = await pool.connect().catch((e) => {
        if (attempt >= 5) throw e;
        return null;
      });
      if (client) {
        try {
          // During a publish the old and new copies of the server can start at once; only one updates the
          // database at a time, and the other then finds nothing left to do.
          await client.query('select pg_advisory_lock(424242)');
          try {
            await migrateAll((text) => client.query(text), migrationsFolder);
          } finally {
            await client.query('select pg_advisory_unlock(424242)').catch(() => {});
          }
          break;
        } catch (err) {
          if (attempt >= 5) throw err;
          console.warn(`Database not ready (try ${attempt} of 5): ${(err as Error).message}`);
        } finally {
          client.release();
        }
      }
      await new Promise((r) => setTimeout(r, attempt * 1500));
    }

    setOpener(async (s) => {
      const client = await pool.connect();
      try {
        // Just their schema: nothing else is reachable from this connection's plain table names.
        await client.query(`set search_path to "${s}"`);
      } catch (e) {
        client.release(true);
        throw e;
      }
      return {
        db: drizzle({ client, schema }),
        close: async () => {
          // Back to the default before the connection goes back in the pool. If that fails, the connection is dropped.
          try {
            await client.query('set search_path to public');
            client.release();
          } catch {
            client.release(true);
          }
        },
      };
    });
    return {
      base,
      exec: (text) => pool.query(text),
      // Several statements that must share one connection (a transaction): borrow one for the whole job.
      onOne: async (fn) => {
        const client = await pool.connect();
        try {
          return await fn((text) => client.query(text));
        } finally {
          client.release();
        }
      },
    };
  }
  const localModule = './local.js';
  const { connectLocal } = (await import(localModule)) as typeof import('./local.js');
  const local = await connectLocal(migrationsFolder);
  return { base: local.base as unknown as DB, exec: local.exec, onOne: local.onOne };
}

const { base, exec, onOne } = await connect();
/** Runs `fn` with a query runner on a single connection, for work that needs a transaction across statements. */
export const onOneConnection = onOne;

/** The shared sign-in tables (users, credentials, sessions, challenges), outside any one person's data. */
export const shared: DB = base;
export const sharedExec = exec;

/** Everything else: the current person's own tables. */
export const db: DB = new Proxy(base, {
  get(target, prop) {
    const mine = tenantDb() as DB | undefined;
    // No person's connection: only the owner's own requests and background work may use public.
    if (!mine) assertOwnerFallbackOk();
    const t = mine ?? target;
    const v = Reflect.get(t, prop, t);
    return typeof v === 'function' ? v.bind(t) : v;
  },
});
export { schema };

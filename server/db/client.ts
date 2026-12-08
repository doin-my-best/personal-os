import path from 'node:path';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema.js';

export type DB = NodePgDatabase<typeof schema>;

const migrationsFolder = path.resolve(process.cwd(), 'drizzle');

/**
 * Postgres when DATABASE_URL is set (Replit), otherwise an embedded Postgres (PGlite) for local work.
 * The local module is loaded by a runtime path so the production bundle never pulls it in.
 */
async function connect(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = (await import('pg')).default;
    const { drizzle } = await import('drizzle-orm/node-postgres');
    const { migrate } = await import('drizzle-orm/node-postgres/migrator');
    const pool = new Pool({ connectionString: url, max: 5 });
    // A connection the database drops (a restart, maintenance) is logged and replaced on the next query,
    // rather than taking the whole app down with it.
    pool.on('error', (err) => console.warn('Database connection dropped; it will reconnect:', err.message));
    const db = drizzle({ client: pool, schema });
    // Startup rides out a brief database blip: a few tries, a moment apart, before giving up.
    for (let attempt = 1; ; attempt++) {
      try {
        await migrate(db, { migrationsFolder });
        break;
      } catch (err) {
        if (attempt >= 5) throw err;
        console.warn(`Database not ready (try ${attempt} of 5): ${(err as Error).message}`);
        await new Promise((r) => setTimeout(r, attempt * 1500));
      }
    }
    return db;
  }
  const localModule = './local.js';
  const { connectLocal } = (await import(localModule)) as typeof import('./local.js');
  return (await connectLocal(migrationsFolder)) as unknown as DB;
}

export const db: DB = await connect();
export { schema };

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema.js';

export type DB = NodePgDatabase<typeof schema>;

const migrationsFolder = path.resolve(process.cwd(), 'drizzle');

/**
 * Postgres when DATABASE_URL is set (Replit), otherwise an embedded Postgres (PGlite)
 * stored in .data/ so the app runs locally with no setup. PGLITE_MEMORY=1 keeps it in memory (tests).
 */
async function connect(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = (await import('pg')).default;
    const { drizzle } = await import('drizzle-orm/node-postgres');
    const { migrate } = await import('drizzle-orm/node-postgres/migrator');
    const pool = new Pool({ connectionString: url, max: 5 });
    const db = drizzle({ client: pool, schema });
    await migrate(db, { migrationsFolder });
    return db;
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  const { migrate } = await import('drizzle-orm/pglite/migrator');
  let dataDir: string | undefined;
  if (process.env.PGLITE_MEMORY !== '1') {
    dataDir = path.resolve(process.cwd(), '.data/pglite');
    mkdirSync(dataDir, { recursive: true });
  }
  const client = new PGlite(dataDir);
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder });
  return db as unknown as DB;
}

export const db: DB = await connect();
export { schema };

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as schema from './schema.js';

/**
 * Embedded Postgres (PGlite) for local development and tests, stored in .data/ (or in memory with PGLITE_MEMORY=1).
 * Kept in its own file so the production server bundle never includes it.
 */
export async function connectLocal(migrationsFolder: string) {
  let dataDir: string | undefined;
  if (process.env.PGLITE_MEMORY !== '1') {
    dataDir = path.resolve(process.cwd(), '.data/pglite');
    mkdirSync(dataDir, { recursive: true });
  }
  const client = new PGlite(dataDir);
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder });
  return db;
}

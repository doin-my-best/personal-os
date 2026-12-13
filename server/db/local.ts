import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from './schema.js';
import { migrateAll, setOpener } from './tenant.js';

/**
 * Embedded Postgres (PGlite) for local development and tests, stored in .data/ (or in memory with PGLITE_MEMORY=1).
 * Kept in its own file so the production server bundle never includes it.
 *
 * PGlite is one connection, so a person's turn holds it (with their search_path) until they're done,
 * and turns wait in line. Fine for development and tests.
 */
export async function connectLocal(migrationsFolder: string) {
  let dataDir: string | undefined;
  if (process.env.PGLITE_MEMORY !== '1') {
    dataDir = path.resolve(process.cwd(), '.data/pglite');
    mkdirSync(dataDir, { recursive: true });
  }
  const client = new PGlite(dataDir);
  const exec = (text: string) => client.query(text) as Promise<{ rows: Record<string, unknown>[] }>;
  const run = async (text: string) => {
    // PGlite's query() runs one statement; exec() runs a script.
    if (/^\s*(begin|commit|rollback)\s*$/i.test(text) || /;\s*\S/.test(text)) {
      await client.exec(text);
      return { rows: [] as Record<string, unknown>[] };
    }
    return exec(text);
  };
  await migrateAll(run, migrationsFolder);
  const db = drizzle({ client, schema });
  // Locally there's no request around a script or a test calling the app's code directly, so outside a
  // person's turn the connection points at the owner's data. (Production points at nobody's.)
  const { rows } = await exec('select schema from public.users order by created_at limit 1');
  const home = `"${String(rows[0].schema)}", public`;
  await client.query(`set search_path to ${home}`);

  let line: Promise<void> = Promise.resolve();
  setOpener(async (s) => {
    let release!: () => void;
    const prev = line;
    line = new Promise((r) => (release = r));
    await prev;
    await client.query(`set search_path to "${s}", public`);
    return {
      db,
      close: async () => {
        await client.query(`set search_path to ${home}`).catch(() => {});
        release();
      },
    };
  });
  // One connection anyway; a job waits its turn in the same line as everyone else.
  const onOne = async <T>(fn: (e: typeof run) => Promise<T>) => {
    let release!: () => void;
    const prev = line;
    line = new Promise((r) => (release = r));
    await prev;
    try {
      return await fn(run);
    } finally {
      release();
    }
  };
  return { base: db, exec: run, onOne };
}

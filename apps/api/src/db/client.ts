import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema/index.js';
import { pgPoolOptions } from './pg-pool.js';
import type { Database } from './types.js';

export type { Database, DbTx } from './types.js';

let pool: pg.Pool | undefined;
let db: Database | undefined;

export function createPool(connectionString: string): pg.Pool {
  return new pg.Pool(pgPoolOptions(connectionString));
}

export function getPool(): pg.Pool {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    pool = createPool(url);
  }
  return pool;
}

export function getDb(): Database {
  if (!db) db = drizzle(getPool(), { schema });
  return db;
}

export async function closeDb(): Promise<void> {
  if (pool) {
    const current = pool;
    pool = undefined;
    db = undefined;
    current.on('error', () => undefined);
    await current.end();
  }
}

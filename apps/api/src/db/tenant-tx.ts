import { sql } from 'drizzle-orm';
import { getDb } from './client.js';
import type { Database, DbTx } from './types.js';

export async function withTransaction<T>(fn: (tx: DbTx) => Promise<T>, db: Database = getDb()): Promise<T> {
  return db.transaction(async (tx) => fn(tx));
}

export async function withTenantTransaction<T>(
  tenantId: string,
  fn: (tx: DbTx) => Promise<T>,
  db: Database = getDb(),
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.tenant_id', ${tenantId}, true)`);
    return fn(tx);
  });
}

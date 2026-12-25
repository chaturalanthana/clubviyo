import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type * as schema from './schema/index.js';

export type Database = NodePgDatabase<typeof schema>;
export type DbTx = Parameters<Parameters<Database['transaction']>[0]>[0];

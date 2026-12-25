import { getPool } from './client.js';

export async function pingDatabase(): Promise<void> {
  await getPool().query('SELECT 1');
}

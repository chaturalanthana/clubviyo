import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { startEmbeddedPostgres } from '@cluberp/database-infra';

const existing = process.env.DATABASE_URL;

async function canConnect(url: string): Promise<boolean> {
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
    await client.query('SELECT 1');
    await client.end();
    return true;
  } catch {
    try {
      await client.end();
    } catch {
      /* ignore */
    }
    return false;
  }
}

if (existing && (await canConnect(existing))) {
  console.log(`Using existing DATABASE_URL at ${existing.replace(/:[^:@]+@/, ':***@')}`);
  process.exit(0);
}

const handle = await startEmbeddedPostgres({
  persistent: true,
  dataDir: path.resolve(process.cwd(), '../../.postgres-data'),
  port: 54329,
  database: 'cluberp',
});

await writeFile(
  path.resolve(process.cwd(), '../../.postgres-data/connection.json'),
  JSON.stringify({ connectionString: handle.connectionString, port: handle.port }, null, 2),
);

console.log(`Embedded PostgreSQL is running at ${handle.connectionString}`);
console.log('This process stays up to keep the database alive. Ctrl+C to stop.');

process.on('SIGINT', async () => {
  await handle.stop();
  process.exit(0);
});
process.on('SIGTERM', async () => {
  await handle.stop();
  process.exit(0);
});

await new Promise(() => undefined);

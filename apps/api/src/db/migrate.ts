import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { pgPoolOptions } from './pg-pool.js';

const here = path.dirname(fileURLToPath(import.meta.url));

type JournalEntry = {
  when: number;
  tag: string;
  breakpoints: boolean;
};

type Journal = {
  entries: JournalEntry[];
};

function readJournal(migrationsFolder: string): Journal {
  return JSON.parse(fs.readFileSync(path.join(migrationsFolder, 'meta/_journal.json'), 'utf8'));
}

function splitStatements(sql: string, breakpoints: boolean): string[] {
  if (breakpoints && /-->\s*statement-breakpoint/.test(sql)) {
    return sql
      .split(/-->\s*statement-breakpoint/g)
      .map((statement) => statement.trim())
      .filter(Boolean);
  }
  return sql
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);
}

function migrationHash(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}

export async function runMigrations(connectionString: string): Promise<void> {
  const pool = new pg.Pool(pgPoolOptions(connectionString));
  const migrationsFolder = path.resolve(here, '../../drizzle');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.__drizzle_migrations (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `);

  const { rows } = await pool.query<{ created_at: string }>(
    'SELECT created_at FROM public.__drizzle_migrations ORDER BY created_at DESC LIMIT 1',
  );
  const lastWhen = rows[0] ? Number(rows[0].created_at) : 0;
  const journal = readJournal(migrationsFolder);

  for (const entry of journal.entries) {
    if (entry.when <= lastWhen) continue;
    const sqlPath = path.join(migrationsFolder, `${entry.tag}.sql`);
    const sql = fs.readFileSync(sqlPath, 'utf8');
    const statements = splitStatements(sql, entry.breakpoints);
    const hash = migrationHash(sql);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const statement of statements) {
        await client.query(statement);
      }
      await client.query('INSERT INTO public.__drizzle_migrations (hash, created_at) VALUES ($1, $2)', [
        hash,
        entry.when,
      ]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  await pool.query(
    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false`,
  );
  await pool.end();
}

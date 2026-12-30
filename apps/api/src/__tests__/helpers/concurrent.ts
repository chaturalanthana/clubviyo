import { getPool } from '../../db/client.js';

const WAITING = `SELECT count(*)::int AS waiting FROM pg_stat_activity
  WHERE datname = current_database() AND state = 'active' AND wait_event_type = 'Lock'`;

/**
 * Makes requests overlap every time: `table` accepts reads but no writes until every request is waiting on a lock,
 * so no request can save before all of them have started. Edits that take the club's sync lock wait for it before their
 * checks; other requests have finished their checks.
 */
export async function runTogether<T>(table: string, requests: Array<() => Promise<T>>): Promise<T[]> {
  const holder = await getPool().connect();
  try {
    await holder.query('BEGIN');
    await holder.query(`LOCK TABLE ${table} IN SHARE MODE`);
    const running = Promise.all(requests.map((request) => request()));
    running.catch(() => undefined);
    const deadline = Date.now() + 10_000;
    for (;;) {
      // Outside the holder's transaction, which would keep returning its first snapshot of the activity view.
      const { rows } = await getPool().query<{ waiting: number }>(WAITING);
      if (rows[0]!.waiting >= requests.length) break;
      if (Date.now() > deadline) throw new Error(`Only ${rows[0]!.waiting} requests reached ${table}.`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await holder.query('COMMIT');
    return await running;
  } catch (error) {
    await holder.query('ROLLBACK');
    throw error;
  } finally {
    holder.release();
  }
}

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getPool } from '../db/client.js';
import { signAccessToken } from '../lib/tokens.js';
import { hasUnseenEdit, isSuperseded, queuedEdit } from '../services/edit-conflicts.js';
import { runTogether } from './helpers/concurrent.js';
import { club, create, login, send as request, startTwoClubs, stopTwoClubs, type Club, type Json } from './helpers/two-clubs.js';

const here = path.dirname(fileURLToPath(import.meta.url));

type Result = { status: string; originalStatus?: string; serverId?: string; conflict?: { serverRecord: Json } };
type Item = { clientTransactionId: string; type: string; occurredAt: string; squadId: string; payload: Json };

let sessionId: string;
let playerId: string;
let coach: Club;
let other: Club;

/** Minutes are relative to now, and negative for an edit made while offline. */
function item(type: string, minutes: number, payload: Json): Item {
  const occurredAt = new Date(Date.now() + minutes * 60_000).toISOString();
  return { clientTransactionId: crypto.randomUUID(), type, occurredAt, squadId: club.squadId, payload: { playerId, ...payload } };
}

const mark = (minutes: number, status: string, expectedUpdatedAt?: string) =>
  item('attendance.upsert', minutes, { sessionId, status, expectedUpdatedAt });
const availability = (minutes: number, status: string, extra: Json = {}) =>
  item('availability.upsert', minutes, { status, effectiveOn: '2026-12-30', ...extra });
const injury = (minutes: number, severity: string, extra: Json = {}) =>
  item('injury.upsert', minutes, { severity, occurredOn: '2026-12-30', notes: 'Knee', ...extra });

async function send(as: Club, ...transactions: Item[]): Promise<Result[]> {
  const response = await request('POST', '/v1/sync/transactions', { transactions }, { club: as });
  expect(response.status).toBe(200);
  return response.json!.results as Result[];
}

const statuses = (results: Result[]) => results.map((row) => row.status);

async function pulled(collection: 'attendance' | 'availability' | 'injuries'): Promise<Json[]> {
  const squad = await request('GET', `/v1/sync/squads/${club.squadId}`);
  return (squad.json![collection] as { upserts: Json[] }).upserts.filter((row) => row.playerId === playerId);
}

const seen = async (collection: 'attendance' | 'availability' | 'injuries') => {
  const [row] = await pulled(collection);
  return { id: String(row!.id), expectedUpdatedAt: String(row!.updatedAt) };
};

describe('edit rules', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 30, 8, minute));
  const row = (recordedBy: string | null, otherEdit: number | null) => ({
    recordedBy,
    recordedAt: at(20),
    otherEditAt: otherEdit === null ? null : at(otherEdit),
    updatedAt: at(30),
  });
  const edit = (seen: number | null, recorded = 25) => queuedEdit('me', seen === null ? null : at(seen).toISOString(), at(recorded).toISOString());

  it.each([
    ['my own unseen edit', row('me', null), null, false],
    ['my own edit over one I had seen', row('me', 10), 10, false],
    ['my own edit over one I had not seen', row('me', 10), 5, true],
    ['my own edit over one, when I saw no record', row('me', 10), null, true],
    ["someone else's edit I had seen", row('other', null), 30, false],
    ["someone else's later edit", row('other', null), 10, true],
    ["someone else's edit, when I saw no record", row('other', null), null, true],
    ['an edit by an unknown person', row(null, null), 10, true],
  ])('%s', (_name, saved, seenMinute, conflict) => {
    expect(hasUnseenEdit(saved, edit(seenMinute))).toBe(conflict);
  });

  it('keeps the later of my own edits', () => {
    expect(isSuperseded(row('me', null), edit(null, 15))).toBe(true);
    expect(isSuperseded(row('me', null), edit(null, 25))).toBe(false);
    expect(isSuperseded(row('me', null), edit(30, 15))).toBe(false);
  });
});

describe('edits queued on phones', () => {
  beforeAll(async () => {
    await startTwoClubs();
    coach = club;
    const [email, password] = ['second-coach@cluberp.local', 'ClubERP!club2'];
    const userId = await create(club, '/v1/users', { email, password, displayName: 'Second coach', roleKey: 'admin' });
    other = { ...club, userId, token: String((await login(email, password)).json?.accessToken) };
  }, 60_000);

  beforeEach(async () => {
    playerId = await create(club, '/v1/players', { firstName: 'Kasun', lastName: 'Silva', squadId: club.squadId });
    sessionId = await create(club, '/v1/training', { squadId: club.squadId, startsAt: '2026-12-30T08:00:00.000Z' });
  });

  afterAll(stopTwoClubs);

  it("applies a coach's own corrections in order and replays them once", async () => {
    const batch = [
      mark(-30, 'present'),
      mark(-20, 'excused'),
      mark(-10, 'absent'),
      availability(-30, 'available'),
      availability(-20, 'unavailable'),
      availability(-10, 'injured'),
    ];
    expect(statuses(await send(coach, ...batch))).toEqual(batch.map(() => 'applied'));
    const before = [await pulled('attendance'), await pulled('availability')];
    expect(before.map((rows) => rows.map((row) => row.status))).toEqual([['absent'], ['injured']]);

    const replay = await send(coach, ...batch);
    expect(statuses(replay)).toEqual(batch.map(() => 'duplicate'));
    expect(replay.map((row) => row.originalStatus)).toEqual(batch.map(() => 'applied'));
    expect([await pulled('attendance'), await pulled('availability')]).toEqual(before);
  });

  it("keeps the coach's later edit when an earlier one arrives after it", async () => {
    await send(coach, mark(-10, 'absent'), availability(-10, 'injured'));
    const late = await send(coach, mark(-20, 'present'), availability(-20, 'available'));
    expect(statuses(late)).toEqual(['applied', 'applied']);
    expect((await pulled('attendance')).map((row) => row.status)).toEqual(['absent']);
    expect((await pulled('availability')).map((row) => row.status)).toEqual(['injured']);
  });

  it('does not let a phone clock that runs ahead outrank later edits', async () => {
    await send(coach, mark(24 * 60, 'present'));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(statuses(await send(coach, mark(0, 'absent')))).toEqual(['applied']);
    expect((await pulled('attendance'))[0]!.status).toBe('absent');
  });

  it('returns a conflict when the coach never saw what another coach saved first', async () => {
    await send(other, mark(-30, 'excused'), availability(-30, 'injured'));
    const results = await send(
      coach,
      mark(-20, 'present'),
      mark(-10, 'absent'),
      availability(-20, 'available'),
      availability(-10, 'unavailable'),
    );
    expect(statuses(results)).toEqual(['conflict', 'conflict', 'conflict', 'conflict']);
    expect(results.map((row) => row.conflict?.serverRecord.status)).toEqual(['excused', 'excused', 'injured', 'injured']);
    expect((await pulled('attendance')).map((row) => row.status)).toEqual(['excused']);
    expect((await pulled('availability')).map((row) => row.status)).toEqual(['injured']);
  });

  it('accepts the same value from two coaches', async () => {
    await send(other, mark(-30, 'present'), availability(-30, 'injured'));
    expect(statuses(await send(coach, mark(-20, 'present'), availability(-20, 'injured')))).toEqual(['applied', 'applied']);
    expect(await pulled('availability')).toHaveLength(1);
  });

  it("remembers another coach's edit after the first coach edits again from a second phone", async () => {
    await send(coach, mark(-50, 'present'));
    const first = await seen('attendance');
    await send(other, mark(-40, 'excused', first.expectedUpdatedAt));
    const second = await seen('attendance');
    await send(coach, mark(-30, 'absent', second.expectedUpdatedAt));
    expect(statuses(await send(coach, mark(-20, 'present', first.expectedUpdatedAt)))).toEqual(['conflict']);
    expect(statuses(await send(coach, mark(-10, 'present', second.expectedUpdatedAt)))).toEqual(['applied']);
  });

  it('applies only one of two different first edits that arrive together', async () => {
    const pairs: Array<[string, Item, Item]> = [
      ['player_availability', availability(-10, 'available'), availability(-10, 'injured')],
      ['training_attendance', mark(-10, 'present'), mark(-10, 'absent')],
    ];
    for (const [table, mine, theirs] of pairs) {
      const results = await runTogether(table, [() => send(coach, mine), () => send(other, theirs)]);
      expect([table, ...statuses(results.flat()).sort()]).toEqual([table, 'applied', 'conflict']);
    }
    expect(await pulled('availability')).toHaveLength(1);
    expect(await pulled('attendance')).toHaveLength(1);
  });

  it('checks again when a record appears between the check and the save', async () => {
    const save = async (savedBy: string, item: Item) => {
      const rival = await getPool().connect();
      try {
        await rival.query('BEGIN');
        // Skips the club lock, as only a write from outside these services could.
        await rival.query('SET LOCAL session_replication_role = replica');
        await rival.query(
          `INSERT INTO training_attendance (tenant_id, session_id, player_id, status, recorded_by, recorded_at)
           VALUES ($1, $2, $3, 'excused', $4, now() - interval '30 minutes')`,
          [club.tenantId, sessionId, playerId, savedBy],
        );
        const sent = send(coach, item);
        await expect
          .poll(async () => {
            const { rows } = await getPool().query(
              `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event = 'transactionid'`,
            );
            return rows.length;
          })
          .toBe(1);
        await rival.query('COMMIT');
        return (await sent)[0]!;
      } finally {
        rival.release();
      }
    };

    const item = mark(-10, 'absent');
    const conflict = await save(other.userId, item);
    expect(conflict).toMatchObject({ status: 'conflict', conflict: { serverRecord: { status: 'excused' } } });
    expect((await send(coach, item))[0]).toMatchObject({ status: 'duplicate', originalStatus: 'conflict' });

    sessionId = await create(club, '/v1/training', { squadId: club.squadId, startsAt: '2026-12-31T08:00:00.000Z' });
    expect((await save(club.userId, mark(-10, 'absent'))).status).toBe('applied');
    expect((await pulled('attendance')).map((row) => row.status).sort()).toEqual(['absent', 'excused']);
  });

  it('keeps own injury corrections and protects them from other users', async () => {
    await send(coach, injury(-60, 'minor'));
    const base = await seen('injuries');
    expect(statuses(await send(coach, injury(-50, 'moderate', base), injury(-40, 'severe', base)))).toEqual(['applied', 'applied']);

    const [conflict] = await send(other, injury(-30, 'minor', base));
    expect(conflict!.status).toBe('conflict');
    expect(conflict!.conflict?.serverRecord).toMatchObject({ id: base.id, severity: 'severe' });
    expect(conflict!.conflict?.serverRecord).not.toHaveProperty('notes');
    expect(statuses(await send(other, injury(-30, 'minor', { id: base.id })))).toEqual(['conflict']);

    const latest = await seen('injuries');
    const update = await request('POST', `/v1/injuries/${base.id}/updates`, { status: 'cleared' }, { club: other });
    expect(update.status).toBe(201);
    expect(statuses(await send(coach, injury(-20, 'minor', latest)))).toEqual(['conflict']);
    expect(await pulled('injuries')).toMatchObject([{ severity: 'severe', status: 'cleared' }]);
  });

  it('saves an injury from a platform admin, and treats it as an edit by someone else', async () => {
    const { rows } = await getPool().query<{ admin: string; session: string }>(
      `WITH admin AS (
         INSERT INTO platform_admins (id, email, email_normalized, password_hash, display_name)
         VALUES (gen_random_uuid(), 'p@cluberp.local', 'p@cluberp.local', 'x', 'Platform') RETURNING id
       )
       INSERT INTO platform_sessions (id, admin_id, refresh_token_hash, expires_at)
       SELECT gen_random_uuid(), id, 'x', now() + interval '1 hour' FROM admin RETURNING admin_id AS admin, id AS session`,
    );
    const token = await signAccessToken({ sub: rows[0]!.admin, sessionId: rows[0]!.session, aud: 'platform' });
    const platform = { ...club, token };
    const details = { playerId, occurredOn: '2026-12-30', severity: 'minor' };
    await create(platform, '/v1/injuries', details);

    const base = await seen('injuries');
    expect(statuses(await send(coach, injury(-20, 'moderate', base)))).toEqual(['applied']);
    const seenByCoach = await seen('injuries');
    const update = await request('PATCH', `/v1/injuries/${base.id}`, { ...details, severity: 'severe' }, { club: platform });
    expect(update.status).toBe(200);
    expect(statuses(await send(coach, injury(-10, 'minor', seenByCoach)))).toEqual(['conflict']);
  });

  it('upgrades existing records without invalidating what phones have queued', async () => {
    await send(coach, mark(-60, 'present'), availability(-60, 'available'), injury(-60, 'minor'));
    const before = [await pulled('attendance'), await pulled('availability'), await pulled('injuries')];
    const [markBase, availabilityBase, injuryBase] = [await seen('attendance'), await seen('availability'), await seen('injuries')];

    const pool = getPool();
    await pool.query('ALTER TABLE training_attendance DROP COLUMN other_edit_at');
    await pool.query('ALTER TABLE player_availability DROP COLUMN other_edit_at');
    await pool.query('ALTER TABLE injuries DROP COLUMN other_edit_at, DROP COLUMN recorded_by, DROP COLUMN recorded_at');
    const sql = fs.readFileSync(path.resolve(here, '../../drizzle/0008_edit_conflicts.sql'), 'utf8');
    for (const statement of sql.split(/-->\s*statement-breakpoint/g)) await pool.query(statement);
    expect([await pulled('attendance'), await pulled('availability'), await pulled('injuries')]).toEqual(before);

    const queued = [
      mark(-50, 'excused', markBase.expectedUpdatedAt),
      mark(-40, 'absent', markBase.expectedUpdatedAt),
      availability(-50, 'unavailable', availabilityBase),
      availability(-40, 'injured', availabilityBase),
      injury(-50, 'moderate', injuryBase),
      injury(-40, 'severe', injuryBase),
    ];
    expect(statuses(await send(coach, ...queued))).toEqual(queued.map(() => 'applied'));
    expect((await pulled('attendance')).map((row) => row.status)).toEqual(['absent']);
    expect((await pulled('availability')).map((row) => row.status)).toEqual(['injured']);
    expect((await pulled('injuries')).map((row) => row.severity)).toEqual(['severe']);
    expect(statuses(await send(other, mark(-30, 'present', markBase.expectedUpdatedAt)))).toEqual(['conflict']);
  });
});

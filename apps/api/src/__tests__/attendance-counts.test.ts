import { createServer, type Server } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startEmbeddedPostgres, type EmbeddedHandle } from '@cluberp/database-infra';
import { TENANT_HEADER } from '@cluberp/shared';

const here = path.dirname(fileURLToPath(import.meta.url));

type Json = Record<string, unknown>;
type OptionItem = { id: string; code: string; label: string; sortOrder: number; status: string; countsTowardAttendance: boolean };
type OptionSet = { id: string; code: string; items: OptionItem[] };
type Club = {
  tenantId: string;
  token: string;
  squadId: string;
  sessionId: string;
  playerIds: string[];
};

let embedded: EmbeddedHandle;
let server: Server;
let baseUrl: string;
let clubA: Club;
let clubB: Club;

async function api(club: Club, method: string, pathname: string, body?: unknown) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      authorization: `Bearer ${club.token}`,
      [TENANT_HEADER]: club.tenantId,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, json: (text ? JSON.parse(text) : {}) as Json };
}

async function sync(club: Club, type: string, payload: Json, clientTransactionId = crypto.randomUUID()) {
  const response = await api(club, 'POST', '/v1/sync/transactions', {
    transactions: [{ clientTransactionId, type, occurredAt: new Date().toISOString(), squadId: club.squadId, payload }],
  });
  expect(response.status).toBe(200);
  return (response.json.results as Array<{ status: string }>)[0]!.status;
}

async function attendanceSet(club: Club): Promise<OptionSet> {
  const sets = await api(club, 'GET', '/v1/option-sets');
  return (sets.json.items as OptionSet[]).find((row) => row.code === 'attendance_status')!;
}

async function rates(club: Club) {
  const coaching = await api(club, 'GET', `/v1/coaching/dashboard?squadId=${club.squadId}`);
  const dashboard = await api(club, 'GET', '/v1/dashboard');
  const report = await api(club, 'GET', '/v1/reports/attendance');
  const summary = report.json.summary as Array<{ label: string; value: string }>;
  return {
    coaching: coaching.json.attendanceRate,
    club: dashboard.json.attendanceRate,
    report: summary.find((row) => row.label === 'Attendance rate')?.value,
  };
}

const same = (rate: number) => ({ coaching: rate, club: rate, report: `${rate}%` });

describe('attendance status setting', () => {
  beforeAll(async () => {
    embedded = await startEmbeddedPostgres();
    process.env.DATABASE_URL = embedded.connectionString;
    const { runMigrations } = await import('../db/migrate.js');
    await runMigrations(embedded.connectionString);
    const { createApp } = await import('../app.js');
    server = createServer(createApp());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Could not bind test server');
    baseUrl = `http://127.0.0.1:${address.port}`;
    clubA = await seedClub('counts-a');
    clubB = await seedClub('counts-b');
  }, 60_000);

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())));
    const { closeDb } = await import('../db/client.js');
    await closeDb();
    await embedded?.stop();
  });

  it('gives provisioned statuses their defaults and leaves other option sets off', async () => {
    const sets = (await api(clubB, 'GET', '/v1/option-sets')).json.items as OptionSet[];
    const flags = sets.flatMap((set) => set.items.map((item) => [`${set.code}.${item.code}`, item.countsTowardAttendance]));
    expect(Object.fromEntries(flags)).toEqual({
      'attendance_status.present': true,
      'attendance_status.absent': false,
      'attendance_status.excused': false,
      'attendance_status.late': true,
      'availability_status.available': false,
      'availability_status.unavailable': false,
      'availability_status.injured': false,
      'injury_status.open': false,
      'injury_status.cleared': false,
    });
  });

  it('scenario A counts synced Late marks as attended everywhere, and follows the club setting', async () => {
    const set = await attendanceSet(clubA);
    const late = set.items.find((row) => row.code === 'late')!;
    const partial = await api(clubA, 'POST', `/v1/option-sets/${set.id}/items`, { code: 'partial', label: 'Partial' });
    expect(partial.json.countsTowardAttendance).toBe(false);

    const [first, second, third, fourth] = clubA.playerIds;
    const mark = (playerId: string | undefined, status: string, id?: string) =>
      sync(clubA, 'attendance.upsert', { sessionId: clubA.sessionId, playerId, status }, id);
    const lateMark = crypto.randomUUID();
    expect(await mark(first, 'present')).toBe('applied');
    expect(await mark(second, 'late', lateMark)).toBe('applied');
    expect(await mark(second, 'late', lateMark)).toBe('duplicate');
    expect(await mark(third, 'absent')).toBe('applied');
    expect(await mark(fourth, 'partial')).toBe('applied');
    expect(await rates(clubA)).toEqual(same(50));

    const before = await api(clubA, 'GET', '/v1/sync/config');
    const itemPath = (item: { id?: unknown }) => `/v1/option-sets/${set.id}/items/${String(item.id)}`;
    const off = await api(clubA, 'PATCH', itemPath(late), { countsTowardAttendance: false });
    expect(off.json).toMatchObject({ code: 'late', status: 'active', countsTowardAttendance: false });
    expect(await rates(clubA)).toEqual(same(25));

    const since = encodeURIComponent(String(before.json.serverTime));
    const changed = await api(clubA, 'GET', `/v1/sync/config?since=${since}`);
    const pulled = (changed.json.optionSets as { upserts: OptionSet[] }).upserts;
    expect(pulled.map((row) => row.code)).toEqual(['attendance_status']);
    expect(pulled[0]!.items.find((row) => row.code === 'late')?.countsTowardAttendance).toBe(false);

    await api(clubA, 'PATCH', itemPath(late), { countsTowardAttendance: true });
    await api(clubA, 'PATCH', itemPath(partial.json), { countsTowardAttendance: true });
    expect(await rates(clubA)).toEqual(same(75));

    const inactive = await api(clubA, 'PATCH', itemPath(late), { status: 'inactive' });
    expect(inactive.json.countsTowardAttendance).toBe(true);
    expect(await rates(clubA)).toEqual(same(75));
  });

  it('keeps the setting when a set is saved without it and rejects it on other sets', async () => {
    const set = await attendanceSet(clubB);
    const itemPath = (code: string) => `/v1/option-sets/${set.id}/items/${set.items.find((row) => row.code === code)!.id}`;
    await api(clubB, 'PATCH', itemPath('excused'), { countsTowardAttendance: true });
    await api(clubB, 'PATCH', itemPath('late'), { code: 'tardy', countsTowardAttendance: false });
    const saved = await api(clubB, 'PATCH', `/v1/option-sets/${set.id}`, {
      name: 'Attendance',
      items: set.items
        .map(({ id, code }) => (code === 'late' ? { id, code: 'tardy', label: 'Tardy' } : { id, code, label: code }))
        .concat([{ id: crypto.randomUUID(), code: 'late', label: 'Late' }]),
    });
    expect(saved.status).toBe(200);
    expect(Object.fromEntries((saved.json.items as OptionItem[]).map((row) => [row.code, row.countsTowardAttendance]))).toEqual({
      present: true,
      absent: false,
      excused: true,
      tardy: false,
      late: true,
    });

    const sets = (await api(clubB, 'GET', '/v1/option-sets')).json.items as OptionSet[];
    const availability = sets.find((row) => row.code === 'availability_status')!;
    const rejected = await api(clubB, 'POST', `/v1/option-sets/${availability.id}/items`, {
      code: 'limited',
      label: 'Limited',
      countsTowardAttendance: true,
    });
    expect(rejected.status).toBe(400);
    expect(rejected.json.fields).toHaveProperty('countsTowardAttendance');
  });

  it('scenario E blocks cross-club attendance, medical, sync, and config access by ID', async () => {
    const setB = await attendanceSet(clubB);
    const itemB = setB.items[0]!;
    const playerB = clubB.playerIds[0]!;
    const injuryB = await api(clubB, 'POST', '/v1/injuries', { playerId: playerB, occurredOn: '2026-12-28', severity: 'minor' });
    expect(injuryB.status).toBe(201);
    const parameterB = await api(clubB, 'POST', '/v1/parameters', {
      name: 'Tackle',
      code: 'tackle_private',
      definition: { valueType: 'integer' },
    });
    expect(parameterB.status).toBe(201);
    const templateB = await api(clubB, 'POST', '/v1/templates', {
      name: 'Private',
      code: 'private',
      kind: 'match',
      definition: { parameters: [{ parameterId: parameterB.json.id }] },
    });
    expect(templateB.status).toBe(201);

    const attempts: Array<[string, string, unknown?]> = [
      ['GET', `/v1/option-sets/${setB.id}`],
      ['PATCH', `/v1/option-sets/${setB.id}`, { name: 'Taken' }],
      ['PATCH', `/v1/option-sets/${setB.id}/items/${itemB.id}`, { countsTowardAttendance: false }],
      ['POST', `/v1/option-sets/${setB.id}/items`, { code: 'extra', label: 'Extra' }],
      ['GET', `/v1/training/${clubB.sessionId}/attendance`],
      ['PUT', `/v1/training/${clubB.sessionId}/attendance`, { records: [{ playerId: playerB, status: 'absent' }] }],
      ['GET', `/v1/players/${playerB}`],
      ['GET', `/v1/players/${playerB}/performance`],
      ['PUT', `/v1/players/${playerB}/availability`, { status: 'injured', effectiveOn: '2026-12-30' }],
      ['PATCH', `/v1/injuries/${String(injuryB.json.id)}`, { playerId: clubA.playerIds[0], occurredOn: '2026-12-28', severity: 'severe' }],
      ['POST', `/v1/injuries/${String(injuryB.json.id)}/updates`, { notes: 'Cross-club' }],
      ['GET', `/v1/sync/squads/${clubB.squadId}`],
      ['GET', `/v1/coaching/dashboard?squadId=${clubB.squadId}`],
      ['GET', `/v1/parameters/${String(parameterB.json.id)}`],
      ['PATCH', `/v1/templates/${String(templateB.json.id)}`, { name: 'Taken' }],
      ['GET', `/v1/templates/${String(templateB.json.id)}`],
    ];
    for (const [method, pathname, body] of attempts) {
      const response = await api(clubA, method, pathname, body);
      expect(`${method} ${pathname} ${response.status}`).toBe(`${method} ${pathname} 404`);
    }

    expect(await sync(clubA, 'attendance.upsert', { sessionId: clubB.sessionId, playerId: playerB, status: 'absent' })).toBe('rejected');
    expect(await sync(clubA, 'availability.upsert', { playerId: playerB, status: 'injured', effectiveOn: '2026-12-30' })).toBe('rejected');
    expect(await sync(clubA, 'injury.upsert', { playerId: playerB, occurredOn: '2026-12-30', severity: 'minor' })).toBe('rejected');

    const wrongTenant = await api({ ...clubA, tenantId: clubB.tenantId }, 'GET', '/v1/sync/config');
    expect(wrongTenant.status).toBe(403);
    expect((await attendanceSet(clubB)).items.find((row) => row.id === itemB.id)).toMatchObject(itemB);
    const injuries = (await api(clubB, 'GET', '/v1/injuries')).json.items as Json[];
    expect(injuries.map((row) => [row.id, row.severity])).toEqual([[injuryB.json.id, 'minor']]);
    const marks = await api(clubB, 'GET', `/v1/training/${clubB.sessionId}/attendance`);
    expect(marks.json.items).toEqual([]);
  });

  it('turns the setting on for existing present and late items, and resends the set to phones', async () => {
    const pool = new pg.Pool({ connectionString: embedded.connectionString });
    try {
      await pool.query('ALTER TABLE option_items DROP COLUMN counts_toward_attendance');
      await pool.query(`DELETE FROM option_items WHERE tenant_id = $1 AND code = 'late'`, [clubB.tenantId]);
      const before = new Date().toISOString();
      const sql = fs.readFileSync(path.resolve(here, '../../drizzle/0006_attendance_counts.sql'), 'utf8');
      for (const statement of sql.split(/-->\s*statement-breakpoint/g)) await pool.query(statement);

      const flags = (set: OptionSet) => Object.fromEntries(set.items.map((row) => [row.code, row.countsTowardAttendance]));
      expect(flags(await attendanceSet(clubA))).toEqual({ present: true, late: true, absent: false, excused: false, partial: false });
      expect(flags(await attendanceSet(clubB))).toEqual({ present: true, absent: false, excused: false, tardy: false });

      const config = await api(clubB, 'GET', `/v1/sync/config?since=${encodeURIComponent(before)}`);
      expect((config.json.optionSets as { upserts: OptionSet[] }).upserts.map((row) => row.code)).toEqual(['attendance_status']);
    } finally {
      await pool.end();
    }
  });

  it('adds Late to existing clubs that lack it, once, and leaves an existing Late alone', async () => {
    const [missing, switchedOff, inactive, capitalised] = [
      await seedClub('late-missing'),
      await seedClub('late-off'),
      await seedClub('late-inactive'),
      await seedClub('late-capitalised'),
    ];
    const pool = new pg.Pool({ connectionString: embedded.connectionString });
    const setLate = (club: Club, change: string) =>
      pool.query(`UPDATE option_items SET ${change} WHERE tenant_id = $1 AND code = 'late'`, [club.tenantId]);
    const { runMigrations } = await import('../db/migrate.js');
    const migrateFrom0006 = async () => {
      const journal = JSON.parse(fs.readFileSync(path.resolve(here, '../../drizzle/meta/_journal.json'), 'utf8')) as {
        entries: Array<{ tag: string; when: number }>;
      };
      const from = journal.entries.find((entry) => entry.tag === '0006_attendance_counts')!.when;
      const later = await pool.query('DELETE FROM public.__drizzle_migrations WHERE created_at > $1', [from]);
      expect(later.rowCount).toBeGreaterThan(0);
      await runMigrations(embedded.connectionString);
    };
    try {
      await pool.query(`DELETE FROM option_items WHERE tenant_id = $1 AND code = 'late'`, [missing.tenantId]);
      await pool.query(`UPDATE option_items SET sort_order = 7 WHERE tenant_id = $1 AND code = 'excused'`, [missing.tenantId]);
      await setLate(switchedOff, `counts_toward_attendance = false, label = 'Came late'`);
      await setLate(inactive, `status = 'inactive', counts_toward_attendance = false`);
      await setLate(capitalised, `code = 'Late'`);
      const untouched = async () => [await attendanceSet(switchedOff), await attendanceSet(inactive), await attendanceSet(capitalised)];
      const untouchedBefore = await untouched();
      const missingBefore = await attendanceSet(missing);
      const before = new Date().toISOString();

      await migrateFrom0006();

      const added = await attendanceSet(missing);
      expect(added.items.slice(0, -1)).toEqual(missingBefore.items);
      expect(added.items.at(-1)).toMatchObject({
        code: 'late',
        label: 'Late',
        sortOrder: 8,
        status: 'active',
        countsTowardAttendance: true,
      });
      expect(await untouched()).toEqual(untouchedBefore);

      const since = encodeURIComponent(before);
      const pulled = async (club: Club) =>
        ((await api(club, 'GET', `/v1/sync/config?since=${since}`)).json.optionSets as { upserts: OptionSet[] }).upserts;
      expect((await pulled(missing)).map((row) => row.items.map((item) => item.code))).toEqual([
        ['present', 'absent', 'excused', 'late'],
      ]);
      expect(await pulled(switchedOff)).toEqual([]);

      const [attended, absent] = missing.playerIds;
      expect(await sync(missing, 'attendance.upsert', { sessionId: missing.sessionId, playerId: attended, status: 'late' })).toBe('applied');
      expect(await sync(missing, 'attendance.upsert', { sessionId: missing.sessionId, playerId: absent, status: 'absent' })).toBe('applied');
      expect(await rates(missing)).toEqual(same(50));

      await migrateFrom0006();
      expect(await attendanceSet(missing)).toEqual(added);
      expect(await untouched()).toEqual(untouchedBefore);
    } finally {
      await pool.end();
    }
  }, 60_000);
});

async function seedClub(slug: string): Promise<Club> {
  const { withTransaction } = await import('../db/tenant-tx.js');
  const { newId, normalizeEmail } = await import('../lib/ids.js');
  const { provisionTenant } = await import('../services/provision.js');
  const { tenants } = await import('../db/schema/tenants.js');
  const { users } = await import('../db/schema/users.js');
  const { memberships } = await import('../db/schema/rbac.js');
  const email = `admin@${slug}.local`;
  const password = 'ClubERP!club1';
  const passwordHash = await argon2.hash(password);
  const tenantId = newId();
  await withTransaction(async (tx) => {
    await tx.insert(tenants).values({ id: tenantId, name: slug, slug });
    const roles = await provisionTenant(tx, tenantId, slug);
    const userId = newId();
    await tx.insert(users).values({
      id: userId,
      email,
      emailNormalized: normalizeEmail(email),
      passwordHash,
      displayName: slug,
      emailVerifiedAt: new Date(),
    });
    await tx.insert(memberships).values({ id: newId(), tenantId, userId, roleId: roles.admin });
  });
  const login = await fetch(`${baseUrl}/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const club: Club = {
    tenantId,
    token: ((await login.json()) as { accessToken: string }).accessToken,
    squadId: '',
    sessionId: '',
    playerIds: [],
  };
  club.squadId = String((await api(club, 'POST', '/v1/squads', { name: 'Senior' })).json.id);
  for (const firstName of ['Nimal', 'Kasun', 'Saman', 'Ruwan']) {
    const player = await api(club, 'POST', '/v1/players', { firstName, lastName: 'Perera', squadId: club.squadId });
    club.playerIds.push(String(player.json.id));
  }
  const session = await api(club, 'POST', '/v1/training', { squadId: club.squadId, startsAt: '2026-12-30T08:00:00.000Z' });
  club.sessionId = String(session.json.id);
  return club;
}

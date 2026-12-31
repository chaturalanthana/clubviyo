import { createServer, type Server } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startEmbeddedPostgres, type EmbeddedHandle } from '@cluberp/database-infra';
import { TENANT_HEADER } from '@cluberp/shared';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));

type ClubFixture = {
  tenantId: string;
  adminToken: string;
  adminUserId: string;
  squadAId: string;
  squadBId: string;
  playerAId: string;
  playerBId: string;
  fixtureAId: string;
  fixtureBId: string;
};

let embedded: EmbeddedHandle;
let server: Server;
let baseUrl: string;
let passwordHash: string;
let clubA: ClubFixture;
let clubB: ClubFixture;
let coachToken: string;
let mediclessToken: string;
let positionsOnlyToken: string;

async function api(
  token: string,
  tenantId: string,
  method: string,
  pathname: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> | null; headers: Headers; buffer?: Buffer }> {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      [TENANT_HEADER]: tenantId,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json') || contentType.includes('text/')) {
    const text = await response.text();
    return { status: response.status, json: text ? JSON.parse(text) : null, headers: response.headers };
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  return { status: response.status, json: null, headers: response.headers, buffer };
}

async function login(email: string, password: string): Promise<string> {
  const response = await fetch(`${baseUrl}/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const json = (await response.json()) as { accessToken: string };
  if (!response.ok) throw new Error(`Login failed for ${email}: ${JSON.stringify(json)}`);
  return json.accessToken;
}

describe('backend engine', () => {
  beforeAll(async () => {
    embedded = await startEmbeddedPostgres();
    process.env.DATABASE_URL = embedded.connectionString;
    const { runMigrations } = await import('../db/migrate.js');
    await runMigrations(embedded.connectionString);
    passwordHash = await argon2.hash('ClubERP!club1');
    clubA = await seedClub('club-a', 'Club A', 'admin-a@cluberp.local');
    clubB = await seedClub('club-b', 'Club B', 'admin-b@cluberp.local');
    await seedAssignedCoach(clubA);
    await seedCustomUser(clubA, 'nomed@cluberp.local', 'No Medical', [
      'players.view',
      'performance.view',
      'training.view',
      'fixtures.view',
    ]);
    await seedCustomUser(clubA, 'positions@cluberp.local', 'Positions Only', ['players.view']);
    const { createApp } = await import('../app.js');
    const app = createApp();
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Could not bind test server');
    baseUrl = `http://127.0.0.1:${address.port}`;
    clubA.adminToken = await login('admin-a@cluberp.local', 'ClubERP!club1');
    clubB.adminToken = await login('admin-b@cluberp.local', 'ClubERP!club1');
    coachToken = await login('coach-a@cluberp.local', 'ClubERP!club1');
    mediclessToken = await login('nomed@cluberp.local', 'ClubERP!club1');
    positionsOnlyToken = await login('positions@cluberp.local', 'ClubERP!club1');
  }, 60_000);

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())));
    const { closeDb } = await import('../db/client.js');
    await closeDb();
    await embedded?.stop();
  });

  it('returns the Android me/context shape filtered to squad scope', async () => {
    const admin = await api(clubA.adminToken, clubA.tenantId, 'GET', '/v1/me/context');
    expect(admin.status).toBe(200);
    expect(admin.json).toMatchObject({
      user: { email: 'admin-a@cluberp.local', displayName: 'Club A Admin', mustChangePassword: false },
      club: { id: clubA.tenantId, name: 'Club A', timezone: 'Asia/Colombo' },
      membership: { roleKey: 'admin', squadScope: 'all' },
      offlinePolicy: { normalAccessHours: 72, medicalAccessHours: 24 },
    });
    expect(Array.isArray(admin.json?.permissions) || Array.isArray((admin.json?.membership as { permissions: string[] }).permissions)).toBe(
      true,
    );
    expect(((admin.json?.squads ?? []) as Array<{ id: string }>).map((row) => row.id).sort()).toEqual(
      [clubA.squadAId, clubA.squadBId].sort(),
    );
    expect(admin.json?.serverTime).toEqual(expect.any(String));

    const coach = await api(coachToken, clubA.tenantId, 'GET', '/v1/me/context');
    expect(coach.status).toBe(200);
    expect((coach.json?.membership as { squadScope: string }).squadScope).toBe('assigned');
    expect(((coach.json?.squads ?? []) as Array<{ id: string }>).map((row) => row.id)).toEqual([clubA.squadAId]);
  });

  it('lets coaches read positions without config.view and keeps player lists free of photos', async () => {
    const deniedConfig = await api(positionsOnlyToken, clubA.tenantId, 'GET', '/v1/income-categories?limit=10&offset=0');
    expect(deniedConfig.status).toBe(403);

    const positions = await api(positionsOnlyToken, clubA.tenantId, 'GET', '/v1/player-positions?limit=10&offset=0');
    expect(positions.status).toBe(200);
    expect(((positions.json?.items ?? []) as unknown[]).length).toBeGreaterThan(0);

    const photo = Buffer.from('fake-image').toString('base64');
    const updated = await api(clubA.adminToken, clubA.tenantId, 'PATCH', `/v1/players/${clubA.playerAId}`, {
      firstName: 'Nimal',
      lastName: 'Perera',
      squadId: clubA.squadAId,
      photoData: `data:image/png;base64,${photo}`,
      documents: [{ id: 'doc-1', name: 'ID', category: 'id', mimeType: 'image/png', size: 4, dataUrl: 'data:image/png;base64,xx', uploadedAt: '2026-01-01' }],
    });
    expect(updated.status).toBe(200);

    const list = await api(clubA.adminToken, clubA.tenantId, 'GET', '/v1/players?limit=10&offset=0');
    const row = ((list.json?.items ?? []) as Array<Record<string, unknown>>).find((item) => item.id === clubA.playerAId);
    expect(row).toBeTruthy();
    expect(row).not.toHaveProperty('photoData');
    expect(row).not.toHaveProperty('documents');
    expect(row?.hasPhoto).toBe(true);

    const detail = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/players/${clubA.playerAId}`);
    expect(detail.json?.photoData).toContain('data:image/png');
    expect(Array.isArray(detail.json?.documents)).toBe(true);

    const image = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/players/${clubA.playerAId}/photo`);
    expect(image.status).toBe(200);
    expect(image.headers.get('cache-control')).toContain('max-age=3600');
    expect(image.headers.get('etag')).toBeTruthy();
    expect(image.buffer?.equals(Buffer.from('fake-image'))).toBe(true);
  });

  it('isolates clubs, enforces squad scope, and redacts medical dashboard data', async () => {
    const otherClub = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/players/${clubB.playerBId}/performance`);
    expect(otherClub.status).toBe(404);

    const otherDashboard = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/coaching/dashboard?squadId=${clubB.squadBId}`);
    expect(otherDashboard.status).toBe(404);

    const hidden = await api(coachToken, clubA.tenantId, 'GET', `/v1/coaching/dashboard?squadId=${clubA.squadBId}`);
    expect(hidden.status).toBe(404);

    const own = await api(coachToken, clubA.tenantId, 'GET', `/v1/coaching/dashboard?squadId=${clubA.squadAId}`);
    expect(own.status).toBe(200);
    expect(own.json?.playerCount).toBe(1);

    const adminDash = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/coaching/dashboard?squadId=${clubA.squadAId}`);
    expect(adminDash.json?.injuredCount).toBe(1);
    expect((adminDash.json?.recentInjuries as unknown[]).length).toBeGreaterThan(0);

    const redactedDash = await api(mediclessToken, clubA.tenantId, 'GET', `/v1/coaching/dashboard?squadId=${clubA.squadAId}`);
    expect(redactedDash.status).toBe(200);
    expect(redactedDash.json?.injuredCount).toBeNull();
    expect(redactedDash.json?.recentInjuries).toEqual([]);

    const redactedPerf = await api(mediclessToken, clubA.tenantId, 'GET', `/v1/players/${clubA.playerAId}/performance`);
    expect(redactedPerf.status).toBe(200);
    expect(redactedPerf.json?.injuries).toEqual([]);
    expect(redactedPerf.json?.injuryUpdates).toEqual([]);
  });

  it('keeps old template versions and scores on the server, including match reversals', async () => {
    const units = await api(clubA.adminToken, clubA.tenantId, 'GET', '/v1/measurement-units');
    const secondUnit = (units.json?.items as Array<{ id: string; code: string }>).find((row) => row.code === 's');
    expect(secondUnit).toBeTruthy();

    const parameter = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/parameters', {
      name: '10 m sprint',
      code: 'sprint_10m',
      definition: {
        valueType: 'number',
        unitId: secondUnit?.id,
        minValue: 1.4,
        maxValue: 3,
        scoringMethod: 'linear',
        scoringConfig: { min: 1.4, max: 3, higherIsBetter: false },
      },
    });
    expect(parameter.status).toBe(201);
    const parameterId = String(parameter.json?.id);
    const version1 = String(parameter.json?.versionId);

    const template = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/templates', {
      name: 'Rapid assessment',
      code: 'rapid_assess',
      kind: 'assessment',
      definition: { parameters: [{ parameterId, required: true }] },
    });
    expect(template.status).toBe(201);
    const templateVersion1 = String(template.json?.versionId);

    const first = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/assessments', {
      playerId: clubA.playerAId,
      templateVersionId: templateVersion1,
      values: [{ parameterId, numericValue: 1.4 }],
    });
    expect(first.status).toBe(201);
    expect(first.json?.templateVersionId).toBe(templateVersion1);
    expect(first.json?.totalScore).toBe(100);

    const revised = await api(clubA.adminToken, clubA.tenantId, 'PATCH', `/v1/parameters/${parameterId}`, {
      definition: {
        valueType: 'number',
        scoringMethod: 'linear',
        scoringConfig: { min: 1.4, max: 3, higherIsBetter: true },
      },
    });
    expect(revised.status).toBe(200);
    expect(revised.json?.version).toBe(2);
    const version2 = String(revised.json?.versionId);
    expect(version2).not.toBe(version1);

    const republished = await api(clubA.adminToken, clubA.tenantId, 'PATCH', `/v1/templates/${String(template.json?.id)}`, {
      definition: { parameters: [{ parameterId, parameterVersionId: version2, required: true }] },
    });
    expect(republished.status).toBe(200);
    const templateVersion2 = String(republished.json?.versionId);

    const historical = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/assessments/${String(first.json?.id)}`);
    expect(historical.json?.templateVersionId).toBe(templateVersion1);
    expect(historical.json?.totalScore).toBe(100);
    expect(((historical.json?.values ?? []) as Array<{ parameterVersionId: string }>)[0]?.parameterVersionId).toBe(version1);

    const second = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/assessments', {
      playerId: clubA.playerAId,
      templateVersionId: templateVersion2,
      values: [{ parameterId, numericValue: 1.4 }],
    });
    expect(second.status).toBe(201);
    expect(second.json?.totalScore).toBe(0);

    const tryParam = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/parameters', {
      name: 'Try',
      code: 'try',
      definition: { valueType: 'integer', scoringMethod: 'points', scoringConfig: { points: 5 } },
    });
    const tryVersion = String(tryParam.json?.versionId);
    const event = await api(clubA.adminToken, clubA.tenantId, 'POST', `/v1/fixtures/${clubA.fixtureAId}/performance-events`, {
      playerId: clubA.playerAId,
      parameterVersionId: tryVersion,
      eventCode: 'try',
    });
    expect(event.status).toBe(201);
    expect(Number(event.json?.score)).toBe(5);

    const listed = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/fixtures/${clubA.fixtureAId}/performance-events`);
    expect(listed.json?.score).toBe(5);

    const reversal = await api(
      clubA.adminToken,
      clubA.tenantId,
      'POST',
      `/v1/performance-events/${String(event.json?.id)}/reverse`,
      {},
    );
    expect(reversal.status).toBe(201);
    expect(reversal.json?.eventKind).toBe('reversal');

    const afterUndo = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/fixtures/${clubA.fixtureAId}/performance-events`);
    expect(afterUndo.json?.score).toBe(0);
    expect(((afterUndo.json?.items ?? []) as unknown[]).length).toBe(2);

    const squad = await api(clubA.adminToken, clubA.tenantId, 'PUT', `/v1/fixtures/${clubA.fixtureAId}/squad`, {
      players: [{ playerId: clubA.playerAId, jerseyNumber: '10' }],
    });
    expect(squad.status).toBe(200);
    expect(((squad.json?.items ?? []) as Array<{ jerseyNumber: string }>)[0]?.jerseyNumber).toBe('10');

    const recorders = await api(clubA.adminToken, clubA.tenantId, 'PUT', `/v1/fixtures/${clubA.fixtureAId}/recorders`, {
      userIds: [clubA.adminUserId],
    });
    expect(recorders.status).toBe(200);
  });

  it('lets a recorder with performance.create reverse only their own events', async () => {
    await seedCustomUser(clubA, 'recorder@cluberp.local', 'Match Recorder', [
      'fixtures.view',
      'performance.view',
      'performance.create',
    ]);
    const recorderToken = await login('recorder@cluberp.local', 'ClubERP!club1');
    const me = await api(recorderToken, clubA.tenantId, 'GET', '/v1/me/context');
    const recorderId = String((me.json?.user as { id: string }).id);
    const undoParam = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/parameters', {
      name: 'Try undo',
      code: 'try_undo',
      definition: { valueType: 'integer', scoringMethod: 'points', scoringConfig: { points: 5 } },
    });
    expect(undoParam.status).toBe(201);

    const cleared = await api(clubA.adminToken, clubA.tenantId, 'PUT', `/v1/fixtures/${clubA.fixtureAId}/recorders`, {
      userIds: [recorderId, clubA.adminUserId],
    });
    expect(cleared.status).toBe(200);

    const own = await api(recorderToken, clubA.tenantId, 'POST', `/v1/fixtures/${clubA.fixtureAId}/performance-events`, {
      playerId: clubA.playerAId,
      eventCode: 'try_undo',
    });
    expect(own.status).toBe(201);
    const ownReverse = await api(
      recorderToken,
      clubA.tenantId,
      'POST',
      `/v1/performance-events/${String(own.json?.id)}/reverse`,
      {},
    );
    expect(ownReverse.status).toBe(201);
    expect(ownReverse.json?.eventKind).toBe('reversal');

    const theirs = await api(clubA.adminToken, clubA.tenantId, 'POST', `/v1/fixtures/${clubA.fixtureAId}/performance-events`, {
      playerId: clubA.playerAId,
      eventCode: 'try_undo',
    });
    expect(theirs.status).toBe(201);
    const blocked = await api(
      recorderToken,
      clubA.tenantId,
      'POST',
      `/v1/performance-events/${String(theirs.json?.id)}/reverse`,
      {},
    );
    expect(blocked.status).toBe(403);

    const eventClientId = crypto.randomUUID();
    const synced = await api(recorderToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        {
          clientTransactionId: eventClientId,
          type: 'match.event',
          occurredAt: '2026-12-30T09:00:00.000Z',
          payload: { fixtureId: clubA.fixtureAId, playerId: clubA.playerAId, eventCode: 'try_undo' },
        },
      ],
    });
    expect(((synced.json?.results ?? []) as Array<{ status: string }>)[0]?.status).toBe('applied');
    const syncReverse = await api(recorderToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        {
          clientTransactionId: crypto.randomUUID(),
          type: 'match.event.reversal',
          occurredAt: '2026-12-30T09:01:00.000Z',
          payload: { reversesClientTransactionId: eventClientId },
        },
      ],
    });
    expect(((syncReverse.json?.results ?? []) as Array<{ status: string }>)[0]?.status).toBe('applied');

    const otherClientId = crypto.randomUUID();
    const other = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        {
          clientTransactionId: otherClientId,
          type: 'match.event',
          occurredAt: '2026-12-30T09:02:00.000Z',
          payload: { fixtureId: clubA.fixtureAId, playerId: clubA.playerAId, eventCode: 'try_undo' },
        },
      ],
    });
    expect(((other.json?.results ?? []) as Array<{ status: string }>)[0]?.status).toBe('applied');
    const syncBlocked = await api(recorderToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        {
          clientTransactionId: crypto.randomUUID(),
          type: 'match.event.reversal',
          occurredAt: '2026-12-30T09:03:00.000Z',
          payload: { reversesClientTransactionId: otherClientId },
        },
      ],
    });
    expect(((syncBlocked.json?.results ?? []) as Array<{ status: string }>)[0]?.status).toBe('rejected');
  });

  it('backfills performance permissions onto roles and custom membership grants', async () => {
    const pool = new pg.Pool({ connectionString: embedded.connectionString });
    pool.on('error', () => undefined);
    try {
      await pool.query(`
        DELETE FROM role_permissions
        WHERE permission_id IN (SELECT id FROM permissions WHERE key LIKE 'performance.%')
      `);
      await pool.query(`
        DELETE FROM membership_permissions
        WHERE permission_id IN (SELECT id FROM permissions WHERE key LIKE 'performance.%')
      `);

      const custom = await pool.query<{ membership_id: string; tenant_id: string }>(
        `SELECT m.id AS membership_id, m.tenant_id
         FROM memberships m
         INNER JOIN users u ON u.id = m.user_id
         WHERE u.email = 'positions@cluberp.local'`,
      );
      const membership = custom.rows[0]!;
      const playersView = await pool.query<{ id: string }>(`SELECT id FROM permissions WHERE key = 'players.view'`);
      await pool.query(`DELETE FROM membership_permissions WHERE membership_id = $1`, [membership.membership_id]);
      await pool.query(`INSERT INTO membership_permissions (tenant_id, membership_id, permission_id) VALUES ($1, $2, $3)`, [
        membership.tenant_id,
        membership.membership_id,
        playersView.rows[0]!.id,
      ]);

      const sql = fs.readFileSync(path.resolve(here, '../../drizzle/0003_performance_engine.sql'), 'utf8');
      for (const statement of sql.split(/-->\s*statement-breakpoint/g).map((part) => part.trim()).filter(Boolean)) {
        await pool.query(statement);
      }

      const roleGrant = await pool.query(
        `SELECT r.key AS role_key, p.key AS permission_key
         FROM role_permissions rp
         INNER JOIN roles r ON r.id = rp.role_id
         INNER JOIN permissions p ON p.id = rp.permission_id
         WHERE r.tenant_id = $1 AND p.key LIKE 'performance.%'
         ORDER BY r.key, p.key`,
        [clubA.tenantId],
      );
      expect(roleGrant.rows).toEqual(
        expect.arrayContaining([
          { role_key: 'admin', permission_key: 'performance.administer' },
          { role_key: 'admin', permission_key: 'performance.view' },
          { role_key: 'editor', permission_key: 'performance.create' },
          { role_key: 'auditor', permission_key: 'performance.view' },
        ]),
      );

      const membershipGrant = await pool.query(
        `SELECT p.key
         FROM membership_permissions mp
         INNER JOIN permissions p ON p.id = mp.permission_id
         WHERE mp.membership_id = $1 AND p.key LIKE 'performance.%'
         ORDER BY p.key`,
        [membership.membership_id],
      );
      expect(membershipGrant.rows.map((row) => row.key)).toEqual(['performance.view']);
    } finally {
      await pool.end();
    }
  });
});

async function seedClub(slug: string, name: string, adminEmail: string): Promise<ClubFixture> {
  const { withTransaction } = await import('../db/tenant-tx.js');
  const { newId, normalizeEmail } = await import('../lib/ids.js');
  const { provisionTenant } = await import('../services/provision.js');
  const { tenants } = await import('../db/schema/tenants.js');
  const { users } = await import('../db/schema/users.js');
  const { memberships } = await import('../db/schema/rbac.js');
  const { fixtures, injuries, players, squads } = await import('../db/schema/rugby.js');

  return withTransaction(async (tx) => {
    const tenantId = newId();
    await tx.insert(tenants).values({ id: tenantId, name, slug });
    const roles = await provisionTenant(tx, tenantId, name);
    const adminUserId = newId();
    await tx.insert(users).values({
      id: adminUserId,
      email: adminEmail,
      emailNormalized: normalizeEmail(adminEmail),
      passwordHash,
      displayName: `${name} Admin`,
      emailVerifiedAt: new Date(),
    });
    await tx.insert(memberships).values({
      id: newId(),
      tenantId,
      userId: adminUserId,
      roleId: roles.admin,
    });
    const squadAId = newId();
    const squadBId = newId();
    await tx.insert(squads).values([
      { id: squadAId, tenantId, code: 'SQD-0001', name: 'Squad A' },
      { id: squadBId, tenantId, code: 'SQD-0002', name: 'Squad B' },
    ]);
    const playerAId = newId();
    const playerBId = newId();
    await tx.insert(players).values([
      {
        id: playerAId,
        tenantId,
        code: 'PLY-0001',
        firstName: 'Nimal',
        lastName: 'Perera',
        squadId: squadAId,
        searchText: 'nimal perera',
        medicalNotes: 'Asthma',
      },
      {
        id: playerBId,
        tenantId,
        code: 'PLY-0002',
        firstName: 'Kamal',
        lastName: 'Silva',
        squadId: squadBId,
        searchText: 'kamal silva',
      },
    ]);
    const fixtureAId = newId();
    const fixtureBId = newId();
    await tx.insert(fixtures).values([
      { id: fixtureAId, tenantId, squadId: squadAId, kickoffAt: new Date('2026-06-10T15:00:00Z'), status: 'scheduled' },
      { id: fixtureBId, tenantId, squadId: squadBId, kickoffAt: new Date('2026-06-11T15:00:00Z'), status: 'scheduled' },
    ]);
    await tx.insert(injuries).values({
      id: newId(),
      tenantId,
      playerId: playerAId,
      occurredOn: '2026-05-01',
      severity: 'minor',
      notes: 'Ankle',
      status: 'open',
    });
    return {
      tenantId,
      adminToken: '',
      adminUserId,
      squadAId,
      squadBId,
      playerAId,
      playerBId,
      fixtureAId,
      fixtureBId,
    };
  });
}

async function seedAssignedCoach(club: ClubFixture) {
  const { withTransaction } = await import('../db/tenant-tx.js');
  const { newId, normalizeEmail } = await import('../lib/ids.js');
  const { users } = await import('../db/schema/users.js');
  const { memberships, roles } = await import('../db/schema/rbac.js');
  const { staff, staffSquads } = await import('../db/schema/rugby.js');
  const { and, eq } = await import('drizzle-orm');
  const { getDb } = await import('../db/client.js');

  const db = getDb();
  const [editor] = await db
    .select()
    .from(roles)
    .where(and(eq(roles.tenantId, club.tenantId), eq(roles.key, 'editor')))
    .limit(1);
  const userId = newId();
  await withTransaction(async (tx) => {
    await tx.insert(users).values({
      id: userId,
      email: 'coach-a@cluberp.local',
      emailNormalized: normalizeEmail('coach-a@cluberp.local'),
      passwordHash,
      displayName: 'Coach A',
      emailVerifiedAt: new Date(),
    });
    await tx.insert(memberships).values({
      id: newId(),
      tenantId: club.tenantId,
      userId,
      roleId: editor!.id,
      squadScope: 'assigned',
    });
    const staffId = newId();
    await tx.insert(staff).values({
      id: staffId,
      tenantId: club.tenantId,
      code: 'STF-0001',
      firstName: 'Coach',
      lastName: 'A',
      userId,
      searchText: 'coach a',
    });
    await tx.insert(staffSquads).values({ tenantId: club.tenantId, staffId, squadId: club.squadAId });
  });
}

async function seedCustomUser(club: ClubFixture, email: string, displayName: string, keys: string[]) {
  const { withTransaction } = await import('../db/tenant-tx.js');
  const { newId, normalizeEmail } = await import('../lib/ids.js');
  const { users } = await import('../db/schema/users.js');
  const { membershipPermissions, memberships, permissions, roles } = await import('../db/schema/rbac.js');
  const { and, eq } = await import('drizzle-orm');
  const { getDb } = await import('../db/client.js');
  const db = getDb();
  const [editor] = await db
    .select()
    .from(roles)
    .where(and(eq(roles.tenantId, club.tenantId), eq(roles.key, 'editor')))
    .limit(1);
  const catalog = await db.select().from(permissions);
  const userId = newId();
  const membershipId = newId();
  await withTransaction(async (tx) => {
    await tx.insert(users).values({
      id: userId,
      email,
      emailNormalized: normalizeEmail(email),
      passwordHash,
      displayName,
      emailVerifiedAt: new Date(),
    });
    await tx.insert(memberships).values({
      id: membershipId,
      tenantId: club.tenantId,
      userId,
      roleId: editor!.id,
    });
    for (const key of keys) {
      const permission = catalog.find((row) => row.key === key);
      if (!permission) continue;
      await tx.insert(membershipPermissions).values({
        tenantId: club.tenantId,
        membershipId,
        permissionId: permission.id,
      });
    }
  });
}

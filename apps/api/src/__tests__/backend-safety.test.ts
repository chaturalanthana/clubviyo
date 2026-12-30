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
  sessionAId: string;
  sessionBId: string;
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
let editorMedicalToken: string;

async function api(
  token: string,
  tenantId: string,
  method: string,
  pathname: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> | null }> {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      [TENANT_HEADER]: tenantId,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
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

describe('backend safety', () => {
  beforeAll(async () => {
    embedded = await startEmbeddedPostgres();
    process.env.DATABASE_URL = embedded.connectionString;
    const { runMigrations } = await import('../db/migrate.js');
    await runMigrations(embedded.connectionString);
    passwordHash = await argon2.hash('ClubERP!club1');
    clubA = await seedClub('club-a', 'Club A', 'admin-a@cluberp.local');
    clubB = await seedClub('club-b', 'Club B', 'admin-b@cluberp.local');
    coachToken = await seedAssignedCoach(clubA);
    mediclessToken = await seedMediclessEditor(clubA);
    editorMedicalToken = await seedMedicalEditor(clubA);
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
    editorMedicalToken = await login('medic@cluberp.local', 'ClubERP!club1');
  }, 60_000);

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())));
    const { closeDb } = await import('../db/client.js');
    await closeDb();
    await embedded?.stop();
  });

  it('blocks cross-club attendance and match-result access', async () => {
    const read = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/training/${clubB.sessionBId}/attendance`);
    expect(read.status).toBe(404);

    const write = await api(clubA.adminToken, clubA.tenantId, 'PUT', `/v1/training/${clubB.sessionBId}/attendance`, {
      records: [{ playerId: clubA.playerAId, status: 'present' }],
    });
    expect(write.status).toBe(404);

    const clubBAttendance = await api(
      clubB.adminToken,
      clubB.tenantId,
      'GET',
      `/v1/training/${clubB.sessionBId}/attendance`,
    );
    expect(clubBAttendance.status).toBe(200);
    expect(clubBAttendance.json?.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ playerId: clubB.playerBId, status: 'present' })]),
    );

    const result = await api(clubA.adminToken, clubA.tenantId, 'POST', `/v1/fixtures/${clubB.fixtureBId}/result`, {
      homeScore: 9,
      awayScore: 0,
    });
    expect(result.status).toBe(404);

    const fixtures = await api(clubB.adminToken, clubB.tenantId, 'GET', '/v1/fixtures');
    const items = (fixtures.json?.items ?? []) as Array<{
      id: string;
      status: string;
      result: { homeScore: number } | null;
    }>;
    const fixture = items.find((row) => row.id === clubB.fixtureBId);
    expect(fixture?.result?.homeScore).toBe(3);
    expect(fixture?.status).toBe('played');
  });

  it('enforces assigned squad scope on squad-bound data', async () => {
    const players = await api(coachToken, clubA.tenantId, 'GET', '/v1/players');
    expect(players.status).toBe(200);
    const ids = ((players.json?.items ?? []) as Array<{ id: string }>).map((row) => row.id);
    expect(ids).toContain(clubA.playerAId);
    expect(ids).not.toContain(clubA.playerBId);

    const hidden = await api(coachToken, clubA.tenantId, 'GET', `/v1/players/${clubA.playerBId}`);
    expect(hidden.status).toBe(404);

    const attendance = await api(coachToken, clubA.tenantId, 'GET', `/v1/training/${clubA.sessionBId}/attendance`);
    expect(attendance.status).toBe(404);

    const ownAttendance = await api(coachToken, clubA.tenantId, 'GET', `/v1/training/${clubA.sessionAId}/attendance`);
    expect(ownAttendance.status).toBe(200);

    const squads = await api(coachToken, clubA.tenantId, 'GET', '/v1/squads');
    expect(((squads.json?.items ?? []) as Array<{ id: string }>).map((row) => row.id)).toEqual([clubA.squadAId]);
  });

  it('redacts medical notes, guardian details and injuries without medical.view', async () => {
    const adminView = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/players/${clubA.playerAId}`);
    expect(adminView.status).toBe(200);
    expect(adminView.json?.medicalNotes).toBe('Asthma');
    expect(adminView.json?.guardianName).toBe('Guardian A');
    expect((adminView.json?.injuries as unknown[]).length).toBeGreaterThan(0);

    const redacted = await api(mediclessToken, clubA.tenantId, 'GET', `/v1/players/${clubA.playerAId}`);
    expect(redacted.status).toBe(200);
    expect(redacted.json?.medicalNotes).toBeNull();
    expect(redacted.json?.guardianName).toBeNull();
    expect(redacted.json?.guardianPhone).toBeNull();
    expect(redacted.json?.familyMembers).toEqual([]);
    expect(redacted.json?.injuries).toEqual([]);

    const list = await api(mediclessToken, clubA.tenantId, 'GET', '/v1/players');
    const row = ((list.json?.items ?? []) as Array<{ id: string; medicalNotes: unknown; guardianName: unknown }>).find(
      (item) => item.id === clubA.playerAId,
    );
    expect(row?.medicalNotes).toBeNull();
    expect(row?.guardianName).toBeNull();
  });

  it('preserves medical data when a user without medical.edit updates a player', async () => {
    const update = await api(mediclessToken, clubA.tenantId, 'PATCH', `/v1/players/${clubA.playerAId}`, {
      firstName: 'Nimal',
      lastName: 'Updated',
      medicalNotes: 'wiped',
      guardianName: 'Nobody',
      familyMembers: [],
    });
    expect(update.status).toBe(200);
    expect(update.json?.lastName).toBe('Updated');
    expect(update.json?.medicalNotes).toBeNull();

    const stored = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/players/${clubA.playerAId}`);
    expect(stored.json?.lastName).toBe('Updated');
    expect(stored.json?.medicalNotes).toBe('Asthma');
    expect(stored.json?.guardianName).toBe('Guardian A');
    expect(stored.json?.familyMembers).toEqual([
      expect.objectContaining({ name: 'Guardian A', phone: '0770000001' }),
    ]);

    const medicUpdate = await api(editorMedicalToken, clubA.tenantId, 'PATCH', `/v1/players/${clubA.playerAId}`, {
      firstName: 'Nimal',
      lastName: 'Updated',
      medicalNotes: 'Cleared to train',
      guardianName: 'Guardian A',
      guardianPhone: '0770000001',
    });
    expect(medicUpdate.status).toBe(200);
    expect(medicUpdate.json?.medicalNotes).toBe('Cleared to train');
  });

  it('backfills medical permissions onto roles and custom membership grants', async () => {
    const pool = new pg.Pool({ connectionString: embedded.connectionString });
    try {
      await pool.query(`
        DELETE FROM role_permissions
        WHERE permission_id IN (SELECT id FROM permissions WHERE key IN ('medical.view', 'medical.edit'))
      `);
      await pool.query(`
        DELETE FROM membership_permissions
        WHERE permission_id IN (SELECT id FROM permissions WHERE key IN ('medical.view', 'medical.edit'))
      `);

      const custom = await pool.query<{ membership_id: string; tenant_id: string }>(
        `SELECT m.id AS membership_id, m.tenant_id
         FROM memberships m
         INNER JOIN users u ON u.id = m.user_id
         WHERE u.email = 'nomed@cluberp.local'`,
      );
      const membership = custom.rows[0]!;
      const playersView = await pool.query<{ id: string }>(`SELECT id FROM permissions WHERE key = 'players.view'`);
      await pool.query(`DELETE FROM membership_permissions WHERE membership_id = $1`, [membership.membership_id]);
      await pool.query(
        `INSERT INTO membership_permissions (tenant_id, membership_id, permission_id) VALUES ($1, $2, $3)`,
        [membership.tenant_id, membership.membership_id, playersView.rows[0]!.id],
      );

      const sql = fs.readFileSync(path.resolve(here, '../../drizzle/0002_backend_safety.sql'), 'utf8');
      for (const statement of sql.split(/-->\s*statement-breakpoint/g).map((part) => part.trim()).filter(Boolean)) {
        await pool.query(statement);
      }

      const roleGrant = await pool.query(
        `SELECT r.key AS role_key, p.key AS permission_key
         FROM role_permissions rp
         INNER JOIN roles r ON r.id = rp.role_id
         INNER JOIN permissions p ON p.id = rp.permission_id
         WHERE r.tenant_id = $1 AND p.key IN ('medical.view', 'medical.edit')
         ORDER BY r.key, p.key`,
        [clubA.tenantId],
      );
      expect(roleGrant.rows).toEqual(
        expect.arrayContaining([
          { role_key: 'admin', permission_key: 'medical.edit' },
          { role_key: 'admin', permission_key: 'medical.view' },
          { role_key: 'editor', permission_key: 'medical.edit' },
          { role_key: 'auditor', permission_key: 'medical.view' },
        ]),
      );

      const membershipGrant = await pool.query(
        `SELECT p.key
         FROM membership_permissions mp
         INNER JOIN permissions p ON p.id = mp.permission_id
         WHERE mp.membership_id = $1 AND p.key LIKE 'medical.%'
         ORDER BY p.key`,
        [membership.membership_id],
      );
      expect(membershipGrant.rows.map((row) => row.key)).toEqual(['medical.view']);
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
  const { fixtures, injuries, matchResults, players, squads, trainingAttendance, trainingSessions } = await import(
    '../db/schema/rugby.js'
  );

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
        guardianName: 'Guardian A',
        guardianPhone: '0770000001',
        familyMembers: [{ id: 'fam-1', name: 'Guardian A', relationship: 'Father', phone: '0770000001', email: '' }],
      },
      {
        id: playerBId,
        tenantId,
        code: 'PLY-0002',
        firstName: 'Kamal',
        lastName: 'Silva',
        squadId: squadBId,
        searchText: 'kamal silva',
        medicalNotes: 'Allergy',
        guardianName: 'Guardian B',
      },
    ]);
    const sessionAId = newId();
    const sessionBId = newId();
    await tx.insert(trainingSessions).values([
      { id: sessionAId, tenantId, squadId: squadAId, startsAt: new Date('2026-06-01T10:00:00Z') },
      { id: sessionBId, tenantId, squadId: squadBId, startsAt: new Date('2026-06-02T10:00:00Z') },
    ]);
    await tx.insert(trainingAttendance).values([
      { tenantId, sessionId: sessionAId, playerId: playerAId, status: 'present' },
      { tenantId, sessionId: sessionBId, playerId: playerBId, status: 'present' },
    ]);
    const fixtureAId = newId();
    const fixtureBId = newId();
    await tx.insert(fixtures).values([
      { id: fixtureAId, tenantId, squadId: squadAId, kickoffAt: new Date('2026-06-10T15:00:00Z'), status: 'played' },
      { id: fixtureBId, tenantId, squadId: squadBId, kickoffAt: new Date('2026-06-11T15:00:00Z'), status: 'played' },
    ]);
    await tx.insert(matchResults).values([
      { fixtureId: fixtureAId, tenantId, homeScore: 1, awayScore: 0 },
      { fixtureId: fixtureBId, tenantId, homeScore: 3, awayScore: 1 },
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
      sessionAId,
      sessionBId,
      fixtureAId,
      fixtureBId,
    };
  });
}

async function seedAssignedCoach(club: ClubFixture): Promise<string> {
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
  return '';
}

async function seedMediclessEditor(club: ClubFixture): Promise<string> {
  return seedCustomUser(club, 'nomed@cluberp.local', 'No Medical', [
    'players.view',
    'players.edit',
    'players.create',
    'squads.view',
    'training.view',
    'training.edit',
    'fixtures.view',
    'fixtures.edit',
    'injuries.view',
  ]);
}

async function seedMedicalEditor(club: ClubFixture): Promise<string> {
  return seedCustomUser(club, 'medic@cluberp.local', 'Medic', [
    'players.view',
    'players.edit',
    'medical.view',
    'medical.edit',
  ]);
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
  return '';
}

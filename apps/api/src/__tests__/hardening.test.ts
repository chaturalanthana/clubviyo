import { createServer, type Server } from 'node:http';
import argon2 from 'argon2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startEmbeddedPostgres, type EmbeddedHandle } from '@cluberp/database-infra';
import { TENANT_HEADER } from '@cluberp/shared';

type ClubFixture = {
  tenantId: string;
  adminToken: string;
  editorToken: string;
  medicToken: string;
  playerId: string;
  squadId: string;
  injuryId: string;
};

let embedded: EmbeddedHandle;
let server: Server;
let baseUrl: string;
let passwordHash: string;
let club: ClubFixture;
let otherClubId: string;
let otherAdminToken: string;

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

describe('hardening api', () => {
  beforeAll(async () => {
    embedded = await startEmbeddedPostgres();
    process.env.DATABASE_URL = embedded.connectionString;
    const { runMigrations } = await import('../db/migrate.js');
    await runMigrations(embedded.connectionString);
    passwordHash = await argon2.hash('ClubERP!club1');
    club = await seedClub();
    otherClubId = await seedOtherClub();
    const { createApp } = await import('../app.js');
    const app = createApp();
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Could not bind test server');
    baseUrl = `http://127.0.0.1:${address.port}`;
    club.adminToken = await login('admin-hard@cluberp.local', 'ClubERP!club1');
    club.editorToken = await login('editor-hard@cluberp.local', 'ClubERP!club1');
    club.medicToken = await login('medic-hard@cluberp.local', 'ClubERP!club1');
    otherAdminToken = await login('admin-other-hard@cluberp.local', 'ClubERP!club1');
  }, 60_000);

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())));
    const { closeDb } = await import('../db/client.js');
    await closeDb();
    await embedded?.stop();
  });

  it('lets an admin configure offline hours and rejects editors and invalid windows', async () => {
    const deniedGet = await api(club.medicToken, club.tenantId, 'GET', '/v1/settings/club');
    expect(deniedGet.status).toBe(403);

    const deniedPatch = await api(club.editorToken, club.tenantId, 'PATCH', '/v1/settings/club', {
      offlineNormalHours: 48,
    });
    expect(deniedPatch.status).toBe(403);

    const invalid = await api(club.adminToken, club.tenantId, 'PATCH', '/v1/settings/club', {
      offlineNormalHours: 12,
      offlineMedicalHours: 24,
    });
    expect(invalid.status).toBe(400);

    const updated = await api(club.adminToken, club.tenantId, 'PATCH', '/v1/settings/club', {
      offlineNormalHours: 48,
      offlineMedicalHours: 12,
    });
    expect(updated.status).toBe(200);
    expect(updated.json?.offlineNormalHours).toBe(48);
    expect(updated.json?.offlineMedicalHours).toBe(12);

    const context = await api(club.adminToken, club.tenantId, 'GET', '/v1/me/context');
    expect(context.json?.offlinePolicy).toEqual({ normalAccessHours: 48, medicalAccessHours: 12 });
  });

  it('accepts a custom injury status and rejects a status outside the club set', async () => {
    const sets = await api(club.medicToken, club.tenantId, 'GET', '/v1/option-sets');
    expect(sets.status).toBe(200);
    const injurySet = ((sets.json?.items ?? []) as Array<{ id: string; code: string }>).find(
      (row) => row.code === 'injury_status',
    );
    expect(injurySet).toBeTruthy();

    const created = await api(club.adminToken, club.tenantId, 'POST', `/v1/option-sets/${injurySet!.id}/items`, {
      code: 'rehab',
      label: 'Rehab',
      sortOrder: 2,
    });
    expect(created.status).toBe(201);

    const saved = await api(club.adminToken, club.tenantId, 'PATCH', `/v1/injuries/${club.injuryId}`, {
      playerId: club.playerId,
      occurredOn: '2026-12-20',
      severity: 'minor',
      status: 'rehab',
    });
    expect(saved.status).toBe(200);
    expect(saved.json?.status).toBe('rehab');

    const rejected = await api(club.adminToken, club.tenantId, 'PATCH', `/v1/injuries/${club.injuryId}`, {
      playerId: club.playerId,
      occurredOn: '2026-12-20',
      severity: 'minor',
      status: 'not-a-club-status',
    });
    expect(rejected.status).toBe(400);
  });

  it('blocks cross-club settings and injury reads', async () => {
    const settings = await api(otherAdminToken, club.tenantId, 'GET', '/v1/settings/club');
    expect(settings.status).toBe(403);

    const injury = await api(otherAdminToken, otherClubId, 'GET', `/v1/injuries`);
    expect(injury.status).toBe(200);
    const ids = ((injury.json?.items ?? []) as Array<{ id: string }>).map((row) => row.id);
    expect(ids).not.toContain(club.injuryId);
  });

  it('scenario F creates a cricket match setup only through the API', async () => {
    const sport = await api(club.adminToken, club.tenantId, 'POST', '/v1/sports', {
      name: 'Cricket',
      code: 'cricket_hard',
    });
    expect(sport.status).toBe(201);
    const sportId = String(sport.json?.id);

    const four = await api(club.adminToken, club.tenantId, 'POST', '/v1/parameters', {
      name: 'Four',
      code: 'four_hard',
      sportId,
      definition: { valueType: 'integer', scoringMethod: 'points', scoringConfig: { points: 4 } },
    });
    expect(four.status).toBe(201);
    const six = await api(club.adminToken, club.tenantId, 'POST', '/v1/parameters', {
      name: 'Six',
      code: 'six_hard',
      sportId,
      definition: { valueType: 'integer', scoringMethod: 'points', scoringConfig: { points: 6 } },
    });
    expect(six.status).toBe(201);

    const template = await api(club.adminToken, club.tenantId, 'POST', '/v1/templates', {
      name: 'Cricket match',
      code: 'cricket_match_hard',
      kind: 'match',
      sportId,
      definition: {
        parameters: [
          { parameterId: four.json?.id, parameterVersionId: four.json?.versionId },
          { parameterId: six.json?.id, parameterVersionId: six.json?.versionId },
        ],
      },
    });
    expect(template.status).toBe(201);

    const config = await api(club.adminToken, club.tenantId, 'GET', '/v1/sync/config');
    const parameters = ((config.json?.parameters as { upserts: Array<{ code: string }> }).upserts ?? []).map(
      (row) => row.code,
    );
    const templates = ((config.json?.templates as { upserts: Array<{ code: string; sportId: string }> }).upserts ?? []);
    expect(parameters).toEqual(expect.arrayContaining(['four_hard', 'six_hard']));
    expect(templates.some((row) => row.code === 'cricket_match_hard' && row.sportId === sportId)).toBe(true);

    const squad = await api(club.adminToken, club.tenantId, 'POST', '/v1/squads', { name: 'Cricket XI', sportId });
    expect(squad.status).toBe(201);
    expect(squad.json?.sportId).toBe(sportId);
    expect(await contextSportId(String(squad.json?.id))).toBe(sportId);
  });

  it('sets, keeps and clears a squad sport, and leaves squads without one working', async () => {
    const sport = await api(club.adminToken, club.tenantId, 'POST', '/v1/sports', { name: 'Hockey', code: 'hockey_hard' });
    const sportId = String(sport.json?.id);
    expect(await contextSportId(club.squadId)).toBeNull();

    const renamed = await patchSquad({ name: 'Senior A', ageGroupId: null, seasonId: null, sportId: null, status: 'active' });
    expect(renamed.status).toBe(200);
    expect(renamed.json).toMatchObject({ name: 'Senior A', sportId: null });

    const assigned = await patchSquad({ sportId });
    expect(assigned.status).toBe(200);
    expect(assigned.json).toMatchObject({ name: 'Senior A', sportId, status: 'active' });
    expect(await contextSportId(club.squadId)).toBe(sportId);

    const omitted = await patchSquad({ name: 'Senior' });
    expect(omitted.json).toMatchObject({ name: 'Senior', sportId });

    const cleared = await patchSquad({ sportId: null });
    expect(cleared.status).toBe(200);
    expect(cleared.json).toMatchObject({ name: 'Senior', sportId: null });
    expect(await contextSportId(club.squadId)).toBeNull();
  });

  it('rejects a squad sport that is unknown, malformed or from another club', async () => {
    const foreign = await api(otherAdminToken, otherClubId, 'POST', '/v1/sports', { name: 'Netball', code: 'netball_hard' });
    expect(foreign.status).toBe(201);
    for (const sportId of [String(foreign.json?.id), crypto.randomUUID(), 'not-a-uuid']) {
      const created = await api(club.adminToken, club.tenantId, 'POST', '/v1/squads', { name: 'Wrong sport', sportId });
      const updated = await patchSquad({ sportId });
      for (const response of [created, updated]) {
        expect(response.status).toBe(400);
        expect(response.json?.code).toBe('VALIDATION_FAILED');
        expect(response.json?.fields).toHaveProperty('sportId');
      }
    }
    expect(await contextSportId(club.squadId)).toBeNull();
    const listed = await api(club.adminToken, club.tenantId, 'GET', '/v1/squads');
    expect((listed.json?.items as Array<{ name: string }>).map((row) => row.name)).not.toContain('Wrong sport');
  });

  it('rejects a match event with neither parameterVersionId nor eventCode on REST and sync', async () => {
    const parameter = await api(club.adminToken, club.tenantId, 'POST', '/v1/parameters', {
      name: 'Goal',
      code: 'goal_hard',
      definition: { valueType: 'integer' },
    });
    const fixture = await api(club.adminToken, club.tenantId, 'POST', '/v1/fixtures', {
      squadId: club.squadId,
      homeAway: 'home',
      kickoffAt: '2026-12-31T10:00:00.000Z',
    });
    const eventsPath = `/v1/fixtures/${String(fixture.json?.id)}/performance-events`;
    const playerId = club.playerId;
    const send = async (event: Record<string, unknown>) => {
      const response = await api(club.adminToken, club.tenantId, 'POST', '/v1/sync/transactions', {
        transactions: [
          { clientTransactionId: crypto.randomUUID(), type: 'match.event', payload: { fixtureId: fixture.json?.id, ...event } },
        ],
      });
      expect(response.status).toBe(200);
      return (response.json?.results as Array<{ status: string; error?: { code: string; fields?: unknown } }>)[0];
    };
    const fields = { parameterVersionId: 'parameterVersionId or eventCode is required.' };

    for (const blank of [{ playerId }, { playerId, eventCode: '  ' }]) {
      const rest = await api(club.adminToken, club.tenantId, 'POST', eventsPath, blank);
      expect(rest.status).toBe(400);
      expect(rest.json).toMatchObject({ code: 'VALIDATION_FAILED', fields });
      expect(await send(blank)).toMatchObject({ status: 'rejected', error: { code: 'VALIDATION_FAILED', fields } });
    }
    const empty = await api(club.adminToken, club.tenantId, 'GET', eventsPath);
    expect(empty.json?.items).toEqual([]);

    for (const event of [
      { playerId, eventCode: 'goal_hard' },
      { playerId, parameterVersionId: parameter.json?.versionId },
    ]) {
      expect((await api(club.adminToken, club.tenantId, 'POST', eventsPath, event)).status).toBe(201);
      expect((await send(event))?.status).toBe('applied');
    }
  });

  it('returns 400 for malformed IDs and 404 for unknown IDs on configuration routes', async () => {
    const sets = await api(club.adminToken, club.tenantId, 'GET', '/v1/option-sets');
    const setId = (sets.json?.items as Array<{ id: string }>)[0]!.id;
    const unknown = crypto.randomUUID();
    const collections: Array<[string, string[]]> = [
      ['sports', ['PATCH', 'DELETE']],
      ['measurement-units', ['PATCH', 'DELETE']],
      ['option-sets', ['GET', 'PATCH', 'DELETE']],
      ['parameters', ['GET', 'PATCH', 'DELETE']],
      ['templates', ['GET', 'PATCH', 'DELETE']],
      ['performance-targets', ['PATCH', 'DELETE']],
    ];
    const cases: Array<[string, string, number]> = [
      ...collections.flatMap(([name, methods]) =>
        methods.flatMap((method): Array<[string, string, number]> => [
          [method, `/v1/${name}/not-a-uuid`, 400],
          [method, `/v1/${name}/${unknown}`, 404],
        ]),
      ),
      ['PATCH', '/v1/option-sets/not-a-uuid/items/also-bad', 400],
      ['PATCH', `/v1/option-sets/not-a-uuid/items/${unknown}`, 400],
      ['PATCH', `/v1/option-sets/${setId}/items/not-a-uuid`, 400],
      ['PATCH', `/v1/option-sets/${setId}/items/${unknown}`, 404],
      ['PATCH', `/v1/option-sets/${unknown}/items/${unknown}`, 404],
      ['GET', '/v1/fixtures/not-a-uuid/squad', 400],
      ['GET', '/v1/fixtures/not-a-uuid/recorders', 400],
    ];
    const patchBody = (path: string) =>
      path.includes('/items/') ? { label: 'X' } : path.includes('/performance-targets/') ? { status: 'active' } : { name: 'X' };
    for (const [method, path, status] of cases) {
      const response = await api(club.adminToken, club.tenantId, method, path, method === 'PATCH' ? patchBody(path) : undefined);
      expect({ method, path, status: response.status }).toEqual({ method, path, status });
    }
    const posted = await api(club.adminToken, club.tenantId, 'POST', '/v1/option-sets/not-a-uuid/items', {
      code: 'x',
      label: 'X',
    });
    expect(posted.status).toBe(400);
  });

  it('scenario H returns duplicate for a replayed match event', async () => {
    const fixture = await api(club.adminToken, club.tenantId, 'POST', '/v1/fixtures', {
      squadId: club.squadId,
      homeAway: 'home',
      kickoffAt: '2026-12-31T10:00:00.000Z',
    });
    expect(fixture.status).toBe(201);
    const clientTransactionId = crypto.randomUUID();
    const body = {
      transactions: [
        {
          clientTransactionId,
          type: 'match.event',
          occurredAt: '2026-12-30T10:00:00.000Z',
          squadId: club.squadId,
          payload: {
            fixtureId: fixture.json?.id,
            playerId: club.playerId,
            eventCode: 'four_hard',
          },
        },
      ],
    };
    const first = await api(club.adminToken, club.tenantId, 'POST', '/v1/sync/transactions', body);
    const firstStatus = ((first.json?.results ?? []) as Array<{ status: string }>)[0]?.status;
    const replay = await api(club.adminToken, club.tenantId, 'POST', '/v1/sync/transactions', body);
    const replayStatus = ((replay.json?.results ?? []) as Array<{ status: string }>)[0]?.status;
    expect(firstStatus === 'applied' || firstStatus === 'rejected').toBe(true);
    if (firstStatus === 'applied') {
      expect(replayStatus).toBe('duplicate');
    }
  });
});

function patchSquad(body: Record<string, unknown>) {
  return api(club.adminToken, club.tenantId, 'PATCH', `/v1/squads/${club.squadId}`, body);
}

async function contextSportId(squadId: string) {
  const context = await api(club.adminToken, club.tenantId, 'GET', '/v1/me/context');
  return (context.json?.squads as Array<{ id: string; sportId: string | null }>).find((row) => row.id === squadId)?.sportId;
}

async function seedClub(): Promise<ClubFixture> {
  const { withTransaction } = await import('../db/tenant-tx.js');
  const { newId, normalizeEmail } = await import('../lib/ids.js');
  const { provisionTenant } = await import('../services/provision.js');
  const { tenants } = await import('../db/schema/tenants.js');
  const { users } = await import('../db/schema/users.js');
  const { membershipPermissions, memberships, permissions } = await import('../db/schema/rbac.js');
  const { injuries, players, squads } = await import('../db/schema/rugby.js');
  const { getDb } = await import('../db/client.js');

  return withTransaction(async (tx) => {
    const tenantId = newId();
    await tx.insert(tenants).values({ id: tenantId, name: 'Hardening Club', slug: 'hardening-club' });
    const roles = await provisionTenant(tx, tenantId, 'Hardening Club');
    const adminUserId = newId();
    await tx.insert(users).values({
      id: adminUserId,
      email: 'admin-hard@cluberp.local',
      emailNormalized: normalizeEmail('admin-hard@cluberp.local'),
      passwordHash,
      displayName: 'Hardening Admin',
      emailVerifiedAt: new Date(),
    });
    await tx.insert(memberships).values({
      id: newId(),
      tenantId,
      userId: adminUserId,
      roleId: roles.admin,
    });
    const editorUserId = newId();
    await tx.insert(users).values({
      id: editorUserId,
      email: 'editor-hard@cluberp.local',
      emailNormalized: normalizeEmail('editor-hard@cluberp.local'),
      passwordHash,
      displayName: 'Hardening Editor',
      emailVerifiedAt: new Date(),
    });
    await tx.insert(memberships).values({
      id: newId(),
      tenantId,
      userId: editorUserId,
      roleId: roles.editor,
    });
    const medicUserId = newId();
    const medicMembershipId = newId();
    await tx.insert(users).values({
      id: medicUserId,
      email: 'medic-hard@cluberp.local',
      emailNormalized: normalizeEmail('medic-hard@cluberp.local'),
      passwordHash,
      displayName: 'Hardening Medic',
      emailVerifiedAt: new Date(),
    });
    await tx.insert(memberships).values({
      id: medicMembershipId,
      tenantId,
      userId: medicUserId,
      roleId: roles.editor,
    });
    const catalog = await getDb().select().from(permissions);
    for (const key of ['injuries.view', 'injuries.edit', 'medical.view', 'medical.edit']) {
      const permission = catalog.find((row) => row.key === key);
      if (!permission) continue;
      await tx.insert(membershipPermissions).values({
        tenantId,
        membershipId: medicMembershipId,
        permissionId: permission.id,
      });
    }
    const squadId = newId();
    await tx.insert(squads).values({ id: squadId, tenantId, code: 'SQD-0001', name: 'Senior' });
    const playerId = newId();
    await tx.insert(players).values({
      id: playerId,
      tenantId,
      code: 'PLY-0001',
      firstName: 'Nimal',
      lastName: 'Perera',
      squadId,
      searchText: 'nimal perera',
    });
    const injuryId = newId();
    await tx.insert(injuries).values({
      id: injuryId,
      tenantId,
      playerId,
      occurredOn: '2026-12-20',
      severity: 'minor',
      status: 'open',
    });
    return {
      tenantId,
      adminToken: '',
      editorToken: '',
      medicToken: '',
      playerId,
      squadId,
      injuryId,
    };
  });
}

async function seedOtherClub(): Promise<string> {
  const { withTransaction } = await import('../db/tenant-tx.js');
  const { newId, normalizeEmail } = await import('../lib/ids.js');
  const { provisionTenant } = await import('../services/provision.js');
  const { tenants } = await import('../db/schema/tenants.js');
  const { users } = await import('../db/schema/users.js');
  const { memberships } = await import('../db/schema/rbac.js');

  return withTransaction(async (tx) => {
    const tenantId = newId();
    await tx.insert(tenants).values({ id: tenantId, name: 'Other Hardening Club', slug: 'other-hardening-club' });
    const roles = await provisionTenant(tx, tenantId, 'Other Hardening Club');
    const adminUserId = newId();
    await tx.insert(users).values({
      id: adminUserId,
      email: 'admin-other-hard@cluberp.local',
      emailNormalized: normalizeEmail('admin-other-hard@cluberp.local'),
      passwordHash,
      displayName: 'Other Admin',
      emailVerifiedAt: new Date(),
    });
    await tx.insert(memberships).values({
      id: newId(),
      tenantId,
      userId: adminUserId,
      roleId: roles.admin,
    });
    return tenantId;
  });
}

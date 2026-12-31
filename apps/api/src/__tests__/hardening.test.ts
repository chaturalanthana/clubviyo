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

  it('scenario F sets up cricket for a club, and allows no sport but the one in club settings', async () => {
    const setSport = async (sportMode: string) => {
      const saved = await api(club.adminToken, club.tenantId, 'PATCH', '/v1/settings/club', { sportMode });
      expect(saved.status).toBe(200);
      const [sport, ...others] = await clubSports();
      expect(others).toEqual([]);
      expect(sport).toMatchObject({ code: sportMode, status: 'active' });
      return sport!.id;
    };
    const pull = async (since?: string) => {
      const query = since ? `?since=${encodeURIComponent(since)}` : '';
      const { json } = await api(club.adminToken, club.tenantId, 'GET', `/v1/sync/config${query}`);
      type Rows = { ids: string[]; upserts: Array<{ id: string }> };
      return json as unknown as { nextCursor: string; sports: Rows; parameters: Rows; templates: Rows };
    };
    const listed = async (path: string) => {
      const { json } = await api(club.adminToken, club.tenantId, 'GET', path);
      return (json?.items as Array<{ id: string }>).map((row) => row.id);
    };

    const rugbyId = (await clubSports())[0]!.id;
    const cricketId = await setSport('cricket');
    expect(await contextSportId(club.squadId)).toBe(cricketId);

    const four = await api(club.adminToken, club.tenantId, 'POST', '/v1/parameters', {
      name: 'Four',
      code: 'four_hard',
      definition: { valueType: 'integer', scoringMethod: 'points', scoringConfig: { points: 4 } },
    });
    expect(four.status).toBe(201);
    expect(four.json?.sportId).toBe(cricketId);
    const parameterId = String(four.json?.id);
    const template = await api(club.adminToken, club.tenantId, 'POST', '/v1/templates', {
      name: 'Cricket match',
      code: 'cricket_match_hard',
      kind: 'match',
      sportId: cricketId,
      definition: { parameters: [{ parameterId, parameterVersionId: four.json?.versionId }] },
    });
    expect(template.status).toBe(201);
    expect(template.json?.sportId).toBe(cricketId);
    const templateId = String(template.json?.id);
    const target = await api(club.adminToken, club.tenantId, 'POST', '/v1/performance-targets', { parameterId, targetValue: 3 });
    expect(target.json?.sportId).toBe(cricketId);
    const targetId = String(target.json?.id);
    const squad = await api(club.adminToken, club.tenantId, 'POST', '/v1/squads', { name: 'Cricket XI' });
    expect(squad.status).toBe(201);
    expect(await contextSportId(String(squad.json?.id))).toBe(cricketId);

    for (const [method, path, body] of [
      ['POST', '/v1/squads', { name: 'Rugby XV' }],
      ['PATCH', `/v1/squads/${club.squadId}`, {}],
      ['POST', '/v1/parameters', { name: 'Try', definition: { valueType: 'integer' } }],
      ['PATCH', `/v1/parameters/${parameterId}`, {}],
      ['POST', '/v1/templates', { name: 'Rugby', kind: 'match', definition: { parameters: [{ parameterId }] } }],
      ['PATCH', `/v1/templates/${templateId}`, {}],
      ['POST', '/v1/performance-targets', { parameterId }],
      ['PATCH', `/v1/performance-targets/${targetId}`, {}],
    ] as const) {
      const response = await api(club.adminToken, club.tenantId, method, path, { ...body, sportId: rugbyId });
      expect({ method, path, status: response.status }).toEqual({ method, path, status: 400 });
      expect(response.json?.message).toBe('This club is set up for Cricket only.');
      expect(response.json?.fields).toHaveProperty('sportId');
    }

    const cricketPull = await pull();
    expect(cricketPull.sports.ids).toEqual([cricketId]);
    expect(cricketPull.parameters.ids).toContain(parameterId);
    expect(cricketPull.templates.ids).toContain(templateId);

    expect(await setSport('rugby')).toBe(rugbyId);
    expect(await contextSportId(club.squadId)).toBe(rugbyId);
    expect(await listed('/v1/parameters')).not.toContain(parameterId);
    expect(await listed('/v1/templates')).not.toContain(templateId);
    expect(await listed('/v1/performance-targets')).not.toContain(targetId);
    const mixed = await api(club.adminToken, club.tenantId, 'POST', '/v1/templates', {
      name: 'Mixed',
      kind: 'match',
      definition: { parameters: [{ parameterId }] },
    });
    expect(mixed.status).toBe(400);
    expect(mixed.json?.fields).toHaveProperty('parameterId');
    const rugbyPull = await pull(cricketPull.nextCursor);
    expect(rugbyPull.sports.ids).toEqual([rugbyId]);
    expect(rugbyPull.sports.upserts.map((row) => row.id)).toEqual([rugbyId]);
    expect(rugbyPull.parameters.ids).not.toContain(parameterId);
    expect(rugbyPull.templates.ids).not.toContain(templateId);

    // Switching back brings the cricket setup back, and phones that dropped it are sent it again.
    expect(await setSport('cricket')).toBe(cricketId);
    expect(await listed('/v1/performance-targets')).toContain(targetId);
    const again = await pull(rugbyPull.nextCursor);
    expect(again.sports.upserts.map((row) => row.id)).toEqual([cricketId]);
    expect(again.parameters.upserts.map((row) => row.id)).toContain(parameterId);
    expect(again.templates.upserts.map((row) => row.id)).toContain(templateId);
    await setSport('rugby');
  });

  it('gives a squad the club sport whether or not the request names it', async () => {
    const sportId = (await clubSports())[0]!.id;
    expect(await contextSportId(club.squadId)).toBe(sportId);
    for (const body of [{ name: 'Senior A', sportId: null }, { sportId }, { name: 'Senior' }]) {
      const saved = await patchSquad(body);
      expect(saved.status).toBe(200);
      expect(saved.json).toMatchObject({ ...body, sportId });
    }
  });

  it('rejects a squad sport that is unknown, malformed or from another club', async () => {
    const own = (await clubSports())[0]!.id;
    const foreign = await api(otherAdminToken, otherClubId, 'GET', '/v1/sports');
    const foreignId = (foreign.json?.items as Array<{ id: string }>)[0]!.id;
    for (const sportId of [foreignId, crypto.randomUUID(), 'not-a-uuid']) {
      const created = await api(club.adminToken, club.tenantId, 'POST', '/v1/squads', { name: 'Wrong sport', sportId });
      const updated = await patchSquad({ sportId });
      for (const response of [created, updated]) {
        expect(response.status).toBe(400);
        expect(response.json?.code).toBe('VALIDATION_FAILED');
        expect(response.json?.fields).toHaveProperty('sportId');
      }
    }
    expect(await contextSportId(club.squadId)).toBe(own);
    const listed = await api(club.adminToken, club.tenantId, 'GET', '/v1/squads');
    expect((listed.json?.items as Array<{ name: string }>).map((row) => row.name)).not.toContain('Wrong sport');
  });

  it('has no way to add, change or remove a sport directly', async () => {
    const [sport] = await clubSports();
    for (const [method, path] of [
      ['POST', '/v1/sports'],
      ['PATCH', `/v1/sports/${sport!.id}`],
      ['DELETE', `/v1/sports/${sport!.id}`],
    ] as const) {
      const response = await api(club.adminToken, club.tenantId, method, path, method === 'DELETE' ? undefined : { name: 'Netball' });
      expect({ method, status: response.status }).toEqual({ method, status: 404 });
    }
    expect(await clubSports()).toEqual([sport]);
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

async function clubSports() {
  const { json } = await api(club.adminToken, club.tenantId, 'GET', '/v1/sports');
  return json?.items as Array<{ id: string; code: string; status: string }>;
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

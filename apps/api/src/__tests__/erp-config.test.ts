import { createServer, type Server } from 'node:http';
import argon2 from 'argon2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startEmbeddedPostgres, type EmbeddedHandle } from '@cluberp/database-infra';
import { TENANT_HEADER } from '@cluberp/shared';

type ClubFixture = {
  tenantId: string;
  adminToken: string;
  adminUserId: string;
  editorUserId: string;
  playerId: string;
  squadId: string;
};

let embedded: EmbeddedHandle;
let server: Server;
let baseUrl: string;
let passwordHash: string;
let club: ClubFixture;
let editorToken: string;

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

describe('erp config api', () => {
  beforeAll(async () => {
    embedded = await startEmbeddedPostgres();
    process.env.DATABASE_URL = embedded.connectionString;
    const { runMigrations } = await import('../db/migrate.js');
    await runMigrations(embedded.connectionString);
    passwordHash = await argon2.hash('ClubERP!club1');
    club = await seedClub();
    const { createApp } = await import('../app.js');
    const app = createApp();
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Could not bind test server');
    baseUrl = `http://127.0.0.1:${address.port}`;
    club.adminToken = await login('admin-erp@cluberp.local', 'ClubERP!club1');
    editorToken = await login('editor-erp@cluberp.local', 'ClubERP!club1');
  }, 60_000);

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())));
    const { closeDb } = await import('../db/client.js');
    await closeDb();
    await embedded?.stop();
  });

  it('lets an admin set squad scope and rejects editors', async () => {
    const listed = await api(club.adminToken, club.tenantId, 'GET', '/v1/users?limit=20&offset=0');
    expect(listed.status).toBe(200);
    const editor = ((listed.json?.items ?? []) as Array<{ id: string; squadScope: string; permissions: string[] }>).find(
      (row) => row.id === club.editorUserId,
    );
    expect(editor?.squadScope).toBe('all');
    expect(editor?.permissions).toEqual(expect.arrayContaining(['medical.view', 'performance.view']));

    const denied = await api(editorToken, club.tenantId, 'PATCH', `/v1/users/${club.editorUserId}`, {
      squadScope: 'assigned',
    });
    expect(denied.status).toBe(403);

    const updated = await api(club.adminToken, club.tenantId, 'PATCH', `/v1/users/${club.editorUserId}`, {
      squadScope: 'assigned',
    });
    expect(updated.status).toBe(200);

    const after = await api(club.adminToken, club.tenantId, 'GET', '/v1/users?limit=20&offset=0');
    const scoped = ((after.json?.items ?? []) as Array<{ id: string; squadScope: string }>).find(
      (row) => row.id === club.editorUserId,
    );
    expect(scoped?.squadScope).toBe('assigned');

    const context = await api(editorToken, club.tenantId, 'GET', '/v1/me/context');
    expect((context.json?.membership as { squadScope: string }).squadScope).toBe('assigned');
  });

  it('keeps player photos and documents when a partial edit omits them', async () => {
    const photo = Buffer.from('keep-photo').toString('base64');
    const documents = [
      {
        id: 'doc-keep',
        name: 'ID',
        category: 'id',
        mimeType: 'image/png',
        size: 4,
        dataUrl: 'data:image/png;base64,xx',
        uploadedAt: '2026-01-01',
      },
    ];
    const saved = await api(club.adminToken, club.tenantId, 'PATCH', `/v1/players/${club.playerId}`, {
      firstName: 'Nimal',
      lastName: 'Perera',
      squadId: club.squadId,
      photoData: `data:image/png;base64,${photo}`,
      documents,
    });
    expect(saved.status).toBe(200);

    const partial = await api(club.adminToken, club.tenantId, 'PATCH', `/v1/players/${club.playerId}`, {
      firstName: 'Nimal',
      lastName: 'Silva',
      squadId: club.squadId,
    });
    expect(partial.status).toBe(200);

    const detail = await api(club.adminToken, club.tenantId, 'GET', `/v1/players/${club.playerId}`);
    expect(detail.json?.lastName).toBe('Silva');
    expect(String(detail.json?.photoData ?? '')).toContain('data:image/png');
    expect(detail.json?.documents).toEqual(documents);
  });

  it('gives each club read-only default units and lets it add its own', async () => {
    type Unit = { id: string; code: string; name: string; symbol: string; status: string; isDefault: boolean };
    const units = async () =>
      (await api(club.adminToken, club.tenantId, 'GET', '/v1/measurement-units')).json?.items as Unit[];
    const { DEFAULT_UNITS } = await import('../services/provision.js');
    const defaults = (await units()).filter((row) => row.isDefault);
    expect(defaults.map(({ code, name, symbol }) => ({ code, name, symbol }))).toEqual(
      [...DEFAULT_UNITS].sort((a, b) => a.name.localeCompare(b.name)),
    );

    // Clubs that existed before the defaults get the same list from the migration.
    const { readFileSync } = await import('node:fs');
    const migration = readFileSync(new URL('../../drizzle/0010_default_units.sql', import.meta.url), 'utf8');
    expect([...migration.matchAll(/\('([^']+)', '([^']+)', '([^']+)'\)/g)].map(([, code, name, symbol]) => ({ code, name, symbol }))).toEqual(
      DEFAULT_UNITS,
    );

    const path = `/v1/measurement-units/${defaults[0]!.id}`;
    for (const [method, body] of [
      ['PATCH', { name: 'Changed' }],
      ['DELETE', undefined],
    ] as const) {
      const response = await api(club.adminToken, club.tenantId, method, path, body);
      expect({ method, status: response.status }).toEqual({ method, status: 403 });
      expect(response.json?.message).toBe('Default units cannot be changed. Add a new unit instead.');
    }
    expect((await units()).filter((row) => row.isDefault)).toEqual(defaults);

    const added = await api(club.adminToken, club.tenantId, 'POST', '/v1/measurement-units', { name: 'Watt', symbol: 'W' });
    expect(added.status).toBe(201);
    expect(added.json?.isDefault).toBe(false);
    const own = `/v1/measurement-units/${String(added.json?.id)}`;
    expect((await api(club.adminToken, club.tenantId, 'PATCH', own, { name: 'Watts' })).json?.name).toBe('Watts');
    const inUse = await api(club.adminToken, club.tenantId, 'POST', '/v1/parameters', {
      name: 'Power',
      definition: { valueType: 'number', unitId: added.json?.id },
    });
    expect(inUse.status).toBe(201);
    const kept = await api(club.adminToken, club.tenantId, 'DELETE', own);
    expect(kept.status).toBe(200);
    expect(kept.json).toMatchObject({ id: added.json?.id, status: 'inactive' });

    const unused = await api(club.adminToken, club.tenantId, 'POST', '/v1/measurement-units', { name: 'Lap', symbol: 'lap' });
    const unusedId = String(unused.json?.id);
    expect((await api(club.adminToken, club.tenantId, 'DELETE', `/v1/measurement-units/${unusedId}`)).status).toBe(204);
    expect((await units()).map((row) => row.id)).not.toContain(unusedId);
    const pulled = await api(club.adminToken, club.tenantId, 'GET', '/v1/sync/config');
    expect((pulled.json?.measurementUnits as { ids: string[] }).ids).not.toContain(unusedId);
    const again = await api(club.adminToken, club.tenantId, 'POST', '/v1/measurement-units', { name: 'Lap', symbol: 'lap' });
    expect(again.status).toBe(201);
  });

  it('saves options on the parameter and keeps the options of earlier versions', async () => {
    type Option = { id: string; code: string; label: string; score: number | null };
    const optionsOf = (json: Record<string, unknown> | null) =>
      (json?.currentVersion as { options: Option[] }).options.map(({ code, label, score }) => ({ code, label, score }));
    const write = (method: string, path: string, body: unknown) => api(club.adminToken, club.tenantId, method, path, body);
    const setItems = async (id: unknown) => {
      const { json } = await api(club.adminToken, club.tenantId, 'GET', `/v1/option-sets/${String(id)}`);
      return (json?.items as Option[]).map((row) => row.label);
    };

    const created = await write('POST', '/v1/parameters', {
      name: 'Tackle quality',
      definition: {
        valueType: 'option',
        scoringMethod: 'option_map',
        options: [{ label: 'Poor', score: 0 }, { label: 'Good', score: 60 }, { label: '½', score: 80 }],
      },
    });
    expect(created.status).toBe(201);
    expect(optionsOf(created.json)).toEqual([
      { code: 'poor', label: 'Poor', score: 0 },
      { code: 'good', label: 'Good', score: 60 },
      { code: 'option_3', label: '½', score: 80 },
    ]);

    const path = `/v1/parameters/${String(created.json?.id)}`;
    const updated = await write('PATCH', path, {
      definition: {
        valueType: 'option',
        scoringMethod: 'option_map',
        options: [{ label: 'Excellent', score: 100 }, { code: 'good', label: 'Solid', score: 70 }, { label: 'Good', score: 60 }],
      },
    });
    expect(updated.status).toBe(200);
    expect(updated.json?.version).toBe(2);
    expect(optionsOf(updated.json)).toEqual([
      { code: 'excellent', label: 'Excellent', score: 100 },
      { code: 'good', label: 'Solid', score: 70 },
      { code: 'good_2', label: 'Good', score: 60 },
    ]);
    expect(await setItems(created.json?.optionSetId)).toEqual(['Poor', 'Good', '½']);

    const pull = await api(club.adminToken, club.tenantId, 'GET', '/v1/sync/config');
    const synced = (pull.json?.optionSets as { upserts: Array<{ id: string; items: Option[] }> }).upserts;
    expect(synced.find((row) => row.id === updated.json?.optionSetId)?.items.map((row) => row.label)).toEqual(['Excellent', 'Solid', 'Good']);

    for (const definition of [
      { valueType: 'option' },
      { valueType: 'rating', options: [] },
      { valueType: 'option', options: [{ label: 'Same' }, { label: 'same' }] },
      { valueType: 'number', options: [{ label: 'One' }] },
    ]) {
      const rejected = await write('PATCH', path, { definition });
      expect({ definition, status: rejected.status }).toEqual({ definition, status: 400 });
    }
    expect((await api(club.adminToken, club.tenantId, 'GET', path)).json?.version).toBe(2);
  });

  it('returns a conflict field message when a configuration code is already used', async () => {
    const unit = await api(club.adminToken, club.tenantId, 'POST', '/v1/measurement-units', {
      name: 'Runs',
      code: 'runs',
      symbol: 'r',
    });
    expect(unit.status).toBe(201);
    const optionSet = await api(club.adminToken, club.tenantId, 'POST', '/v1/option-sets', {
      name: 'Dismissals',
      code: 'dismissal',
    });
    expect(optionSet.status).toBe(201);
    const optionSetId = String(optionSet.json?.id);
    const item = await api(club.adminToken, club.tenantId, 'POST', `/v1/option-sets/${optionSetId}/items`, {
      code: 'lbw',
      label: 'LBW',
    });
    expect(item.status).toBe(201);
    const parameter = await api(club.adminToken, club.tenantId, 'POST', '/v1/parameters', {
      name: 'Runs scored',
      code: 'runs_scored',
      definition: { valueType: 'integer' },
    });
    expect(parameter.status).toBe(201);
    const template = await api(club.adminToken, club.tenantId, 'POST', '/v1/templates', {
      name: 'Batting',
      code: 'cricket_batting',
      kind: 'assessment',
      definition: { parameters: [{ parameterId: String(parameter.json?.id) }] },
    });
    expect(template.status).toBe(201);

    const duplicates = [
      await api(club.adminToken, club.tenantId, 'POST', '/v1/measurement-units', {
        name: 'Runs again',
        code: 'runs',
        symbol: 'r',
      }),
      await api(club.adminToken, club.tenantId, 'POST', '/v1/option-sets', { name: 'Dismissals again', code: 'dismissal' }),
      await api(club.adminToken, club.tenantId, 'POST', `/v1/option-sets/${optionSetId}/items`, {
        code: 'lbw',
        label: 'LBW again',
      }),
      await api(club.adminToken, club.tenantId, 'POST', '/v1/parameters', {
        name: 'Runs scored again',
        code: 'runs_scored',
        definition: { valueType: 'integer' },
      }),
      await api(club.adminToken, club.tenantId, 'POST', '/v1/templates', {
        name: 'Batting again',
        code: 'cricket_batting',
        kind: 'assessment',
        definition: { parameters: [{ parameterId: String(parameter.json?.id) }] },
      }),
    ];

    for (const duplicate of duplicates) {
      expect(duplicate.status).toBe(409);
      expect(duplicate.json?.code).toBe('CONFLICT');
      expect(duplicate.json?.fields).toEqual({ code: 'This code is already used.' });
    }
  });
});

async function seedClub(): Promise<ClubFixture> {
  const { withTransaction } = await import('../db/tenant-tx.js');
  const { newId, normalizeEmail } = await import('../lib/ids.js');
  const { provisionTenant } = await import('../services/provision.js');
  const { tenants } = await import('../db/schema/tenants.js');
  const { users } = await import('../db/schema/users.js');
  const { memberships } = await import('../db/schema/rbac.js');
  const { players, squads } = await import('../db/schema/rugby.js');

  return withTransaction(async (tx) => {
    const tenantId = newId();
    await tx.insert(tenants).values({ id: tenantId, name: 'ERP Club', slug: 'erp-club' });
    const createdRoles = await provisionTenant(tx, tenantId, 'ERP Club');
    const adminUserId = newId();
    await tx.insert(users).values({
      id: adminUserId,
      email: 'admin-erp@cluberp.local',
      emailNormalized: normalizeEmail('admin-erp@cluberp.local'),
      passwordHash,
      displayName: 'ERP Admin',
      emailVerifiedAt: new Date(),
    });
    await tx.insert(memberships).values({
      id: newId(),
      tenantId,
      userId: adminUserId,
      roleId: createdRoles.admin,
    });
    const editorUserId = newId();
    await tx.insert(users).values({
      id: editorUserId,
      email: 'editor-erp@cluberp.local',
      emailNormalized: normalizeEmail('editor-erp@cluberp.local'),
      passwordHash,
      displayName: 'ERP Editor',
      emailVerifiedAt: new Date(),
    });
    await tx.insert(memberships).values({
      id: newId(),
      tenantId,
      userId: editorUserId,
      roleId: createdRoles.editor,
    });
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
    return { tenantId, adminToken: '', adminUserId, editorUserId, playerId, squadId };
  });
}

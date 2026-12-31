import { createServer, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { expect } from 'vitest';
import { startEmbeddedPostgres, type EmbeddedHandle } from '@cluberp/database-infra';
import { TENANT_HEADER } from '@cluberp/shared';

export type Json = Record<string, unknown>;
export type ApiResult = { status: number; json: Json | null };
export type Club = {
  tenantId: string;
  token: string;
  userId: string;
  squadId: string;
  sportId: string;
  unitId: string;
  optionSetId: string;
  optionItemId: string;
  parameterId: string;
  templateId: string;
  templateVersionId: string;
  playerId: string;
  fixtureId: string;
  sessionId: string;
  injuryId: string;
  seasonId: string;
  positionId: string;
  ageGroupId: string;
  venueId: string;
  competitionId: string;
  opponentId: string;
  injuryTypeId: string;
  targetId: string;
};
/** name, method, path, body, expected status, expected `fields` key */
export type Case = [string, string, string, unknown, number, string?];

const PASSWORD = 'ClubERP!club1';

let embedded: EmbeddedHandle;
let server: Server;
let baseUrl: string;
let passwordHash: string;
export let club: Club;
export let other: Club;

export async function send(
  method: string,
  pathname: string,
  body?: unknown,
  options: { club?: Club; raw?: string; tenantId?: string } = {},
): Promise<ApiResult> {
  const as = options.club ?? club;
  const payload = options.raw ?? (body === undefined ? undefined : JSON.stringify(body));
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      authorization: `Bearer ${as.token}`,
      [TENANT_HEADER]: options.tenantId ?? as.tenantId,
      ...(payload !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: payload,
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
}

export async function login(email: string, password = PASSWORD): Promise<ApiResult> {
  const response = await fetch(`${baseUrl}/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return { status: response.status, json: (await response.json()) as Json };
}

export async function create(as: Club, pathname: string, body: unknown): Promise<string> {
  const result = await send('POST', pathname, body, { club: as });
  if (result.status !== 201) throw new Error(`POST ${pathname}: ${result.status} ${JSON.stringify(result.json)}`);
  return String(result.json?.id);
}

export async function checkCases(cases: Case[]) {
  const actual: string[] = [];
  const expected: string[] = [];
  for (const [name, method, pathname, body, status, field] of cases) {
    const result = await send(method, pathname, body);
    const code = status === 404 ? 'NOT_FOUND' : status === 409 ? 'CONFLICT' : 'VALIDATION_FAILED';
    const fields = (result.json?.fields ?? {}) as Record<string, string>;
    expected.push(`${name}: ${status} ${code}${field ? ` ${field}` : ''}`);
    actual.push(
      `${name}: ${result.status} ${String(result.json?.code)}${field ? ` ${field in fields ? field : JSON.stringify(fields)}` : ''}`,
    );
  }
  expect(actual).toEqual(expected);
}

export async function sync(type: string, payload: Json, extra: Json = {}) {
  const good = {
    clientTransactionId: randomUUID(),
    type: 'availability.upsert',
    payload: { playerId: club.playerId, status: 'available', effectiveOn: '2026-12-01' },
  };
  const result = await send('POST', '/v1/sync/transactions', {
    transactions: [{ clientTransactionId: randomUUID(), type, payload, ...extra }, good],
  });
  const results = (result.json?.results ?? []) as Array<{ status: string; error?: { code: string; fields?: Json } }>;
  return { status: result.status, bad: results[0], good: results[1] };
}

/** Starts the API on a scratch database with two seeded clubs, `club` and `other`. */
export async function startTwoClubs() {
  embedded = await startEmbeddedPostgres();
  process.env.DATABASE_URL = embedded.connectionString;
  const { runMigrations } = await import('../../db/migrate.js');
  await runMigrations(embedded.connectionString);
  passwordHash = await argon2.hash(PASSWORD);
  const { createApp } = await import('../../app.js');
  server = createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not bind test server');
  baseUrl = `http://127.0.0.1:${address.port}`;
  club = await seedClub('valid');
  other = await seedClub('other');
}

export async function stopTwoClubs() {
  await new Promise<void>((resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())));
  const { closeDb } = await import('../../db/client.js');
  await closeDb();
  await embedded?.stop();
}

async function seedClub(slug: string): Promise<Club> {
  const { withTransaction } = await import('../../db/tenant-tx.js');
  const { newId, normalizeEmail } = await import('../../lib/ids.js');
  const { provisionTenant } = await import('../../services/provision.js');
  const { tenants } = await import('../../db/schema/tenants.js');
  const { users } = await import('../../db/schema/users.js');
  const { memberships } = await import('../../db/schema/rbac.js');
  const email = `admin-${slug}@cluberp.local`;
  const tenantId = newId();
  const userId = newId();
  await withTransaction(async (tx) => {
    await tx.insert(tenants).values({ id: tenantId, name: `${slug} club`, slug: `${slug}-club` });
    const roles = await provisionTenant(tx, tenantId, `${slug} club`);
    await tx.insert(users).values({
      id: userId,
      email,
      emailNormalized: normalizeEmail(email),
      passwordHash,
      displayName: `${slug} admin`,
      emailVerifiedAt: new Date(),
    });
    await tx.insert(memberships).values({ id: newId(), tenantId, userId, roleId: roles.admin });
  });

  const { json } = await login(email);
  const seeded = { tenantId, userId, token: json?.accessToken } as Club;

  seeded.seasonId = await create(seeded, '/v1/seasons', { name: '2026', startDate: '2026-01-01', endDate: '2026-12-31' });
  seeded.positionId = await create(seeded, '/v1/player-positions', { name: 'Opener' });
  seeded.ageGroupId = await create(seeded, '/v1/age-groups', { name: 'Under 99' });
  seeded.venueId = await create(seeded, '/v1/venues', { name: 'Main ground' });
  seeded.competitionId = await create(seeded, '/v1/competitions', { name: 'League' });
  seeded.opponentId = await create(seeded, '/v1/opposition-teams', { name: 'Rivals' });
  seeded.injuryTypeId = await create(seeded, '/v1/injury-types', { name: 'Sprain test' });
  const sports = await send('GET', '/v1/sports', undefined, { club: seeded });
  seeded.sportId = (sports.json?.items as Array<{ id: string }>)[0]!.id;
  seeded.unitId = await create(seeded, '/v1/measurement-units', { name: 'Runs', code: 'runs_test', symbol: 'r' });
  seeded.optionSetId = await create(seeded, '/v1/option-sets', { name: 'Shots', code: 'shots_test' });
  seeded.optionItemId = await create(seeded, `/v1/option-sets/${seeded.optionSetId}/items`, { code: 'drive', label: 'Drive' });
  seeded.parameterId = await create(seeded, '/v1/parameters', {
    name: 'Runs scored',
    code: 'runs_scored_test',
    definition: { valueType: 'number', scoringMethod: 'points', scoringConfig: { points: 2 } },
  });
  const template = await send(
    'POST',
    '/v1/templates',
    { name: 'Batting', kind: 'assessment', definition: { parameters: [{ parameterId: seeded.parameterId }] } },
    { club: seeded },
  );
  seeded.templateId = String(template.json?.id);
  seeded.templateVersionId = String(template.json?.versionId);
  seeded.targetId = await create(seeded, '/v1/performance-targets', { parameterId: seeded.parameterId, targetValue: 10 });
  seeded.squadId = await create(seeded, '/v1/squads', { name: 'Senior' });
  seeded.playerId = await create(seeded, '/v1/players', { firstName: 'Nimal', lastName: 'Perera', squadId: seeded.squadId });
  seeded.fixtureId = await create(seeded, '/v1/fixtures', {
    homeAway: 'home',
    kickoffAt: '2027-01-10T10:00:00.000Z',
    squadId: seeded.squadId,
  });
  seeded.sessionId = await create(seeded, '/v1/training', { squadId: seeded.squadId, startsAt: '2027-01-05T10:00:00.000Z' });
  seeded.injuryId = await create(seeded, '/v1/injuries', {
    playerId: seeded.playerId,
    occurredOn: '2026-12-20',
    severity: 'minor',
  });
  return seeded;
}

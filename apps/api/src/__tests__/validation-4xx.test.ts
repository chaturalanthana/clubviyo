import { createServer, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startEmbeddedPostgres, type EmbeddedHandle } from '@cluberp/database-infra';
import { TENANT_HEADER } from '@cluberp/shared';

type Json = Record<string, unknown>;
type ApiResult = { status: number; json: Json | null };
type Club = {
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
type Case = [string, string, string, unknown, number, string?];

const PASSWORD = 'ClubERP!club1';
const TOO_BIG = 100_000_000;
const TOO_BIG_INT = 2_147_483_648;

let embedded: EmbeddedHandle;
let server: Server;
let baseUrl: string;
let passwordHash: string;
let club: Club;
let other: Club;

async function send(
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

async function create(as: Club, pathname: string, body: unknown): Promise<string> {
  const result = await send('POST', pathname, body, { club: as });
  if (result.status !== 201) throw new Error(`POST ${pathname}: ${result.status} ${JSON.stringify(result.json)}`);
  return String(result.json?.id);
}

async function checkCases(cases: Case[]) {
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

async function sync(type: string, payload: Json, extra: Json = {}) {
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

describe('player 360 invalid requests', () => {
  beforeAll(async () => {
    embedded = await startEmbeddedPostgres();
    process.env.DATABASE_URL = embedded.connectionString;
    const { runMigrations } = await import('../db/migrate.js');
    await runMigrations(embedded.connectionString);
    passwordHash = await argon2.hash(PASSWORD);
    const { createApp } = await import('../app.js');
    server = createServer(createApp());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Could not bind test server');
    baseUrl = `http://127.0.0.1:${address.port}`;
    club = await seedClub('valid');
    other = await seedClub('other');
  }, 60_000);

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())));
    const { closeDb } = await import('../db/client.js');
    await closeDb();
    await embedded?.stop();
  });

  it('validates the coaching dashboard squad', async () => {
    await checkCases([
      ['malformed', 'GET', '/v1/coaching/dashboard?squadId=not-a-uuid', undefined, 400, 'squadId'],
      ['missing', 'GET', '/v1/coaching/dashboard', undefined, 400, 'squadId'],
      ['unknown', 'GET', `/v1/coaching/dashboard?squadId=${randomUUID()}`, undefined, 404],
      ['another club', 'GET', `/v1/coaching/dashboard?squadId=${other.squadId}`, undefined, 404],
      ['player list filter', 'GET', '/v1/players?filter[squadId]=not-a-uuid', undefined, 400, 'filter[squadId]'],
      ['player list offset', 'GET', '/v1/players?offset=1e30', undefined, 400],
    ]);
    const malformed = await send('GET', '/v1/coaching/dashboard?squadId=not-a-uuid');
    expect(malformed.json?.message).toBe('squadId must be a valid ID.');
    expect((await send('GET', `/v1/coaching/dashboard?squadId=${club.squadId}`)).status).toBe(200);
  });

  it('requires a name or code when updating a sport, unit or option set', async () => {
    const paths = [
      `/v1/sports/${club.sportId}`,
      `/v1/measurement-units/${club.unitId}`,
      `/v1/option-sets/${club.optionSetId}`,
    ];
    for (const path of paths) {
      await checkCases([
        [`${path} status only`, 'PATCH', path, { status: 'inactive' }, 400, 'name'],
        [`${path} empty`, 'PATCH', path, {}, 400, 'name'],
        [`${path} blank name`, 'PATCH', path, { name: '  ' }, 400, 'name'],
      ]);
      const rejected = await send('PATCH', path, { status: 'inactive' });
      expect(rejected.json?.message).toBe('Name or code is required.');
      const named = await send('PATCH', path, { name: 'Renamed', status: 'active' });
      expect(named.status).toBe(200);
      expect(named.json?.name).toBe('Renamed');
      const coded = await send('PATCH', path, { code: 'renamed_code' });
      expect(coded.status).toBe(200);
      expect(coded.json).toMatchObject({ name: 'Renamed', code: 'renamed_code', status: 'active' });
    }
  });

  it('rejects a performance target sport that is unknown or belongs to another club', async () => {
    const target = `/v1/performance-targets/${club.targetId}`;
    const base = { parameterId: club.parameterId };
    const before = await send('GET', '/v1/performance-targets');
    await checkCases([
      ['create unknown', 'POST', '/v1/performance-targets', { ...base, sportId: randomUUID() }, 400, 'sportId'],
      ['create other club', 'POST', '/v1/performance-targets', { ...base, sportId: other.sportId }, 400, 'sportId'],
      ['update unknown', 'PATCH', target, { sportId: randomUUID() }, 400, 'sportId'],
      ['update other club', 'PATCH', target, { sportId: other.sportId }, 400, 'sportId'],
    ]);
    expect((await send('GET', '/v1/performance-targets')).json).toEqual(before.json);

    const own = await send('PATCH', target, { sportId: club.sportId });
    expect(own.status).toBe(200);
    expect(own.json?.sportId).toBe(club.sportId);
    const kept = await send('PATCH', target, { targetValue: 12 });
    expect(kept.json?.sportId).toBe(club.sportId);
    const cleared = await send('PATCH', target, { sportId: null });
    expect(cleared.json?.sportId).toBeNull();
  });

  it('rejects other invalid performance target values', async () => {
    const target = `/v1/performance-targets/${club.targetId}`;
    const base = { parameterId: club.parameterId };
    await checkCases([
      ['unknown squad', 'POST', '/v1/performance-targets', { ...base, squadId: randomUUID() }, 404],
      ['squad from another club', 'POST', '/v1/performance-targets', { ...base, squadId: other.squadId }, 404],
      ['update squad from another club', 'PATCH', target, { squadId: other.squadId }, 404],
      ['parameter from another club', 'PATCH', target, { parameterId: other.parameterId }, 400, 'parameterId'],
      ['target too large', 'POST', '/v1/performance-targets', { ...base, targetValue: TOO_BIG }, 400, 'targetValue'],
      ['min too small', 'PATCH', target, { minValue: -TOO_BIG }, 400, 'minValue'],
      ['max too large', 'PATCH', target, { maxValue: TOO_BIG }, 400, 'maxValue'],
    ]);
  });

  it('rejects invalid configuration values', async () => {
    const definition = { parameters: [{ parameterId: club.parameterId }, { parameterId: club.parameterId }] };
    await checkCases([
      [
        'option item order',
        'POST',
        `/v1/option-sets/${club.optionSetId}/items`,
        { code: 'big', label: 'Big', sortOrder: TOO_BIG_INT },
        400,
        'sortOrder',
      ],
      [
        'parameter limits',
        'POST',
        '/v1/parameters',
        { name: 'Huge', definition: { valueType: 'number', maxValue: TOO_BIG } },
        400,
      ],
      [
        'template repeats a parameter',
        'POST',
        '/v1/templates',
        { name: 'Twice', kind: 'assessment', definition },
        400,
      ],
      ['template update repeats a parameter', 'PATCH', `/v1/templates/${club.templateId}`, { definition }, 400],
      ['unsupported character', 'POST', '/v1/sports', { name: 'Bad\u0000name', code: 'bad_name' }, 400],
      ['season dates', 'POST', '/v1/seasons', { name: 'S', startDate: 'not-a-date', endDate: '2026-12-31' }, 400, 'startDate'],
      ['season update date', 'PATCH', `/v1/seasons/${club.seasonId}`, { startDate: '2026-02-30' }, 400, 'startDate'],
      ['season update id', 'PATCH', `/v1/seasons/${club.seasonId}`, { id: 'not-a-uuid' }, 400],
      ['season update empty name', 'PATCH', `/v1/seasons/${club.seasonId}`, { name: null }, 400, 'name'],
      ['plan update', 'PATCH', `/v1/membership-plans/${randomUUID()}`, { fee: 'free' }, 400, 'fee'],
    ]);
    const renamed = await send('PATCH', `/v1/seasons/${club.seasonId}`, {
      name: '2027',
      startDate: '2027-01-01',
      endDate: '2027-12-31',
    });
    expect(renamed.status).toBe(200);
    expect(renamed.json).toMatchObject({ name: '2027', startDate: '2027-01-01', endDate: '2027-12-31' });
  });

  it('rejects unknown and other-club references on squads, players, fixtures, training and injuries', async () => {
    const fixture = { homeAway: 'home', kickoffAt: '2027-01-10T10:00:00.000Z', squadId: club.squadId };
    const player = { firstName: 'Nimal', lastName: 'Perera', squadId: club.squadId };
    const training = { squadId: club.squadId, startsAt: '2027-01-10T10:00:00.000Z' };
    const injury = { playerId: club.playerId, occurredOn: '2026-12-20', severity: 'minor' };
    const cases: Case[] = [];
    for (const [label, pick] of [
      ['unknown', () => randomUUID()],
      ['another club', (key: keyof Club) => other[key]],
    ] as Array<[string, (key: keyof Club) => string]>) {
      cases.push(
        [`squad age group ${label}`, 'POST', '/v1/squads', { name: 'A', ageGroupId: pick('ageGroupId') }, 400, 'ageGroupId'],
        [`squad season ${label}`, 'PATCH', `/v1/squads/${club.squadId}`, { seasonId: pick('seasonId') }, 400, 'seasonId'],
        [`player position ${label}`, 'POST', '/v1/players', { ...player, positionId: pick('positionId') }, 400, 'positionId'],
        [
          `roster position ${label}`,
          'PUT',
          `/v1/squads/${club.squadId}/players`,
          { playerIds: [club.playerId], positions: { [club.playerId]: pick('positionId') } },
          400,
          'positionId',
        ],
        [`fixture season ${label}`, 'POST', '/v1/fixtures', { ...fixture, seasonId: pick('seasonId') }, 400, 'seasonId'],
        [`fixture competition ${label}`, 'POST', '/v1/fixtures', { ...fixture, competitionId: pick('competitionId') }, 400, 'competitionId'],
        [`fixture opponent ${label}`, 'PATCH', `/v1/fixtures/${club.fixtureId}`, { ...fixture, opponentId: pick('opponentId') }, 400, 'opponentId'],
        [`fixture venue ${label}`, 'PATCH', `/v1/fixtures/${club.fixtureId}`, { ...fixture, venueId: pick('venueId') }, 400, 'venueId'],
        [`training venue ${label}`, 'POST', '/v1/training', { ...training, venueId: pick('venueId') }, 400, 'venueId'],
        [`injury type ${label}`, 'POST', '/v1/injuries', { ...injury, injuryTypeId: pick('injuryTypeId') }, 400, 'injuryTypeId'],
      );
    }
    await checkCases(cases);

    const saved = await send('PATCH', `/v1/fixtures/${club.fixtureId}`, {
      ...fixture,
      seasonId: club.seasonId,
      competitionId: club.competitionId,
      opponentId: club.opponentId,
      venueId: club.venueId,
    });
    expect(saved.status).toBe(200);
    expect(saved.json).toMatchObject({ venueId: club.venueId, opponentId: club.opponentId });
  });

  it('rejects malformed dates and bodies on coaching records', async () => {
    const fixture = { homeAway: 'home', kickoffAt: '2027-01-10T10:00:00.000Z', squadId: club.squadId };
    const injury = { playerId: club.playerId, occurredOn: '2026-12-20', severity: 'minor' };
    const attendance = { playerId: club.playerId, status: 'present' };
    await checkCases([
      ['player birth date', 'POST', '/v1/players', { firstName: 'A', lastName: 'B', dateOfBirth: 'nope' }, 400, 'dateOfBirth'],
      ['fixture kickoff', 'POST', '/v1/fixtures', { ...fixture, kickoffAt: 'not-a-date' }, 400, 'kickoffAt'],
      ['fixture update without kickoff', 'PATCH', `/v1/fixtures/${club.fixtureId}`, { status: 'cancelled' }, 400, 'kickoffAt'],
      ['fixture update squad', 'PATCH', `/v1/fixtures/${club.fixtureId}`, { ...fixture, squadId: 'nope' }, 400, 'squadId'],
      ['training start', 'POST', '/v1/training', { squadId: club.squadId, startsAt: 'not-a-date' }, 400, 'startsAt'],
      ['injury date', 'POST', '/v1/injuries', { ...injury, occurredOn: 'not-a-date' }, 400, 'occurredOn'],
      ['injury return date', 'POST', '/v1/injuries', { ...injury, expectedReturnOn: '2026-13-01' }, 400, 'expectedReturnOn'],
      ['injury update without player', 'PATCH', `/v1/injuries/${club.injuryId}`, { status: 'open' }, 400, 'playerId'],
      ['injury update date', 'PATCH', `/v1/injuries/${club.injuryId}`, { ...injury, occurredOn: 'not-a-date' }, 400, 'occurredOn'],
      ['injury note date', 'POST', `/v1/injuries/${club.injuryId}/updates`, { recordedAt: 'nope' }, 400, 'recordedAt'],
      [
        'availability date',
        'PUT',
        `/v1/players/${club.playerId}/availability`,
        { status: 'available', effectiveOn: 'not-a-date' },
        400,
        'effectiveOn',
      ],
      [
        'result score',
        'POST',
        `/v1/fixtures/${club.fixtureId}/result`,
        { homeScore: TOO_BIG_INT, awayScore: 0 },
        400,
        'homeScore',
      ],
      [
        'result repeats a player',
        'POST',
        `/v1/fixtures/${club.fixtureId}/result`,
        { homeScore: 1, awayScore: 0, playerIds: [club.playerId, club.playerId] },
        400,
        'playerIds',
      ],
      [
        'match squad repeats a player',
        'PUT',
        `/v1/fixtures/${club.fixtureId}/squad`,
        { players: [{ playerId: club.playerId }, { playerId: club.playerId }] },
        400,
        'players',
      ],
      [
        'recorders repeat a user',
        'PUT',
        `/v1/fixtures/${club.fixtureId}/recorders`,
        { userIds: [club.userId, club.userId] },
        400,
        'userIds',
      ],
    ]);
    expect(
      (await send('PUT', `/v1/training/${club.sessionId}/attendance`, { records: [attendance] })).status,
    ).toBe(200);
    await checkCases([
      [
        'attendance version',
        'PUT',
        `/v1/training/${club.sessionId}/attendance`,
        { records: [{ ...attendance, status: 'absent', expectedUpdatedAt: 'nope' }] },
        400,
        'records',
      ],
    ]);

    const missing = await send('PATCH', `/v1/fixtures/${club.fixtureId}`, { status: 'cancelled' });
    expect(missing.json?.message).toBe('kickoffAt is required.');
    const kickoffOnly = await send('PATCH', `/v1/fixtures/${club.fixtureId}`, {
      kickoffAt: fixture.kickoffAt,
      squadId: club.squadId,
    });
    expect(kickoffOnly.status).toBe(200);
    const injuryWithoutSeverity = await send('PATCH', `/v1/injuries/${club.injuryId}`, {
      playerId: club.playerId,
      occurredOn: '2026-12-21',
    });
    expect(injuryWithoutSeverity.status).toBe(200);
  });

  it('rejects invalid assessments and match events', async () => {
    const assessment = (value: Json, extra: Json = {}) => ({
      playerId: club.playerId,
      templateVersionId: club.templateVersionId,
      values: [{ parameterId: club.parameterId, ...value }],
      ...extra,
    });
    const events = `/v1/fixtures/${club.fixtureId}/performance-events`;
    const event = { playerId: club.playerId, eventCode: 'try' };
    const first = await create(club, events, event);
    const second = await create(club, events, event);
    const note = await create(club, `/v1/injuries/${club.injuryId}/updates`, { notes: 'Scan booked' });
    const otherAvailability = await send(
      'PUT',
      `/v1/players/${other.playerId}/availability`,
      { status: 'available', effectiveOn: '2026-12-01' },
      { club: other },
    );
    expect(otherAvailability.status).toBe(200);
    await checkCases([
      ['assessment date', 'POST', '/v1/assessments', assessment({ numericValue: 1 }, { recordedAt: 'nope' }), 400, 'recordedAt'],
      ['assessment value', 'POST', '/v1/assessments', assessment({ numericValue: TOO_BIG }), 400, 'values'],
      ['assessment score', 'POST', '/v1/assessments', assessment({ numericValue: 90_000_000 }), 400],
      ['unknown option', 'POST', '/v1/assessments', assessment({ optionItemId: randomUUID() }), 400, 'optionItemId'],
      ['option from another club', 'POST', '/v1/assessments', assessment({ optionItemId: other.optionItemId }), 400, 'optionItemId'],
      ['event date', 'POST', events, { ...event, recordedAt: 'nope' }, 400, 'recordedAt'],
      ['event value', 'POST', events, { ...event, numericValue: TOO_BIG }, 400, 'numericValue'],
      ['reversal date', 'POST', `/v1/performance-events/${first}/reverse`, { recordedAt: 'nope' }, 400, 'recordedAt'],
      ['reversal reuses an ID', 'POST', `/v1/performance-events/${first}/reverse`, { id: second }, 409],
      ['injury update reuses an ID', 'POST', `/v1/injuries/${club.injuryId}/updates`, { id: note }, 409],
      [
        'availability ID from another club',
        'PUT',
        `/v1/players/${club.playerId}/availability`,
        { id: otherAvailability.json?.id, status: 'available', effectiveOn: '2026-12-01' },
        404,
      ],
    ]);
    expect((await send('POST', '/v1/assessments', assessment({ numericValue: 5 }))).status).toBe(201);
    expect((await send('POST', `/v1/performance-events/${first}/reverse`, {})).status).toBe(201);
  });

  it('accepts an assessment for an older template version that lists a parameter twice', async () => {
    const { getDb } = await import('../db/client.js');
    const { templateVersions } = await import('../db/schema/performance.js');
    const parameter = await send('GET', `/v1/parameters/${club.parameterId}`);
    const ref = {
      parameterId: club.parameterId,
      parameterVersionId: String(parameter.json?.versionId),
      required: true,
      sortOrder: 0,
    };
    const id = randomUUID();
    await getDb()
      .insert(templateVersions)
      .values({
        id,
        tenantId: club.tenantId,
        templateId: club.templateId,
        version: 99,
        definition: { parameters: [ref, { ...ref, sortOrder: 1 }] },
      });
    const saved = await send('POST', '/v1/assessments', {
      playerId: club.playerId,
      templateVersionId: id,
      values: [{ parameterId: club.parameterId, numericValue: 5 }],
    });
    expect(saved.status).toBe(201);
    expect(saved.json?.totalScore).toBe(10);
    expect(saved.json?.values).toHaveLength(1);
  });

  it('rejects one invalid sync item without failing the batch', async () => {
    const injury = { playerId: club.playerId, occurredOn: '2026-12-20' };
    const items: Array<[string, string, Json, Json?]> = [
      ['availability date', 'availability.upsert', { playerId: club.playerId, status: 'available', effectiveOn: 'not-a-date' }],
      ['injury type', 'injury.upsert', { ...injury, injuryTypeId: randomUUID() }],
      ['injury ID from another club', 'injury.upsert', { ...injury, id: other.injuryId }],
      ['injury date', 'injury.upsert', { ...injury, occurredOn: '2026-02-30' }],
      ['unsupported character', 'injury.upsert', { ...injury, notes: 'bad\u0000text' }],
      [
        'occurredAt',
        'match.event',
        { fixtureId: club.fixtureId, playerId: club.playerId, eventCode: 'try' },
        { occurredAt: 'not-a-date' },
      ],
      [
        'expectedUpdatedAt',
        'attendance.upsert',
        { sessionId: club.sessionId, playerId: club.playerId, status: 'absent', expectedUpdatedAt: 'nope' },
      ],
      [
        'assessment option',
        'assessment.submit',
        {
          playerId: club.playerId,
          templateVersionId: club.templateVersionId,
          values: [{ parameterId: club.parameterId, optionItemId: randomUUID() }],
        },
      ],
    ];
    const actual = [];
    for (const [name, type, payload, extra] of items) {
      const result = await sync(type, payload, extra);
      actual.push([name, result.status, result.bad?.status, result.good?.status]);
    }
    expect(actual).toEqual(items.map(([name]) => [name, 200, 'rejected', 'applied']));
  });

  it('returns 4xx for unreadable requests', async () => {
    const malformed = await send('POST', '/v1/sports', undefined, { raw: '{"name":' });
    expect(malformed.status).toBe(400);
    expect(malformed.json).toMatchObject({ code: 'VALIDATION_FAILED', message: 'Request body is not valid JSON.' });

    const missing = await send('POST', '/v1/sports');
    expect(missing.status).toBe(400);
    expect(missing.json?.message).toBe('Request body is required.');

    const path = await send('GET', '/v1/players/%E0%A4%A/performance');
    expect(path.status).toBe(400);
    expect(path.json?.code).toBe('VALIDATION_FAILED');

    const tenant = await send('GET', '/v1/me/context', undefined, { tenantId: 'not-a-uuid' });
    expect(tenant.status).toBe(403);
    expect(tenant.json?.code).toBe('TENANT_CONTEXT_INVALID');
  });
});

async function seedClub(slug: string): Promise<Club> {
  const { withTransaction } = await import('../db/tenant-tx.js');
  const { newId, normalizeEmail } = await import('../lib/ids.js');
  const { provisionTenant } = await import('../services/provision.js');
  const { tenants } = await import('../db/schema/tenants.js');
  const { users } = await import('../db/schema/users.js');
  const { memberships } = await import('../db/schema/rbac.js');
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

  const login = await fetch(`${baseUrl}/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const { accessToken } = (await login.json()) as { accessToken: string };
  const seeded = { tenantId, userId, token: accessToken } as Club;

  seeded.seasonId = await create(seeded, '/v1/seasons', { name: '2026', startDate: '2026-01-01', endDate: '2026-12-31' });
  seeded.positionId = await create(seeded, '/v1/player-positions', { name: 'Opener' });
  seeded.ageGroupId = await create(seeded, '/v1/age-groups', { name: 'Under 99' });
  seeded.venueId = await create(seeded, '/v1/venues', { name: 'Main ground' });
  seeded.competitionId = await create(seeded, '/v1/competitions', { name: 'League' });
  seeded.opponentId = await create(seeded, '/v1/opposition-teams', { name: 'Rivals' });
  seeded.injuryTypeId = await create(seeded, '/v1/injury-types', { name: 'Sprain test' });
  seeded.sportId = await create(seeded, '/v1/sports', { name: 'Cricket', code: 'cricket_test' });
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

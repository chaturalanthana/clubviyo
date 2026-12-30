import { createServer, type Server } from 'node:http';
import argon2 from 'argon2';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startEmbeddedPostgres, type EmbeddedHandle } from '@cluberp/database-infra';
import { TENANT_HEADER } from '@cluberp/shared';

type ClubFixture = {
  tenantId: string;
  adminToken: string;
  adminUserId: string;
  squadAId: string;
  squadBId: string;
  playerAId: string;
  playerBId: string;
  playerCId: string;
  playerDId: string;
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

function tx(
  type: string,
  payload: Record<string, unknown>,
  extras?: { clientTransactionId?: string; squadId?: string; occurredAt?: string },
) {
  return {
    clientTransactionId: extras?.clientTransactionId ?? crypto.randomUUID(),
    type,
    occurredAt: extras?.occurredAt ?? '2026-12-30T08:00:00.000Z',
    squadId: extras?.squadId,
    payload,
  };
}

describe('backend sync', () => {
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
      'training.view',
      'training.edit',
      'performance.view',
      'performance.create',
      'performance.edit',
      'fixtures.view',
    ]);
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
  }, 60_000);

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())));
    const { closeDb } = await import('../db/client.js');
    await closeDb();
    await embedded?.stop();
  });

  it('pulls config and squad snapshots and purges players removed from a squad', async () => {
    const config = await api(clubA.adminToken, clubA.tenantId, 'GET', '/v1/sync/config');
    expect(config.status).toBe(200);
    expect(config.json?.nextCursor).toEqual(expect.any(String));
    expect(config.json?.hasMore).toBe(false);
    expect(config.json?.positions).toMatchObject({ upserts: expect.any(Array), ids: expect.any(Array) });

    const squad = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/sync/squads/${clubA.squadAId}`);
    expect(squad.status).toBe(200);
    const players = squad.json?.players as { ids: string[]; upserts: Array<Record<string, unknown>> };
    expect(players.ids).toEqual(expect.arrayContaining([clubA.playerAId, clubA.playerCId, clubA.playerDId]));
    expect(players.upserts[0]).not.toHaveProperty('photoData');
    expect(players.upserts[0]).not.toHaveProperty('guardianName');
    expect(players.upserts.find((row) => row.id === clubA.playerAId)?.medicalNotes).toBe('Asthma');

    const moved = await api(clubA.adminToken, clubA.tenantId, 'PATCH', `/v1/players/${clubA.playerDId}`, {
      firstName: 'Ruwan',
      lastName: 'Jay',
      squadId: clubA.squadBId,
    });
    expect(moved.status).toBe(200);

    const after = await api(
      clubA.adminToken,
      clubA.tenantId,
      'GET',
      `/v1/sync/squads/${clubA.squadAId}?since=${encodeURIComponent(String(squad.json?.nextCursor))}`,
    );
    expect(after.status).toBe(200);
    const afterPlayers = after.json?.players as { ids: string[] };
    expect(afterPlayers.ids).toContain(clubA.playerAId);
    expect(afterPlayers.ids).not.toContain(clubA.playerDId);
  });

  it('replays a batch as duplicate and does not record twice under concurrent duplicates', async () => {
    const clientTransactionId = crypto.randomUUID();
    const body = {
      transactions: [
        tx(
          'attendance.upsert',
          { sessionId: clubA.sessionAId, playerId: clubA.playerAId, status: 'present', remarks: 'On time' },
          { clientTransactionId, squadId: clubA.squadAId },
        ),
      ],
    };
    const first = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', body);
    expect(first.status).toBe(200);
    const firstResult = ((first.json?.results ?? []) as Array<{ status: string; serverId: string }>)[0]!;
    expect(firstResult.status).toBe('applied');

    const replay = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', body);
    expect(replay.status).toBe(200);
    const replayResult = ((replay.json?.results ?? []) as Array<{ status: string; serverId: string }>)[0]!;
    expect(replayResult.status).toBe('duplicate');
    expect(replayResult.serverId).toBe(firstResult.serverId);

    const concurrentId = crypto.randomUUID();
    const concurrentBody = {
      transactions: [
        tx(
          'attendance.upsert',
          { sessionId: clubA.sessionAId, playerId: clubA.playerCId, status: 'absent' },
          { clientTransactionId: concurrentId, squadId: clubA.squadAId, occurredAt: '2026-12-30T09:00:00.000Z' },
        ),
      ],
    };
    const [left, right] = await Promise.all([
      api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', concurrentBody),
      api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', concurrentBody),
    ]);
    const statuses = [
      ((left.json?.results ?? []) as Array<{ status: string }>)[0]?.status,
      ((right.json?.results ?? []) as Array<{ status: string }>)[0]?.status,
    ].sort();
    expect(statuses).toEqual(['applied', 'duplicate']);

    const attendance = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/training/${clubA.sessionAId}/attendance`);
    const rows = (attendance.json?.items ?? []) as Array<{ playerId: string; status: string }>;
    expect(rows.filter((row) => row.playerId === clubA.playerCId)).toHaveLength(1);
  });

  it('returns conflict, partial failure, and keeps the other coach attendance row', async () => {
    const first = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx(
          'attendance.upsert',
          { sessionId: clubA.sessionAId, playerId: clubA.playerAId, status: 'excused' },
          { squadId: clubA.squadAId, occurredAt: new Date(Date.now() + 60_000).toISOString() },
        ),
      ],
    });
    expect(((first.json?.results ?? []) as Array<{ status: string }>)[0]?.status).toBe('applied');

    const conflict = await api(coachToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx(
          'attendance.upsert',
          {
            sessionId: clubA.sessionAId,
            playerId: clubA.playerAId,
            status: 'absent',
            expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
          },
          { squadId: clubA.squadAId },
        ),
      ],
    });
    const conflictResult = ((conflict.json?.results ?? []) as Array<{ status: string; conflict?: { serverRecord: { status: string } } }>)[0]!;
    expect(conflictResult.status).toBe('conflict');
    expect(conflictResult.conflict?.serverRecord.status).toBe('excused');

    const partial = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx(
          'attendance.upsert',
          { sessionId: clubA.sessionAId, playerId: clubA.playerCId, status: 'present' },
          { squadId: clubA.squadAId, occurredAt: new Date(Date.now() + 60_000).toISOString() },
        ),
        tx(
          'attendance.upsert',
          { sessionId: clubA.sessionAId, playerId: clubB.playerAId, status: 'present' },
          { squadId: clubA.squadAId },
        ),
      ],
    });
    const partialResults = (partial.json?.results ?? []) as Array<{ status: string }>;
    expect(partialResults[0]?.status).toBe('applied');
    expect(partialResults[1]?.status).toBe('rejected');

    const put = await api(clubA.adminToken, clubA.tenantId, 'PUT', `/v1/training/${clubA.sessionAId}/attendance`, {
      records: [{ playerId: clubA.playerAId, status: 'present' }],
    });
    expect(put.status).toBe(200);
    const attendance = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/training/${clubA.sessionAId}/attendance`);
    const rows = (attendance.json?.items ?? []) as Array<{ playerId: string; status: string }>;
    expect(rows.find((row) => row.playerId === clubA.playerAId)?.status).toBe('present');
    expect(rows.find((row) => row.playerId === clubA.playerCId)?.status).toBe('present');
  });

  it('blocks cross-club access, squad scope, and redacts medical data', async () => {
    const otherSquad = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/sync/squads/${clubB.squadAId}`);
    expect(otherSquad.status).toBe(404);

    const hidden = await api(coachToken, clubA.tenantId, 'GET', `/v1/sync/squads/${clubA.squadBId}`);
    expect(hidden.status).toBe(404);

    const own = await api(coachToken, clubA.tenantId, 'GET', `/v1/sync/squads/${clubA.squadAId}`);
    expect(own.status).toBe(200);

    const crossWrite = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx('attendance.upsert', { sessionId: clubB.sessionAId, playerId: clubB.playerAId, status: 'absent' }),
      ],
    });
    expect(((crossWrite.json?.results ?? []) as Array<{ status: string }>)[0]?.status).toBe('rejected');

    const scopedWrite = await api(coachToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx(
          'attendance.upsert',
          { sessionId: clubA.sessionBId, playerId: clubA.playerBId, status: 'absent' },
          { squadId: clubA.squadBId },
        ),
      ],
    });
    expect(((scopedWrite.json?.results ?? []) as Array<{ status: string }>)[0]?.status).toBe('rejected');

    const redacted = await api(mediclessToken, clubA.tenantId, 'GET', `/v1/sync/squads/${clubA.squadAId}`);
    expect(redacted.status).toBe(200);
    const player = ((redacted.json?.players as { upserts: Array<{ id: string; medicalNotes: unknown }> }).upserts ?? []).find(
      (row) => row.id === clubA.playerAId,
    );
    expect(player?.medicalNotes).toBeNull();
    expect(redacted.json?.injuries).toEqual({ upserts: [], ids: [] });

    const injuryDenied = await api(mediclessToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx('injury.upsert', {
          playerId: clubA.playerAId,
          occurredOn: '2026-12-30',
          severity: 'minor',
          notes: 'Should not save',
        }),
      ],
    });
    expect(((injuryDenied.json?.results ?? []) as Array<{ status: string; error?: { code: string } }>)[0]?.status).toBe(
      'rejected',
    );
  });

  it('applies assessment, evaluation, match event, reversal, availability, and injury operations', async () => {
    const parameter = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/parameters', {
      name: 'Sprint',
      code: 'sprint_sync',
      definition: { valueType: 'number', scoringMethod: 'none' },
    });
    expect(parameter.status).toBe(201);
    const parameterId = String(parameter.json?.id);
    const versionId = String(parameter.json?.versionId);

    const assessmentTemplate = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/templates', {
      name: 'Rapid',
      code: 'rapid_sync',
      kind: 'assessment',
      definition: { parameters: [{ parameterId, required: true }] },
    });
    const evaluationTemplate = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/templates', {
      name: 'Eval',
      code: 'eval_sync',
      kind: 'evaluation',
      definition: { parameters: [{ parameterId, required: true }] },
    });
    const tryParam = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/parameters', {
      name: 'Try',
      code: 'try_sync',
      definition: { valueType: 'integer', scoringMethod: 'points', scoringConfig: { points: 5 } },
    });

    const assessmentId = crypto.randomUUID();
    const evaluationId = crypto.randomUUID();
    const eventClientId = crypto.randomUUID();
    const batch = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx(
          'assessment.submit',
          {
            id: assessmentId,
            playerId: clubA.playerAId,
            templateVersionId: assessmentTemplate.json?.versionId,
            values: [{ parameterId, parameterVersionId: versionId, numericValue: 1.8 }],
          },
          { squadId: clubA.squadAId },
        ),
        tx(
          'evaluation.submit',
          {
            id: evaluationId,
            playerId: clubA.playerAId,
            templateVersionId: evaluationTemplate.json?.versionId,
            values: [{ parameterId, parameterVersionId: versionId, numericValue: 2.1 }],
          },
          { squadId: clubA.squadAId },
        ),
        tx(
          'match.event',
          {
            fixtureId: clubA.fixtureAId,
            playerId: clubA.playerAId,
            parameterVersionId: tryParam.json?.versionId,
            eventCode: 'try_sync',
          },
          { clientTransactionId: eventClientId, squadId: clubA.squadAId },
        ),
        tx('availability.upsert', {
          playerId: clubA.playerAId,
          status: 'available',
          effectiveOn: '2026-12-30',
        }),
        tx('injury.upsert', {
          playerId: clubA.playerAId,
          occurredOn: '2026-12-29',
          severity: 'minor',
          notes: 'Sync injury',
        }),
      ],
    });
    const results = (batch.json?.results ?? []) as Array<{ status: string; serverId: string }>;
    expect(results.map((row) => row.status)).toEqual(['applied', 'applied', 'applied', 'applied', 'applied']);

    const reversal = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [tx('match.event.reversal', { reversesClientTransactionId: eventClientId })],
    });
    expect(((reversal.json?.results ?? []) as Array<{ status: string }>)[0]?.status).toBe('applied');

    const events = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/fixtures/${clubA.fixtureAId}/performance-events`);
    expect(events.json?.score).toBe(0);

    const recorders = await api(clubA.adminToken, clubA.tenantId, 'PUT', `/v1/fixtures/${clubA.fixtureAId}/recorders`, {
      userIds: [clubA.adminUserId],
    });
    expect(recorders.status).toBe(200);
    const blocked = await api(coachToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx('match.event', {
          fixtureId: clubA.fixtureAId,
          playerId: clubA.playerAId,
          eventCode: 'try_sync',
        }),
      ],
    });
    expect(((blocked.json?.results ?? []) as Array<{ status: string }>)[0]?.status).toBe('rejected');
  });

  it('does not miss config or squad rows committed by a transaction left open across a pull', async () => {
    const sport = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sports', {
      name: 'Open Tx Sport',
      code: 'open_tx_sport',
    });
    expect(sport.status).toBe(201);
    const sportId = String(sport.json?.id);

    const configBefore = await api(clubA.adminToken, clubA.tenantId, 'GET', '/v1/sync/config');
    const squadBefore = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/sync/squads/${clubA.squadAId}`);
    expect(configBefore.status).toBe(200);
    expect(squadBefore.status).toBe(200);

    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE sports SET name = 'Open Tx Sport Renamed', updated_at = now() - interval '5 seconds' WHERE id = $1`,
        [sportId],
      );
      await client.query(
        `UPDATE players SET first_name = 'OpenTx', updated_at = now() - interval '5 seconds' WHERE id = $1`,
        [clubA.playerAId],
      );

      const configPull = api(
        clubA.adminToken,
        clubA.tenantId,
        'GET',
        `/v1/sync/config?since=${encodeURIComponent(String(configBefore.json?.nextCursor))}`,
      );
      const squadPull = api(
        clubA.adminToken,
        clubA.tenantId,
        'GET',
        `/v1/sync/squads/${clubA.squadAId}?since=${encodeURIComponent(String(squadBefore.json?.nextCursor))}`,
      );
      await new Promise((resolve) => setTimeout(resolve, 250));
      await client.query('COMMIT');

      const configDuring = await configPull;
      const squadDuring = await squadPull;
      expect(configDuring.status).toBe(200);
      expect(squadDuring.status).toBe(200);

      const configAfter = await api(
        clubA.adminToken,
        clubA.tenantId,
        'GET',
        `/v1/sync/config?since=${encodeURIComponent(String(configDuring.json?.nextCursor))}`,
      );
      const squadAfter = await api(
        clubA.adminToken,
        clubA.tenantId,
        'GET',
        `/v1/sync/squads/${clubA.squadAId}?since=${encodeURIComponent(String(squadDuring.json?.nextCursor))}`,
      );

      const sportNames = [
        ...(((configDuring.json?.sports as { upserts: Array<{ id: string; name: string }> })?.upserts ?? [])),
        ...(((configAfter.json?.sports as { upserts: Array<{ id: string; name: string }> })?.upserts ?? [])),
      ]
        .filter((row) => row.id === sportId)
        .map((row) => row.name);
      const playerNames = [
        ...(((squadDuring.json?.players as { upserts: Array<{ id: string; firstName: string }> })?.upserts ?? [])),
        ...(((squadAfter.json?.players as { upserts: Array<{ id: string; firstName: string }> })?.upserts ?? [])),
      ]
        .filter((row) => row.id === clubA.playerAId)
        .map((row) => row.firstName);

      expect(sportNames).toContain('Open Tx Sport Renamed');
      expect(playerNames).toContain('OpenTx');
    } finally {
      await client.query('ROLLBACK').catch(() => undefined);
      await client.end();
    }
  });

  it('gives a provisioned club default attendance, availability, and injury statuses', async () => {
    const config = await api(clubA.adminToken, clubA.tenantId, 'GET', '/v1/sync/config');
    expect(config.status).toBe(200);
    const sets = ((config.json?.optionSets as { upserts: Array<{ code: string; items: Array<{ code: string }> }> })
      ?.upserts ?? []) as Array<{ code: string; items: Array<{ code: string }> }>;
    const codes = (code: string) => sets.find((row) => row.code === code)?.items.map((item) => item.code) ?? [];
    expect(codes('attendance_status')).toEqual(['present', 'absent', 'excused']);
    expect(codes('availability_status')).toEqual(['available', 'unavailable', 'injured']);
    expect(codes('injury_status')).toEqual(['open', 'cleared']);

    const rejectedPut = await api(clubA.adminToken, clubA.tenantId, 'PUT', `/v1/training/${clubA.sessionAId}/attendance`, {
      records: [{ playerId: clubA.playerCId, status: 'late' }],
    });
    expect(rejectedPut.status).toBe(400);
    const rejectedSync = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx('attendance.upsert', { sessionId: clubA.sessionAId, playerId: clubA.playerCId, status: 'late' }),
      ],
    });
    expect(((rejectedSync.json?.results ?? []) as Array<{ status: string }>)[0]?.status).toBe('rejected');

    const acceptedPut = await api(clubA.adminToken, clubA.tenantId, 'PUT', `/v1/training/${clubA.sessionBId}/attendance`, {
      records: [{ playerId: clubA.playerBId, status: 'excused' }],
    });
    expect(acceptedPut.status).toBe(200);
    const acceptedSync = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx(
          'attendance.upsert',
          { sessionId: clubA.sessionBId, playerId: clubA.playerBId, status: 'absent' },
          { occurredAt: new Date(Date.now() + 60_000).toISOString() },
        ),
      ],
    });
    expect(((acceptedSync.json?.results ?? []) as Array<{ status: string }>)[0]?.status).toBe('applied');
  });

  it('accepts club attendance statuses and keeps a deactivated offline mark', async () => {
    const sets = await api(clubA.adminToken, clubA.tenantId, 'GET', '/v1/option-sets');
    const attendanceSet = (
      (sets.json?.items ?? []) as Array<{ id: string; code: string; items: Array<{ id: string; code: string }> }>
    ).find((row) => row.code === 'attendance_status');
    expect(attendanceSet).toBeTruthy();
    const created = await api(clubA.adminToken, clubA.tenantId, 'POST', `/v1/option-sets/${attendanceSet!.id}/items`, {
      code: 'late',
      label: 'Late',
    });
    expect(created.status).toBe(201);
    const lateId = String(created.json?.id);

    const putLate = await api(clubA.adminToken, clubA.tenantId, 'PUT', `/v1/training/${clubA.sessionAId}/attendance`, {
      records: [{ playerId: clubA.playerCId, status: 'late' }],
    });
    expect(putLate.status).toBe(200);
    const syncLate = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx(
          'attendance.upsert',
          { sessionId: clubA.sessionBId, playerId: clubA.playerBId, status: 'late' },
          { occurredAt: new Date(Date.now() + 120_000).toISOString() },
        ),
      ],
    });
    expect(((syncLate.json?.results ?? []) as Array<{ status: string }>)[0]?.status).toBe('applied');

    const unknownPut = await api(clubA.adminToken, clubA.tenantId, 'PUT', `/v1/training/${clubA.sessionAId}/attendance`, {
      records: [{ playerId: clubA.playerCId, status: 'nope' }],
    });
    expect(unknownPut.status).toBe(400);
    expect((unknownPut.json?.fields as { status?: string } | undefined)?.status).toBe('Not an active attendance status.');
    const unknownSync = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx('attendance.upsert', { sessionId: clubA.sessionAId, playerId: clubA.playerAId, status: 'nope' }),
      ],
    });
    const unknownResult = ((unknownSync.json?.results ?? []) as Array<{ status: string; error?: { fields?: { status?: string } } }>)[0];
    expect(unknownResult?.status).toBe('rejected');
    expect(unknownResult?.error?.fields?.status).toBe('Unknown attendance status.');

    const deactivated = await api(
      clubA.adminToken,
      clubA.tenantId,
      'PATCH',
      `/v1/option-sets/${attendanceSet!.id}/items/${lateId}`,
      { status: 'inactive' },
    );
    expect(deactivated.status).toBe(200);
    const putInactive = await api(clubA.adminToken, clubA.tenantId, 'PUT', `/v1/training/${clubA.sessionBId}/attendance`, {
      records: [{ playerId: clubA.playerBId, status: 'late' }],
    });
    expect(putInactive.status).toBe(400);
    const syncInactive = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx(
          'attendance.upsert',
          { sessionId: clubA.sessionAId, playerId: clubA.playerAId, status: 'late', remarks: 'Arrived late' },
          { occurredAt: new Date(Date.now() + 180_000).toISOString() },
        ),
      ],
    });
    expect(((syncInactive.json?.results ?? []) as Array<{ status: string }>)[0]?.status).toBe('applied');

    const attendance = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/training/${clubA.sessionAId}/attendance`);
    const rows = (attendance.json?.items ?? []) as Array<{ playerId: string; status: string }>;
    expect(rows.find((row) => row.playerId === clubA.playerAId)?.status).toBe('late');
    expect(rows.find((row) => row.playerId === clubA.playerCId)?.status).toBe('late');

    const dashboard = await api(clubA.adminToken, clubA.tenantId, 'GET', '/v1/dashboard');
    expect(dashboard.status).toBe(200);
    expect(typeof dashboard.json?.attendanceRate).toBe('number');
    const coaching = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/coaching/dashboard?squadId=${clubA.squadAId}`);
    expect(coaching.status).toBe(200);
    expect(typeof coaching.json?.attendanceRate).toBe('number');
    const performance = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/players/${clubA.playerAId}/performance`);
    expect(performance.status).toBe(200);
    const report = await api(clubA.adminToken, clubA.tenantId, 'GET', '/v1/reports/attendance');
    expect(report.status).toBe(200);
    const reportRows = (report.json?.rows ?? []) as Array<{ status: string }>;
    expect(reportRows.some((row) => row.status === 'late')).toBe(true);
    const player = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/players/${clubA.playerAId}`);
    expect(player.status).toBe(200);
    expect(((player.json?.attendance ?? []) as Array<{ status: string }>).some((row) => row.status === 'late')).toBe(true);

    const availabilitySet = (
      (sets.json?.items ?? []) as Array<{ id: string; code: string }>
    ).find((row) => row.code === 'availability_status');
    const limited = await api(clubA.adminToken, clubA.tenantId, 'POST', `/v1/option-sets/${availabilitySet!.id}/items`, {
      code: 'limited',
      label: 'Limited',
    });
    expect(limited.status).toBe(201);
    const putLimited = await api(clubA.adminToken, clubA.tenantId, 'PUT', `/v1/players/${clubA.playerCId}/availability`, {
      status: 'limited',
      effectiveOn: '2026-12-30',
    });
    expect(putLimited.status).toBe(200);
    const unknownAvailability = await api(clubA.adminToken, clubA.tenantId, 'PUT', `/v1/players/${clubA.playerCId}/availability`, {
      status: 'flying',
      effectiveOn: '2026-12-30',
    });
    expect(unknownAvailability.status).toBe(400);
    await api(clubA.adminToken, clubA.tenantId, 'PATCH', `/v1/option-sets/${availabilitySet!.id}/items/${String(limited.json?.id)}`, {
      status: 'inactive',
    });
    const syncLimited = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx('availability.upsert', { playerId: clubA.playerDId, status: 'limited', effectiveOn: '2026-12-30' }),
      ],
    });
    expect(((syncLimited.json?.results ?? []) as Array<{ status: string }>)[0]?.status).toBe('applied');

    const injurySet = ((sets.json?.items ?? []) as Array<{ id: string; code: string }>).find(
      (row) => row.code === 'injury_status',
    );
    const rehab = await api(clubA.adminToken, clubA.tenantId, 'POST', `/v1/option-sets/${injurySet!.id}/items`, {
      code: 'rehab',
      label: 'Rehab',
    });
    expect(rehab.status).toBe(201);
    const injury = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/injuries', {
      playerId: clubA.playerCId,
      occurredOn: '2026-12-28',
      severity: 'minor',
      status: 'rehab',
    });
    expect(injury.status).toBe(201);
    const unknownInjury = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/injuries', {
      playerId: clubA.playerCId,
      occurredOn: '2026-12-28',
      severity: 'minor',
      status: 'mystery',
    });
    expect(unknownInjury.status).toBe(400);
    await api(clubA.adminToken, clubA.tenantId, 'PATCH', `/v1/option-sets/${injurySet!.id}/items/${String(rehab.json?.id)}`, {
      status: 'inactive',
    });
    const syncRehab = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx('injury.upsert', { playerId: clubA.playerDId, occurredOn: '2026-12-28', severity: 'minor', status: 'rehab' }),
      ],
    });
    expect(((syncRehab.json?.results ?? []) as Array<{ status: string }>)[0]?.status).toBe('applied');
  });

  it('returns availability conflict details and updatedAt on player performance', async () => {
    const created = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx('availability.upsert', {
          playerId: clubA.playerCId,
          status: 'available',
          effectiveOn: '2026-12-30',
        }),
      ],
    });
    const createdResult = ((created.json?.results ?? []) as Array<{ status: string; serverId: string }>)[0]!;
    expect(createdResult.status).toBe('applied');

    const performance = await api(clubA.adminToken, clubA.tenantId, 'GET', `/v1/players/${clubA.playerCId}/performance`);
    expect(performance.status).toBe(200);
    const availability = (performance.json?.availability ?? []) as Array<{ id: string; updatedAt?: string }>;
    const row = availability.find((item) => item.id === createdResult.serverId);
    expect(row?.updatedAt).toEqual(expect.any(String));

    const conflict = await api(clubA.adminToken, clubA.tenantId, 'POST', '/v1/sync/transactions', {
      transactions: [
        tx('availability.upsert', {
          id: createdResult.serverId,
          playerId: clubA.playerCId,
          status: 'injured',
          effectiveOn: '2026-12-30',
          expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
        }),
      ],
    });
    const conflictResult = ((conflict.json?.results ?? []) as Array<{
      status: string;
      conflict?: { serverRecord: { id?: string; status?: string; updatedAt?: string } };
    }>)[0]!;
    expect(conflictResult.status).toBe('conflict');
    expect(conflictResult.conflict?.serverRecord.id).toBe(createdResult.serverId);
    expect(conflictResult.conflict?.serverRecord.status).toBe('available');
    expect(conflictResult.conflict?.serverRecord.updatedAt).toEqual(expect.any(String));
  });
});

async function seedClub(slug: string, name: string, adminEmail: string): Promise<ClubFixture> {
  const { withTransaction } = await import('../db/tenant-tx.js');
  const { newId, normalizeEmail } = await import('../lib/ids.js');
  const { provisionTenant } = await import('../services/provision.js');
  const { tenants } = await import('../db/schema/tenants.js');
  const { users } = await import('../db/schema/users.js');
  const { memberships } = await import('../db/schema/rbac.js');
  const { fixtures, injuries, players, squads, trainingSessions } = await import('../db/schema/rugby.js');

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
    const playerCId = newId();
    const playerDId = newId();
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
      {
        id: playerCId,
        tenantId,
        code: 'PLY-0003',
        firstName: 'Saman',
        lastName: 'Fernando',
        squadId: squadAId,
        searchText: 'saman fernando',
      },
      {
        id: playerDId,
        tenantId,
        code: 'PLY-0004',
        firstName: 'Ruwan',
        lastName: 'Jay',
        squadId: squadAId,
        searchText: 'ruwan jay',
      },
    ]);
    const sessionAId = newId();
    const sessionBId = newId();
    await tx.insert(trainingSessions).values([
      { id: sessionAId, tenantId, squadId: squadAId, startsAt: new Date('2026-06-01T10:00:00Z') },
      { id: sessionBId, tenantId, squadId: squadBId, startsAt: new Date('2026-06-02T10:00:00Z') },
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
      playerCId,
      playerDId,
      sessionAId,
      sessionBId,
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

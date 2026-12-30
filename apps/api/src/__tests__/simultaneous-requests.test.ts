import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPool } from '../db/client.js';
import { runTogether } from './helpers/concurrent.js';
import { club, create, other, send, startTwoClubs, stopTwoClubs, type ApiResult, type Json } from './helpers/two-clubs.js';

type SyncItem = { clientTransactionId: string; type: string; payload: Json };
type SyncOutcome = { clientTransactionId: string; status: string; originalStatus?: string; serverId?: string | null };

const statuses = (results: ApiResult[]) => results.map((result) => result.status).sort();
const twice = <T>(request: () => Promise<T>) => [request, request];

async function count(table: string, where: string, value: string): Promise<number> {
  const { rows } = await getPool().query<{ total: number }>(`SELECT count(*)::int AS total FROM ${table} WHERE ${where} = $1`, [value]);
  return rows[0]!.total;
}

const assessment = (extra: Json = {}): Json => ({
  playerId: club.playerId,
  templateVersionId: club.templateVersionId,
  values: [{ parameterId: club.parameterId, numericValue: 5 }],
  ...extra,
});

describe('simultaneous requests', () => {
  beforeAll(startTwoClubs, 60_000);
  afterAll(stopTwoClubs);

  it('gives simultaneous new records different numbers', async () => {
    const names = { firstName: 'Kamal', lastName: 'Silva' };
    const incomeCategoryId = await create(club, '/v1/income-categories', { name: 'Raffle' });
    const expenseCategoryId = await create(club, '/v1/expense-categories', { name: 'Laundry' });
    const targets: Array<[path: string, body: Json, number: string]> = [
      ['/v1/player-positions', { name: 'Keeper' }, 'code'],
      ['/v1/seasons', { name: '2030', startDate: '2030-01-01', endDate: '2030-12-31' }, 'code'],
      ['/v1/membership-plans', { name: 'Gold', fee: '10.00', billingCycle: 'annual', graceDays: 7 }, 'code'],
      ['/v1/members', names, 'code'],
      ['/v1/players', names, 'code'],
      ['/v1/squads', { name: 'Colts' }, 'code'],
      ['/v1/income', { categoryId: incomeCategoryId, source: 'Raffle', amount: '1.00', receivedOn: '2026-12-01' }, 'receiptNumber'],
      ['/v1/expenses', { categoryId: expenseCategoryId, payee: 'Shop', amount: '1.00', incurredOn: '2026-12-01' }, 'voucherNumber'],
    ];
    const outcome: string[] = [];
    for (const [path, body, number] of targets) {
      // The first pair creates the counter for records that have none yet; the second pair advances it.
      const results = [
        ...(await runTogether('document_sequences', twice(() => send('POST', path, body)))),
        ...(await runTogether('document_sequences', twice(() => send('POST', path, body)))),
      ];
      const numbers = new Set(results.map((result) => String(result.json?.[number])));
      outcome.push(`${path} ${statuses(results).join(',')} ${numbers.size} numbers`);
    }
    expect(outcome).toEqual(targets.map(([path]) => `${path} 201,201,201,201 4 numbers`));
  });

  it('records one payment when a due is paid twice at once', async () => {
    const memberId = await create(club, '/v1/members', { firstName: 'Kamal', lastName: 'Silva' });
    const planId = await create(club, '/v1/membership-plans', { name: 'Gold', fee: '10.00', billingCycle: 'annual', graceDays: 7 });
    expect((await send('POST', `/v1/members/${memberId}/subscriptions`, { planId, startDate: '2026-12-01' })).status).toBe(201);
    const [due] = (await send('GET', `/v1/members/${memberId}`)).json?.dues as Array<{ id: string }>;
    const results = await runTogether(
      'document_sequences',
      twice(() => send('POST', `/v1/dues/${due!.id}/pay`, { amount: '10.00', paidOn: '2026-12-02' })),
    );
    expect(statuses(results)).toEqual([200, 409]);
    expect(await count('subscription_payments', 'due_id', due!.id)).toBe(1);
    expect(await count('income', 'member_id', memberId)).toBe(1);
  });

  it('creates the Subscriptions category once', async () => {
    const memberId = await create(other, '/v1/members', { firstName: 'Kamal', lastName: 'Silva' });
    const planId = await create(other, '/v1/membership-plans', { name: 'Gold', fee: '10.00', billingCycle: 'annual', graceDays: 7 });
    await getPool().query(`DELETE FROM income_categories WHERE tenant_id = $1 AND name = 'Subscriptions'`, [other.tenantId]);
    const renewal = { memberIds: [memberId], planId, paidOn: '2026-12-01' };
    const results = await runTogether(
      'income_categories',
      twice(() => send('POST', '/v1/members/subscriptions/renew', renewal, { club: other })),
    );
    expect(statuses(results)).toEqual([201, 201]);
  });

  it('stores one record when two requests use the same ID', async () => {
    const id = randomUUID();
    const events = `/v1/fixtures/${club.fixtureId}/performance-events`;
    const event = { id, playerId: club.playerId, eventCode: 'try' };
    const targets: Array<[table: string, path: string, body: Json]> = [
      ['assessments', '/v1/assessments', assessment({ id })],
      ['match_performance_events', events, event],
      ['injury_updates', `/v1/injuries/${club.injuryId}/updates`, { id, notes: 'Better' }],
    ];
    for (const [table, path, body] of targets) {
      const results = await runTogether(table, twice(() => send('POST', path, body)));
      expect([table, ...statuses(results)]).toEqual([table, 201, 409]);
      const rejected = results.find((result) => result.status === 409);
      expect(rejected?.json).toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('already exists') });
      expect(await count(table, 'id', id)).toBe(1);
    }
    const availability = { id, status: 'available', effectiveOn: '2026-12-01' };
    const results = await runTogether(
      'player_availability',
      twice(() => send('PUT', `/v1/players/${club.playerId}/availability`, availability)),
    );
    // A PUT for an existing ID updates it, so the second request succeeds as it would have a moment later.
    expect(statuses(results)).toEqual([200, 200]);
    expect(await count('player_availability', 'id', id)).toBe(1);
  });

  it('returns 409 for a second new version of the same parameter or template', async () => {
    const parameter = { definition: { valueType: 'number', scoringMethod: 'points', scoringConfig: { points: 3 } } };
    const template = { definition: { parameters: [{ parameterId: club.parameterId }] } };
    for (const [table, path, body] of [
      ['parameters', `/v1/parameters/${club.parameterId}`, parameter],
      ['templates', `/v1/templates/${club.templateId}`, template],
    ] as Array<[string, string, Json]>) {
      const results = await runTogether(table, twice(() => send('PATCH', path, body)));
      expect([table, ...statuses(results)]).toEqual([table, 200, 409]);
      const rejected = results.find((result) => result.status === 409);
      expect(rejected?.json?.message).toContain('was changed by someone else');
      expect((await send('PATCH', path, body)).status).toBe(200);
      expect((await send('GET', path)).json).toMatchObject({ version: 3 });
    }
  });

  it('undoes a match event once', async () => {
    const event = { playerId: club.playerId, eventCode: 'try' };
    const eventId = await create(club, `/v1/fixtures/${club.fixtureId}/performance-events`, event);
    const results = await runTogether(
      'match_performance_events',
      twice(() => send('POST', `/v1/performance-events/${eventId}/reverse`, {})),
    );
    expect(statuses(results)).toEqual([201, 409]);
    expect(await count('match_performance_events', 'reverses_event_id', eventId)).toBe(1);
  });

  describe('sync', () => {
    const upload = async (item: SyncItem): Promise<{ status: number; result?: SyncOutcome }> => {
      const response = await send('POST', '/v1/sync/transactions', { transactions: [item] });
      return { status: response.status, result: (response.json?.results as SyncOutcome[] | undefined)?.[0] };
    };
    const items = async (): Promise<Array<[table: string, type: string, payload: Json]>> => {
      const eventId = await create(club, `/v1/fixtures/${club.fixtureId}/performance-events`, {
        playerId: club.playerId,
        eventCode: 'try',
      });
      const { rows } = await getPool().query<{ code: string }>(
        `SELECT i.code FROM option_items i JOIN option_sets s ON s.id = i.option_set_id
         WHERE s.tenant_id = $1 AND s.code = 'attendance_status' ORDER BY i.sort_order LIMIT 1`,
        [club.tenantId],
      );
      const playerId = await create(club, '/v1/players', { firstName: 'New', lastName: 'Player', squadId: club.squadId });
      return [
        ['assessments', 'assessment.submit', assessment({ id: randomUUID() })],
        ['match_performance_events', 'match.event', { id: randomUUID(), fixtureId: club.fixtureId, playerId: club.playerId, eventCode: 'try' }],
        ['match_performance_events', 'match.event.reversal', { id: randomUUID(), reversesServerId: eventId }],
        ['player_availability', 'availability.upsert', { id: randomUUID(), playerId, status: 'available', effectiveOn: '2026-12-01' }],
        ['injuries', 'injury.upsert', { id: randomUUID(), playerId: club.playerId, occurredOn: '2026-12-01', severity: 'minor' }],
        ['training_attendance', 'attendance.upsert', { sessionId: club.sessionId, playerId, status: rows[0]!.code }],
      ];
    };

    it('stores a transaction uploaded twice at once one time and returns the original result', async () => {
      for (const [table, type, payload] of await items()) {
        const item = { clientTransactionId: randomUUID(), type, payload };
        const results = await runTogether(table, twice(() => upload(item)));
        const applied = results.find(({ result }) => result?.status === 'applied')?.result;
        const duplicate = results.find(({ result }) => result?.status === 'duplicate')?.result;
        expect([type, applied?.status, duplicate?.originalStatus]).toEqual([type, 'applied', 'applied']);
        expect(duplicate?.serverId).toBe(applied?.serverId);
        expect(applied?.serverId).toBeTruthy();
        expect(await count(table, 'id', applied!.serverId!)).toBe(1);
        expect(await count('client_transactions', 'client_transaction_id', item.clientTransactionId)).toBe(1);
      }
    });

    it('answers two transactions for the same record as if one came after the other', async () => {
      const second: Record<string, string> = {
        'assessment.submit': 'conflict',
        'match.event': 'conflict',
        'match.event.reversal': 'conflict',
        'availability.upsert': 'applied',
        'injury.upsert': 'applied',
        'attendance.upsert': 'applied',
      };
      for (const [table, type, payload] of await items()) {
        const results = await runTogether(
          table,
          twice(() => upload({ clientTransactionId: randomUUID(), type, payload })),
        );
        expect([type, results.map((result) => result.status)]).toEqual([type, [200, 200]]);
        expect([type, ...results.map(({ result }) => result?.status).sort()]).toEqual([type, 'applied', second[type]]);
        const applied = results.find(({ result }) => result?.status === 'applied')!.result!;
        expect(await count(table, 'id', applied.serverId!)).toBe(1);
      }
    });

    it('answers 500 when an item keeps colliding, so the phone sends it again and nothing is lost', async () => {
      const [first, blocked] = [randomUUID(), randomUUID()].map((id) => ({
        clientTransactionId: randomUUID(),
        type: 'assessment.submit',
        payload: assessment({ id }),
      })) as [SyncItem, SyncItem];
      const batch = () => send('POST', '/v1/sync/transactions', { transactions: [first, blocked] });
      await getPool().query(`
        CREATE FUNCTION collide() RETURNS trigger LANGUAGE plpgsql AS
          $$ BEGIN RAISE unique_violation; END $$;
        CREATE TRIGGER collide BEFORE INSERT ON assessments
          FOR EACH ROW WHEN (NEW.id = '${String(blocked.payload.id)}') EXECUTE FUNCTION collide()`);
      try {
        expect(await batch()).toMatchObject({ status: 500, json: { code: 'INTERNAL' } });
      } finally {
        await getPool().query('DROP FUNCTION collide CASCADE');
      }
      expect(await count('client_transactions', 'client_transaction_id', blocked.clientTransactionId)).toBe(0);

      const retried = await batch();
      expect((retried.json?.results as SyncOutcome[]).map((result) => result.status)).toEqual(['duplicate', 'applied']);
      for (const item of [first, blocked]) expect(await count('assessments', 'id', String(item.payload.id))).toBe(1);
    });
  });
});

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getPool } from '../db/client.js';
import { club, create, login, other, send, startTwoClubs, stopTwoClubs, type Club, type Json } from './helpers/two-clubs.js';

const PASSWORD = 'ClubERP!club1';
const account = (name: string, roleKey = 'admin') => ({
  email: `${name}@cluberp.local`,
  displayName: name,
  password: PASSWORD,
  roleKey,
});

async function rows(query: string, ...values: unknown[]): Promise<Json[]> {
  return (await getPool().query<Json>(query, values)).rows;
}

/** Adds a user to `club` and signs them in. */
async function addUser(name: string, roleKey?: string): Promise<Club> {
  const userId = await create(club, '/v1/users', account(name, roleKey));
  const signedIn = await login(account(name).email);
  return { ...club, userId, token: String(signedIn.json?.accessToken) };
}

async function remove(userId: string, as = club) {
  return send('DELETE', `/v1/users/${userId}`, undefined, { club: as });
}

async function expectNoAccess(user: Club) {
  expect((await send('GET', '/v1/players', undefined, { club: user })).status).toBe(401);
  expect(await rows('SELECT id FROM memberships WHERE user_id = $1 AND tenant_id = $2', user.userId, club.tenantId)).toEqual([]);
  expect((await send('GET', '/v1/users?limit=100')).json?.items).not.toContainEqual(expect.objectContaining({ id: user.userId }));
}

describe('deleting a user', () => {
  beforeAll(startTwoClubs, 60_000);
  afterAll(stopTwoClubs);

  it('deletes the account when nothing else uses it', async () => {
    const user = await addUser('unused');
    await getPool().query(
      `INSERT INTO email_verification_tokens (id, user_id, token_hash, expires_at) VALUES (gen_random_uuid(), $1, 'unused', now())`,
      [user.userId],
    );
    expect(await remove(user.userId)).toEqual({ status: 200, json: { id: user.userId, accountKept: false } });
    await expectNoAccess(user);
    expect(await rows('SELECT id FROM users WHERE id = $1', user.userId)).toEqual([]);
    expect((await remove(user.userId)).status).toBe(404);
  });

  it('removes access and keeps the account and everything the user recorded', async () => {
    const user = await addUser('historian');
    const as = { club: user };
    const post = async (path: string, body: Json) => {
      const result = await send('POST', path, body, as);
      expect([path, result.status]).toEqual([path, 201]);
      return String(result.json?.id);
    };
    const memberId = await post('/v1/members', { firstName: 'Kamal', lastName: 'Silva' });
    const planId = await post('/v1/membership-plans', { name: 'Gold', fee: '10.00', billingCycle: 'annual', graceDays: 7 });
    await send('POST', `/v1/members/${memberId}/subscriptions`, { planId, startDate: '2026-12-01' }, as);
    const [due] = (await send('GET', `/v1/members/${memberId}`)).json?.dues as Array<{ id: string }>;
    expect((await send('POST', `/v1/dues/${due!.id}/pay`, { amount: '10.00', paidOn: '2026-12-02' }, as)).status).toBe(200);
    await post('/v1/assessments', {
      playerId: club.playerId,
      templateVersionId: club.templateVersionId,
      values: [{ parameterId: club.parameterId, numericValue: 5 }],
    });
    await post('/v1/player-positions', { name: 'Keeper' });
    const eventId = await post(`/v1/fixtures/${club.fixtureId}/performance-events`, { playerId: club.playerId, eventCode: 'try' });
    await post('/v1/injuries', { playerId: club.playerId, occurredOn: '2026-12-01', severity: 'minor' });
    await post(`/v1/injuries/${club.injuryId}/updates`, { notes: 'Better' });
    const availability = { status: 'available', effectiveOn: '2026-12-01' };
    expect((await send('PUT', `/v1/players/${club.playerId}/availability`, availability, as)).status).toBe(200);
    const upload = { clientTransactionId: '6f0f8a3e-3a51-4a52-9a53-0d5b6a1f0c11', type: 'availability.upsert' };
    const transactions = [{ ...upload, payload: { ...availability, playerId: club.playerId, effectiveOn: '2026-12-03' } }];
    await send('POST', '/v1/sync/transactions', { transactions }, as);
    await create(club, '/v1/staff', { firstName: 'Kamal', lastName: 'Coach', userId: user.userId });
    await send('PUT', `/v1/fixtures/${club.fixtureId}/recorders`, { userIds: [user.userId] });

    const links = (
      await rows(`SELECT conrelid::regclass::text AS "table", a.attname AS "column" FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass ORDER BY 1, 2`)
    ).filter(({ table }) => !['memberships', 'sessions', 'password_reset_tokens', 'email_verification_tokens'].includes(String(table)));
    const history = async () => {
      const found: Json = {};
      for (const { table, column } of links) {
        found[`${String(table)}.${String(column)}`] = await rows(`SELECT * FROM ${String(table)} WHERE ${String(column)} = $1`, user.userId);
      }
      found.payments = await rows('SELECT * FROM subscription_payments WHERE due_id = $1', due!.id);
      found.income = await rows('SELECT * FROM income WHERE member_id = $1', memberId);
      return found;
    };
    const before = await history();
    expect(Object.entries(before).filter(([, found]) => (found as Json[]).length === 0)).toEqual([]);

    expect(await remove(user.userId)).toEqual({ status: 200, json: { id: user.userId, accountKept: true } });
    await expectNoAccess(user);
    expect(await history()).toEqual(before);
    expect(await rows('SELECT email, display_name FROM users WHERE id = $1', user.userId)).toEqual([
      { email: 'historian@cluberp.local', display_name: 'historian' },
    ]);
    expect(await rows(`SELECT entity_label FROM audit_events WHERE entity_id = $1 AND action = 'delete'`, user.userId)).toEqual([
      { entity_label: 'historian@cluberp.local' },
    ]);

    const events = await send('GET', `/v1/fixtures/${club.fixtureId}/performance-events`);
    expect(events.json?.items).toContainEqual(expect.objectContaining({ id: eventId, recordedBy: user.userId }));
    expect((await remove(user.userId)).status).toBe(404);

    const signedIn = await login('historian@cluberp.local');
    expect(signedIn.json?.memberships).toEqual([]);
    const again = { ...user, token: String(signedIn.json?.accessToken) };
    expect((await send('GET', '/v1/players', undefined, { club: again })).status).toBe(403);
    expect((await send('POST', '/v1/users', account('historian', 'editor'))).json).toMatchObject({ id: user.userId });
    expect((await send('GET', '/v1/players', undefined, { club: again })).status).toBe(200);
  });

  it('lets an admin keep or replace a removed match recorder', async () => {
    const user = await addUser('recorder');
    const url = `/v1/fixtures/${club.fixtureId}/recorders`;
    const save = (userIds: string[]) => send('PUT', url, { userIds });
    const assigned = { userId: user.userId, displayName: 'recorder' };
    expect((await save([user.userId])).json?.items).toEqual([expect.objectContaining({ ...assigned, hasAccess: true })]);
    expect((await remove(user.userId)).json).toMatchObject({ accountKept: true });
    expect((await send('GET', url)).json?.items).toEqual([expect.objectContaining({ ...assigned, hasAccess: false })]);

    const kept = await save([user.userId, club.userId]);
    expect(kept.status).toBe(200);
    expect(kept.json?.items).toHaveLength(2);
    expect((await save([club.userId])).status).toBe(200);
    expect((await save([user.userId])).status).toBe(400);
    expect((await save([other.userId])).status).toBe(400);
    expect((await save([])).status).toBe(200);
  });

  it('lets an admin edit the staff record of a removed user', async () => {
    const user = await addUser('physio');
    const staff = { firstName: 'Kamal', lastName: 'Silva', userId: user.userId };
    const staffId = await create(club, '/v1/staff', staff);
    expect((await remove(user.userId)).json).toMatchObject({ accountKept: true });
    const path = `/v1/staff/${staffId}`;
    expect((await send('PATCH', path, { ...staff, phone: '0771234567' })).status).toBe(200);
    expect((await send('GET', path)).json).toMatchObject({ userId: user.userId, phone: '0771234567' });
    expect((await send('PATCH', path, { ...staff, userId: null })).status).toBe(200);
    expect((await send('PATCH', path, staff)).status).toBe(404);
  });

  it('leaves the same person signed in to another club', async () => {
    const user = await addUser('shared');
    await send('POST', '/v1/users', account('shared'), { club: other });
    expect((await remove(user.userId)).json).toEqual({ id: user.userId, accountKept: true });
    expect((await send('GET', '/v1/players', undefined, { club: user })).status).toBe(403);
    expect((await send('GET', '/v1/players', undefined, { club: { ...user, tenantId: other.tenantId } })).status).toBe(200);
  });

  it('answers a platform admin and a second request at the same moment without a server error', async () => {
    const { signAccessToken } = await import('../lib/tokens.js');
    const [admin] = await rows(
      `INSERT INTO platform_admins (id, email, email_normalized, password_hash, display_name)
       VALUES (gen_random_uuid(), 'p@cluberp.local', 'p@cluberp.local', 'x', 'Platform') RETURNING id`,
    );
    const [session] = await rows(
      `INSERT INTO platform_sessions (id, admin_id, refresh_token_hash, expires_at)
       VALUES (gen_random_uuid(), $1, 'x', now() + interval '1 hour') RETURNING id`,
      admin!.id,
    );
    const token = await signAccessToken({ sub: String(admin!.id), sessionId: String(session!.id), aud: 'platform' });
    const first = await addUser('byplatform', 'editor');
    expect((await remove(first.userId, { ...club, token })).status).toBe(200);

    const second = await addUser('twice', 'editor');
    // Both requests find the user, then wait for this lock, so neither can finish before the other has started.
    const lock = await getPool().connect();
    let results: Awaited<ReturnType<typeof remove>>[];
    try {
      await lock.query('BEGIN');
      await lock.query('SELECT id FROM memberships WHERE user_id = $1 FOR UPDATE', [second.userId]);
      const requests = Promise.all([remove(second.userId), remove(second.userId)]);
      await vi.waitFor(async () => {
        const waiting = await rows("SELECT pid FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()");
        expect(waiting).toHaveLength(2);
      }, 5000);
      await lock.query('COMMIT');
      results = await requests;
    } finally {
      lock.release();
    }
    expect(results.map((result) => result.status).sort()).toEqual([200, 404]);
  });
});

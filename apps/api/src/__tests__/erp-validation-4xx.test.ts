import { randomUUID } from 'node:crypto';
import { NAMED_REGISTRIES, type NamedRegistryKey } from '@cluberp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPool } from '../db/client.js';
import { checkCases, club, create, other, send, startTwoClubs, stopTwoClubs, type Case, type Club, type Json } from './helpers/two-clubs.js';

const TOO_MUCH = '10000000000.00';
const NAMES = { firstName: 'Kamal', lastName: 'Silva' };

type Extra = {
  staffRoleId: string;
  incomeCategoryId: string;
  expenseCategoryId: string;
  paymentMethodId: string;
  staffId: string;
  memberId: string;
  planId: string;
};
let mine: Extra;
let theirs: Extra;

async function seedErp(as: Club): Promise<Extra> {
  return {
    staffRoleId: await create(as, '/v1/staff-roles', { name: 'Analyst' }),
    incomeCategoryId: await create(as, '/v1/income-categories', { name: 'Raffle' }),
    expenseCategoryId: await create(as, '/v1/expense-categories', { name: 'Laundry' }),
    paymentMethodId: await create(as, '/v1/payment-methods', { name: 'Voucher' }),
    staffId: await create(as, '/v1/staff', NAMES),
    memberId: await create(as, '/v1/members', NAMES),
    planId: await create(as, '/v1/membership-plans', { name: 'Gold', fee: '1500.00', billingCycle: 'annual', graceDays: 7 }),
  };
}

async function rowOf(table: string, id: string): Promise<Json | undefined> {
  const { rows } = await getPool().query<{ row: Json }>(`SELECT to_jsonb(t) AS row FROM ${table} t WHERE id = $1`, [id]);
  return rows[0]?.row;
}

/** Each case is [label, value] for a reference that is well formed but not usable by this club. */
const unusable = (id: string): Array<[string, string]> => [
  ['unknown', randomUUID()],
  ['another club', id],
];

describe('ERP invalid requests', () => {
  beforeAll(async () => {
    await startTwoClubs();
    mine = await seedErp(club);
    theirs = await seedErp(other);
  }, 60_000);
  afterAll(stopTwoClubs);

  it('rejects malformed, unknown and repeated staff references', async () => {
    const path = `/v1/staff/${mine.staffId}`;
    const cases: Case[] = [];
    for (const [method, url] of [
      ['POST', '/v1/staff'],
      ['PATCH', path],
    ] as const) {
      cases.push(
        [`${method} malformed role`, method, url, { ...NAMES, staffRoleId: 'nope' }, 400, 'staffRoleId'],
        [`${method} malformed squad`, method, url, { ...NAMES, squadIds: ['nope'] }, 400, 'squadIds'],
        [`${method} malformed user`, method, url, { ...NAMES, userId: 'nope' }, 400, 'userId'],
        [`${method} repeated squad`, method, url, { ...NAMES, squadIds: [club.squadId, club.squadId] }, 400, 'squadIds'],
        [`${method} squads not a list`, method, url, { ...NAMES, squadIds: club.squadId }, 400, 'squadIds'],
      );
      for (const [label, id] of unusable(theirs.staffRoleId)) {
        cases.push([`${method} role ${label}`, method, url, { ...NAMES, staffRoleId: id }, 400, 'staffRoleId']);
      }
      for (const [label, id] of unusable(other.squadId)) {
        cases.push([`${method} squad ${label}`, method, url, { ...NAMES, squadIds: [id] }, 404]);
      }
      for (const [label, id] of unusable(other.userId)) {
        cases.push([`${method} user ${label}`, method, url, { ...NAMES, userId: id }, 404]);
      }
    }
    cases.push(['PATCH empty body', 'PATCH', path, {}, 400, 'firstName']);
    await checkCases(cases);
    expect(await rowOf('staff', mine.staffId)).toMatchObject({ first_name: 'Kamal', staff_role_id: null, user_id: null });

    const linked = { ...NAMES, staffRoleId: mine.staffRoleId, squadIds: [club.squadId], userId: club.userId };
    expect((await send('PATCH', path, linked)).status).toBe(200);
    expect((await send('GET', path)).json).toMatchObject({ staffRoleId: mine.staffRoleId, squadIds: [club.squadId] });
    expect((await send('PATCH', path, linked)).status).toBe(200);
    await checkCases([['user linked twice', 'POST', '/v1/staff', linked, 409, 'userId']]);
  });

  it('rejects invalid income and expenses', async () => {
    const income = { categoryId: mine.incomeCategoryId, source: 'Raffle night', amount: '250.00', receivedOn: '2026-12-01' };
    const expense = { categoryId: mine.expenseCategoryId, payee: 'Laundry Ltd', amount: '90.50', incurredOn: '2026-12-02' };
    const incomeId = await create(club, '/v1/income', {
      ...income,
      memberId: mine.memberId,
      paymentMethodId: mine.paymentMethodId,
      notes: 'Cash box',
      attachmentName: 'slip.png',
      attachmentData: 'data:image/png;base64,AAAA',
    });
    const expenseId = await create(club, '/v1/expenses', { ...expense, staffId: mine.staffId, notes: 'Kit wash' });
    const incomeBefore = await rowOf('income', incomeId);
    const expenseBefore = await rowOf('expenses', expenseId);
    expect(incomeBefore).toMatchObject({ attachment_name: 'slip.png', attachment_data: 'data:image/png;base64,AAAA' });

    const cases: Case[] = [
      ['income filter malformed', 'GET', '/v1/income?filter[categoryId]=nope', undefined, 400, 'filter[categoryId]'],
      ['expense filter', 'GET', '/v1/expenses?filter[categoryId]=nope', undefined, 400, 'filter[categoryId]'],
    ];
    for (const [url, id, body, date, category] of [
      ['/v1/income', incomeId, income, 'receivedOn', theirs.incomeCategoryId],
      ['/v1/expenses', expenseId, expense, 'incurredOn', theirs.expenseCategoryId],
    ] as Array<[string, string, Json, string, string]>) {
      const one = `${url}/${id}`;
      const people = url === '/v1/income' ? { memberId: theirs.memberId } : { staffId: theirs.staffId, squadId: other.squadId, fixtureId: other.fixtureId };
      cases.push(
        [`PATCH ${url} empty body`, 'PATCH', one, {}, 400],
        [`PATCH ${url} no known field`, 'PATCH', one, { colour: 'red' }, 400],
        [`PATCH ${url} no body`, 'PATCH', one, undefined, 400],
        [`PATCH ${url} clears the category`, 'PATCH', one, { categoryId: null }, 400, 'categoryId'],
        [`PATCH ${url} unknown record`, 'PATCH', `${url}/${randomUUID()}`, { notes: 'x' }, 404],
      );
      for (const [method, target, base] of [
        ['POST', url, body],
        ['PATCH', one, {}],
      ] as Array<[string, string, Json]>) {
        cases.push(
          [`${method} ${url} malformed category`, method, target, { ...base, categoryId: 'nope' }, 400, 'categoryId'],
          [`${method} ${url} date`, method, target, { ...base, [date]: 'not-a-date' }, 400, date],
          [`${method} ${url} impossible date`, method, target, { ...base, [date]: '2026-02-30' }, 400, date],
          [`${method} ${url} amount`, method, target, { ...base, amount: TOO_MUCH }, 400, 'amount'],
        );
        for (const [label, value] of unusable(category)) {
          cases.push([`${method} ${url} category ${label}`, method, target, { ...base, categoryId: value }, 400, 'categoryId']);
        }
        for (const [label, value] of unusable(theirs.paymentMethodId)) {
          cases.push([`${method} ${url} method ${label}`, method, target, { ...base, paymentMethodId: value }, 400, 'paymentMethodId']);
        }
        for (const [field, foreign] of Object.entries({ ...people, playerId: other.playerId })) {
          for (const [label, value] of unusable(foreign)) {
            cases.push([`${method} ${url} ${field} ${label}`, method, target, { ...base, [field]: value }, 404]);
          }
        }
      }
    }
    await checkCases(cases);
    expect(await rowOf('income', incomeId)).toEqual(incomeBefore);
    expect(await rowOf('expenses', expenseId)).toEqual(expenseBefore);

    expect((await send('GET', `/v1/income?filter[categoryId]=${mine.incomeCategoryId}`)).json?.items).toHaveLength(1);
    expect((await send('GET', `/v1/income?filter[categoryId]=${randomUUID()}`)).json?.items).toHaveLength(0);

    expect((await send('PATCH', `/v1/income/${incomeId}`, { amount: '9999999999.99' })).status).toBe(200);
    expect(await rowOf('income', incomeId)).toEqual({ ...incomeBefore, amount: 9999999999.99, updated_at: expect.any(String) });
    expect((await send('PATCH', `/v1/expenses/${expenseId}`, { notes: null, playerId: club.playerId })).status).toBe(200);
    expect(await rowOf('expenses', expenseId)).toEqual({
      ...expenseBefore,
      notes: null,
      player_id: club.playerId,
      updated_at: expect.any(String),
    });
  });

  it('rejects invalid members, plans, subscriptions and payments', async () => {
    const plan = { name: 'Silver', fee: '100.00', billingCycle: 'annual', graceDays: 7 };
    const subscribe = `/v1/members/${mine.memberId}/subscriptions`;
    const renew = '/v1/members/subscriptions/renew';
    const renewal = { memberIds: [mine.memberId], planId: mine.planId, paidOn: '2026-12-01' };
    expect((await send('POST', subscribe, { planId: mine.planId, startDate: '2026-01-01T09:30:00.000Z' })).status).toBe(201);
    const member = await send('GET', `/v1/members/${mine.memberId}`);
    const [due] = member.json?.dues as Array<{ id: string }>;
    const pay = `/v1/dues/${due!.id}/pay`;
    const payment = { amount: '1500.00', paidOn: '2026-12-01' };
    const cases: Case[] = [
      ['member date', 'POST', '/v1/members', { ...NAMES, joinedOn: 'not-a-date' }, 400, 'joinedOn'],
      ['member impossible date', 'POST', '/v1/members', { ...NAMES, joinedOn: '2026-02-30' }, 400, 'joinedOn'],
      ['member update date', 'PATCH', `/v1/members/${mine.memberId}`, { ...NAMES, joinedOn: 'not-a-date' }, 400, 'joinedOn'],
      ['member update unknown code', 'PATCH', '/v1/members/MEM-9999', NAMES, 404],
      ['plan fee', 'POST', '/v1/membership-plans', { ...plan, fee: TOO_MUCH }, 400, 'fee'],
      ['plan update fee', 'PATCH', `/v1/membership-plans/${mine.planId}`, { fee: TOO_MUCH }, 400, 'fee'],
      ['subscription date', 'POST', subscribe, { planId: mine.planId, startDate: 'not-a-date' }, 400, 'startDate'],
      ['subscription ends too late', 'POST', subscribe, { planId: mine.planId, startDate: '9999-12-31' }, 400, 'startDate'],
      ['renewal date', 'POST', renew, { ...renewal, paidOn: 'not-a-date' }, 400, 'paidOn'],
      ['renewal ends too late', 'POST', renew, { ...renewal, paidOn: '9999-12-31' }, 400, 'paidOn'],
      ['payment date', 'POST', pay, { ...payment, paidOn: 'not-a-date' }, 400, 'paidOn'],
      ['payment amount', 'POST', pay, { ...payment, amount: TOO_MUCH }, 400, 'amount'],
    ];
    for (const [label, id] of unusable(theirs.paymentMethodId)) {
      cases.push(
        [`renewal method ${label}`, 'POST', renew, { ...renewal, paymentMethodId: id }, 400, 'paymentMethodId'],
        [`payment method ${label}`, 'POST', pay, { ...payment, paymentMethodId: id }, 400, 'paymentMethodId'],
      );
    }
    await checkCases(cases);

    const { code } = (await rowOf('members', mine.memberId))!;
    const renamed = await send('PATCH', `/v1/members/${String(code)}`, { ...NAMES, lastName: 'Fernando', joinedOn: '2020-02-29' });
    expect(renamed.json).toMatchObject({ id: mine.memberId, lastName: 'Fernando', joinedOn: '2020-02-29' });
    expect((await send('POST', '/v1/members', { ...NAMES, joinedOn: '' })).status).toBe(201);
    expect((await send('POST', '/v1/membership-plans', { ...plan, fee: '9999999999.99' })).status).toBe(201);
  });

  it('keeps the joined date when a member is edited without one', async () => {
    const id = await create(club, '/v1/members', { ...NAMES, joinedOn: '2019-03-04' });
    for (const joinedOn of [undefined, null, '']) {
      const edited = await send('PATCH', `/v1/members/${id}`, { ...NAMES, phone: '0771234567', joinedOn });
      expect([joinedOn, edited.status, edited.json?.joinedOn]).toEqual([joinedOn, 200, '2019-03-04']);
    }
    expect((await send('PATCH', `/v1/members/${id}`, { ...NAMES, joinedOn: '2020-02-29' })).json?.joinedOn).toBe('2020-02-29');
    const today = new Date().toISOString().slice(0, 10);
    expect((await send('POST', '/v1/members', NAMES)).json?.joinedOn).toBe(today);
  });

  it('keeps a member inactive and opted out when an edit does not say otherwise', async () => {
    const optedOut = { status: 'inactive', emailOptIn: false, smsOptIn: false };
    const id = await create(club, '/v1/members', { ...NAMES, ...optedOut });
    // The fields the ERP member form sends.
    const form = { ...NAMES, email: null, phone: '0771234567', designation: null, company: null, address: null, batchYear: null, photoData: null };
    const edit = async (body: Json) => {
      const { status, json } = await send('PATCH', `/v1/members/${id}`, { ...form, ...body });
      return { http: status, status: json?.status, emailOptIn: json?.emailOptIn, smsOptIn: json?.smsOptIn };
    };
    expect(await edit({})).toEqual({ http: 200, ...optedOut });
    expect(await edit({ smsOptIn: true })).toEqual({ http: 200, ...optedOut, smsOptIn: true });
    expect(await edit({ emailOptIn: true, status: 'active' })).toEqual({ http: 200, status: 'active', emailOptIn: true, smsOptIn: true });
    expect(await edit(optedOut)).toEqual({ http: 200, ...optedOut });
    expect((await send('POST', '/v1/members', form)).json).toMatchObject({ status: 'active', emailOptIn: true, smsOptIn: true });
  });

  it('clears a member field sent as null or empty', async () => {
    const id = await create(club, '/v1/members', NAMES);
    const filled = { ...NAMES, email: 'm@club.test', phone: '077', address: 'Road', designation: 'Clerk', company: 'Co', batchYear: 2001, photoData: 'data:image/png;base64,AA==' };
    const texts = { email: null, phone: null, address: null, designation: null, company: null };
    const cleared = { ...texts, batchYear: null, photoData: null };
    for (const [label, body] of [
      ['null', cleared],
      ['empty', { ...cleared, email: '', phone: '', address: '', designation: '', company: '', photoData: '' }],
    ] as const) {
      expect((await send('PATCH', `/v1/members/${id}`, filled)).json).toMatchObject(filled);
      const edited = await send('PATCH', `/v1/members/${id}`, { ...NAMES, ...body });
      expect({ label, http: edited.status, ...edited.json }).toMatchObject({ label, http: 200, ...cleared });
    }
  });

  it('refuses an invalid squad player list and leaves the squad unchanged', async () => {
    const squadId = await create(club, '/v1/squads', { name: 'Roster' });
    const [first, second] = [
      await create(club, '/v1/players', { ...NAMES, squadId, positionId: club.positionId }),
      await create(club, '/v1/players', { ...NAMES, squadId, positionId: club.positionId }),
    ];
    const roster = async () => {
      const { rows } = await getPool().query('SELECT id, squad_id, position_id, updated_at FROM players WHERE id = ANY($1) ORDER BY id', [
        [first, second],
      ]);
      return rows;
    };
    const before = await roster();
    const url = `/v1/squads/${squadId}/players`;
    const cases: Case[] = [
      ['no body', 'PUT', url, undefined, 400],
      ['no list', 'PUT', url, {}, 400, 'playerIds'],
      ['only positions', 'PUT', url, { positions: {} }, 400, 'playerIds'],
      ['null list', 'PUT', url, { playerIds: null }, 400, 'playerIds'],
      ['one ID, not a list', 'PUT', url, { playerIds: first }, 400, 'playerIds'],
      ['object', 'PUT', url, { playerIds: { 0: first } }, 400, 'playerIds'],
      ['malformed ID', 'PUT', url, { playerIds: ['nope'] }, 400, 'playerIds'],
      ['one malformed ID', 'PUT', url, { playerIds: [first, 'nope'] }, 400, 'playerIds'],
      ['repeated player', 'PUT', url, { playerIds: [first, first] }, 400, 'playerIds'],
      ['positions not an object', 'PUT', url, { playerIds: [first], positions: 'x' }, 400, 'positions'],
      ['malformed position', 'PUT', url, { playerIds: [first], positions: { [first]: 'nope' } }, 400, 'positions'],
      ['malformed position player', 'PUT', url, { playerIds: [first], positions: { nope: club.positionId } }, 400, 'positions'],
      ['other club position', 'PUT', url, { playerIds: [first], positions: { [first]: other.positionId } }, 400, 'positionId'],
    ];
    for (const [label, id] of unusable(other.playerId)) cases.push([`player ${label}`, 'PUT', url, { playerIds: [first, id] }, 404]);
    await checkCases(cases);
    expect(await roster()).toEqual(before);

    const saved = await send('PUT', url, { playerIds: [first], positions: { [first]: null } });
    expect(saved).toEqual({ status: 200, json: { squadId, count: 1 } });
    expect(await rowOf('players', first)).toMatchObject({ squad_id: squadId, position_id: null });
    expect(await rowOf('players', second)).toMatchObject({ squad_id: null, position_id: club.positionId });
    expect((await send('PUT', url, { playerIds: [] })).json).toEqual({ squadId, count: 0 });
  });

  it('records a subscription payment after the Subscriptions category is renamed', async () => {
    const renewal = { memberIds: [mine.memberId], planId: mine.planId, paidOn: '2026-12-01' };
    const rename = `UPDATE income_categories SET name = $1 WHERE tenant_id = $2 AND name = $3`;
    await getPool().query(rename, ['Old subs', club.tenantId, 'Subscriptions']);
    expect((await send('POST', '/v1/members/subscriptions/renew', renewal)).status).toBe(201);
    await getPool().query(rename, ['Member fees', club.tenantId, 'Subscriptions']);
    expect((await send('POST', '/v1/members/subscriptions/renew', renewal)).status).toBe(201);
  });

  it('rejects adding someone who is already a user of the club', async () => {
    const user = { email: 'coach-twice@cluberp.local', displayName: 'Coach', password: 'ClubERP!club1', roleKey: 'editor' };
    expect((await send('POST', '/v1/users', user)).status).toBe(201);
    await checkCases([['same user', 'POST', '/v1/users', user, 409, 'email']]);
  });

  it('makes a registry record that is in use inactive and leaves the records that use it unchanged', async () => {
    const fixture = { homeAway: 'home', kickoffAt: '2027-02-10T10:00:00.000Z', squadId: club.squadId };
    const income = { source: 'Raffle', amount: '10.00', receivedOn: '2026-12-01' };
    const users: Record<NamedRegistryKey, [table: string, path: string, body: (id: string) => Json]> = {
      'age-groups': ['squads', '/v1/squads', (id) => ({ name: 'Colts', ageGroupId: id })],
      'player-positions': ['players', '/v1/players', (id) => ({ ...NAMES, squadId: club.squadId, positionId: id })],
      competitions: ['fixtures', '/v1/fixtures', (id) => ({ ...fixture, competitionId: id })],
      venues: ['fixtures', '/v1/fixtures', (id) => ({ ...fixture, venueId: id })],
      'opposition-teams': ['fixtures', '/v1/fixtures', (id) => ({ ...fixture, opponentId: id })],
      'staff-roles': ['staff', '/v1/staff', (id) => ({ ...NAMES, staffRoleId: id })],
      'injury-types': ['injuries', '/v1/injuries', (id) => ({ playerId: club.playerId, occurredOn: '2026-12-01', severity: 'minor', injuryTypeId: id })],
      'income-categories': ['income', '/v1/income', (id) => ({ ...income, categoryId: id })],
      'expense-categories': ['expenses', '/v1/expenses', (id) => ({ payee: 'Shop', amount: '5.00', incurredOn: '2026-12-01', categoryId: id })],
      'payment-methods': ['income', '/v1/income', (id) => ({ ...income, categoryId: mine.incomeCategoryId, paymentMethodId: id })],
    };
    for (const { key, table: registryTable } of NAMED_REGISTRIES) {
      const id = await create(club, `/v1/${key}`, { name: `Used ${key}` });
      const [table, path, body] = users[key];
      const userId = await create(club, path, body(id));
      const before = await rowOf(table, userId);

      const kept = await send('DELETE', `/v1/${key}/${id}`);
      expect([key, kept.status, kept.json]).toEqual([
        key,
        200,
        { id, code: expect.any(String), name: `Used ${key}`, status: 'inactive', createdAt: expect.any(String) },
      ]);
      expect(await rowOf(registryTable, id)).toMatchObject({ name: `Used ${key}`, status: 'inactive' });
      expect(await rowOf(table, userId)).toEqual(before);

      const unusedId = await create(club, `/v1/${key}`, { name: `Unused ${key}` });
      expect(await send('DELETE', `/v1/${key}/${unusedId}`)).toEqual({ status: 204, json: null });
      expect(await rowOf(registryTable, unusedId)).toBeUndefined();

      const foreignId = await create(other, `/v1/${key}`, { name: `Foreign ${key}` });
      await checkCases([
        [`${key} unknown`, 'DELETE', `/v1/${key}/${unusedId}`, undefined, 404],
        [`${key} another club`, 'DELETE', `/v1/${key}/${foreignId}`, undefined, 404],
      ]);
      expect(await rowOf(registryTable, foreignId)).toMatchObject({ status: 'active' });
    }
  });
});

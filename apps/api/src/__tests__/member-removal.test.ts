import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPool } from '../db/client.js';
import { club, create, other, send, startTwoClubs, stopTwoClubs, type Json } from './helpers/two-clubs.js';

const addMember = (firstName: string, as = club) =>
  create(as, '/v1/members', { firstName, lastName: 'Silva', email: `${firstName.toLowerCase()}@club.test` });
const setStatus = (memberIds: string[], status: string) => send('POST', '/v1/members/status', { memberIds, status });
const remove = (memberIds: string[]) => send('POST', '/v1/members/remove', { memberIds });
const count = async (table: string, memberId: string) =>
  Number((await getPool().query(`SELECT count(*) FROM ${table} WHERE member_id = $1`, [memberId])).rows[0].count);
async function listed(query = '') {
  const items = (await send('GET', `/v1/members?limit=100${query}`)).json?.items as Json[];
  return Object.fromEntries(items.map((row) => [String(row.firstName), row.subscriptionStatus]));
}

describe('making members inactive and removing them', () => {
  let planId: string;
  beforeAll(async () => {
    await startTwoClubs();
    planId = await create(club, '/v1/membership-plans', { name: 'Gold', fee: '10.00', billingCycle: 'annual', graceDays: 7 });
  }, 60_000);
  afterAll(stopTwoClubs);

  const today = new Date().toISOString().slice(0, 10);
  const renew = (memberIds: string[]) => send('POST', '/v1/members/subscriptions/renew', { memberIds, planId, paidOn: today });

  it('leaves inactive members out of counts, messages and renewals until they are active again', async () => {
    const [ann, ben] = [await addMember('Ann'), await addMember('Ben')];
    expect((await renew([ann, ben])).status).toBe(201);
    const active = async () => (await send('GET', '/v1/dashboard')).json?.activeMembers;
    const reached = async () =>
      (await send('POST', '/v1/notifications/broadcast', { channel: 'email', audience: 'members', subject: 'Hi', body: 'Hi' })).json?.queued;
    expect([await active(), await reached()]).toEqual([2, 2]);

    expect(await setStatus([ann], 'inactive')).toEqual({ status: 200, json: { updated: 1 } });
    expect(await listed()).toEqual({ Ann: 'inactive', Ben: 'active' });
    expect(await listed('&filter[recordStatus]=inactive')).toEqual({ Ann: 'inactive' });
    expect(await listed('&filter[recordStatus]=active')).toEqual({ Ben: 'active' });
    expect([await active(), await reached()]).toEqual([1, 1]);
    const refused = await renew([ben, ann]);
    expect([refused.status, refused.json?.message]).toEqual([409, 'Ann Silva is inactive. Make them active first.']);
    expect((await send('POST', `/v1/members/${ann}/subscriptions`, { planId, startDate: today })).status).toBe(409);
    expect(await count('subscriptions', ben)).toBe(1);

    expect((await setStatus([ann, ben], 'active')).status).toBe(200);
    expect(await listed()).toEqual({ Ann: 'active', Ben: 'active' });
  });

  it('deletes members without payments and keeps the others as inactive', async () => {
    const [paid, donor, unpaid, plain] = [await addMember('Paid'), await addMember('Donor'), await addMember('Unpaid'), await addMember('Plain')];
    expect((await renew([paid])).status).toBe(201);
    const categoryId = await create(club, '/v1/income-categories', { name: 'Gifts' });
    await create(club, '/v1/income', { categoryId, source: 'Donor', memberId: donor, amount: '5.00', receivedOn: today });
    expect((await send('POST', `/v1/members/${unpaid}/subscriptions`, { planId, startDate: today })).status).toBe(201);

    const result = await remove([paid, donor, unpaid, plain]);
    expect(result).toEqual({ status: 200, json: { deleted: [unpaid, plain], madeInactive: [paid, donor] } });
    expect(await listed('&search=silva&filter[recordStatus]=inactive')).toEqual({ Paid: 'inactive', Donor: 'inactive' });
    expect((await send('GET', `/v1/members/${plain}`)).status).toBe(404);
    expect([await count('subscription_dues', unpaid), await count('subscriptions', unpaid)]).toEqual([0, 0]);
    expect([await count('subscription_payments', paid), await count('income', donor)]).toEqual([1, 1]);
  });

  it('changes nothing when one of the members belongs to another club', async () => {
    const mine = await addMember('Mine');
    const theirs = await addMember('Theirs', other);
    expect((await remove([mine, theirs])).status).toBe(404);
    expect((await setStatus([mine, theirs], 'inactive')).status).toBe(404);
    expect((await send('GET', `/v1/members/${mine}`)).json?.status).toBe('lapsed');
    expect((await send('GET', `/v1/members/${theirs}`, undefined, { club: other })).status).toBe(200);
    expect((await remove([])).status).toBe(400);
  });
});

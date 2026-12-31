import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { club, create, other, send, startTwoClubs, stopTwoClubs, type Json } from './helpers/two-clubs.js';

type Page = { total?: number; hasMore: boolean };
const list = async (path: string) => {
  const { status, json } = await send('GET', path);
  expect(status).toBe(200);
  return { ids: (json?.items as Json[]).map((row) => String(row.id)), page: json?.page as Page };
};
const today = new Date().toISOString().slice(0, 10);

describe('list totals', () => {
  beforeAll(startTwoClubs, 60_000);
  afterAll(stopTwoClubs);

  it.each([
    ['/v1/venues', (n: number) => ({ name: `Ground ${n}` })],
    ['/v1/members', (n: number) => ({ firstName: `Member${n}`, lastName: 'Silva' })],
    ['/v1/players', (n: number) => ({ firstName: `Player${n}`, lastName: 'Silva' })],
    ['/v1/income', (n: number) => ({ source: `Gift ${n}`, amount: '5.00', receivedOn: today })],
    ['/v1/expenses', (n: number) => ({ payee: `Shop ${n}`, amount: '5.00', incurredOn: today })],
  ])('%s counts every row of the club, and its pages neither repeat nor miss one', async (path, body) => {
    const before = (await list(`${path}?limit=100&offset=0`)).page.total!;
    const extra: Json =
      path === '/v1/income'
        ? { categoryId: await create(club, '/v1/income-categories', { name: 'Gifts' }) }
        : path === '/v1/expenses'
          ? { categoryId: await create(club, '/v1/expense-categories', { name: 'Kit' }) }
          : {};
    for (let n = 1; n <= 5; n += 1) await create(club, path, { ...body(n), ...extra });
    if (path === '/v1/venues' || path === '/v1/members') await create(other, path, body(9));

    const total = before + 5;
    const seen: string[] = [];
    for (let offset = 0; offset < total; offset += 2) {
      const { ids, page } = await list(`${path}?limit=2&offset=${offset}`);
      expect(page.total).toBe(total);
      expect(page.hasMore).toBe(offset + 2 < total);
      seen.push(...ids);
    }
    expect(new Set(seen).size).toBe(total);
    expect(seen).toHaveLength(total);
  });

  it('counts only the rows that match the search, and every user of the club', async () => {
    expect((await list('/v1/members?limit=2&offset=0&search=member3')).page.total).toBe(1);
    const users = await list('/v1/users?limit=100&offset=0');
    expect(users.page.total).toBe(users.ids.length);
  });
});

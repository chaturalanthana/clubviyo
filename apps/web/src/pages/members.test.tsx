import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { feedback } from '@cluberp/ui';
import { MembersPage } from './members.js';

const denied = new Set<string>();
vi.mock('../auth.js', () => ({ useAuth: () => ({ can: (key: string) => !denied.has(key) }) }));

const member = (id: string, firstName: string, status = 'active') => ({
  id,
  code: id,
  firstName,
  lastName: 'Silva',
  status,
  subscriptionStatus: status === 'inactive' ? 'inactive' : 'lapsed',
});
const MEMBERS = [member('m1', 'Ann'), member('m2', 'Ben'), member('m3', 'Cal', 'inactive')];

let container: HTMLDivElement;
let root: Root;
let writes: { path: string; body: unknown }[];
let reads: string[];
let total: number;

const press = (label: string, scope = '') =>
  act(async () => {
    const match = [...document.querySelectorAll<HTMLElement>(`${scope} button, ${scope} input[type="checkbox"]`)].find(
      (el) => el.textContent?.trim() === label || el.getAttribute('aria-label') === label,
    );
    if (!match) throw new Error(`No "${label}"`);
    match.click();
  });

describe('members list', () => {
  beforeEach(async () => {
    denied.clear();
    writes = [];
    reads = [];
    total = MEMBERS.length;
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, init?: RequestInit) => {
        if (init?.method === 'POST') writes.push({ path, body: JSON.parse(String(init.body)) });
        else reads.push(path);
        const offset = Number(new URLSearchParams(path.split('?')[1]).get('offset') ?? 0);
        const reply = path.endsWith('/remove')
          ? { deleted: ['m1'], madeInactive: ['m2'] }
          : { items: offset < total ? MEMBERS : [], page: { limit: 25, offset, total, hasMore: offset + 25 < total, nextCursor: null }, sort: '', filters: {} };
        return new Response(JSON.stringify(reply), { status: 200 });
      }),
    );
    for (const kind of ['success', 'warning', 'error'] as const) vi.spyOn(feedback, kind).mockImplementation(() => undefined);
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const show = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter>
            <MembersPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await vi.waitFor(() => expect(container.textContent).toContain('m1'));
  };

  it('removes the selected members after a confirmation and says who was kept', async () => {
    await show();
    await press('Select Ann Silva');
    await press('Select Ben Silva');
    await press('Remove');
    expect(writes).toEqual([]);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Remove 2 members?');
    await press('Remove', '[role="dialog"]');
    await vi.waitFor(() => expect(writes).toEqual([{ path: '/v1/members/remove', body: { memberIds: ['m1', 'm2'] } }]));
    await vi.waitFor(() =>
      expect(feedback.warning).toHaveBeenCalledWith('Ann Silva removed. Ben Silva has payment records, so the member was made inactive instead.'),
    );
    expect(container.textContent).not.toContain('selected');
  });

  it('changes only the members that are not already inactive, and blocks payments for inactive ones', async () => {
    await show();
    await press('Select Ann Silva');
    await press('Select Cal Silva');
    await press('Record payment (2)');
    expect(feedback.error).toHaveBeenCalledWith('Cal Silva is inactive. Make them active first.');
    await press('Make inactive');
    await press('Make inactive', '[role="dialog"]');
    await vi.waitFor(() => expect(writes).toEqual([{ path: '/v1/members/status', body: { memberIds: ['m1'], status: 'inactive' } }]));
  });

  it('shows page numbers, and goes to the last page when the open one is empty', async () => {
    total = 1551;
    await show();
    const pages = () => [...container.querySelectorAll('[aria-label^="Page "]')].map((el) => el.textContent);
    expect(pages()).toEqual(['1', '2', '3', '4', '63']);
    expect(container.textContent).toContain('of 1551');
    await press('Page 63');
    await vi.waitFor(() => expect(container.querySelector('[aria-current="page"]')?.textContent).toBe('63'));
    expect(reads.at(-1)).toContain('offset=1550');

    total = 60;
    await press('Page 62');
    await vi.waitFor(() => expect(container.querySelector('[aria-current="page"]')?.textContent).toBe('3'));
    expect(pages()).toEqual(['1', '2', '3']);
  });

  it('hides the actions from users who are not allowed to use them', async () => {
    denied.add('members.edit').add('members.delete');
    await show();
    await press('Select Ann Silva');
    expect(container.textContent).not.toContain('selected');
  });
});

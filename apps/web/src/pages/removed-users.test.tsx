import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { feedback } from '@cluberp/ui';
import { MatchSetupModal } from './match-setup-modal.js';
import { StaffFormPage } from './staff-form.js';
import { UsersPage } from './users.js';

vi.mock('../auth.js', () => ({ useAuth: () => ({ can: () => true }) }));

const USER = { id: 'u1', email: 'kamal@club.test', displayName: 'Kamal Perera', status: 'active', roleName: 'Coach', permissions: [] };
const list = (items: unknown[], hasMore = false) => ({ items, page: { limit: 100, offset: 0, hasMore, nextCursor: null }, sort: '', filters: {} });

let container: HTMLDivElement;
let root: Root;
let replies: Record<string, unknown>;
let requests: { method: string; path: string; body: unknown }[];

const render = (page: ReactNode, url = '/') =>
  act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[url]}>{page}</MemoryRouter>
      </QueryClientProvider>,
    );
  });

function click(selector: string, label: string) {
  const match = [...document.querySelectorAll<HTMLElement>(selector)].find((el) =>
    `${el.textContent} ${el.getAttribute('aria-label') ?? ''} ${el.title}`.includes(label),
  );
  if (!match) throw new Error(`No "${label}" in: ${document.body.textContent}`);
  return act(async () => match.click());
}

const options = () => [...document.querySelectorAll('[role="option"]')].map((option) => option.textContent);
const selected = (id: string) => document.querySelector(`#${id}`)?.textContent;

beforeEach(() => {
  requests = [];
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const path = new URL(url, 'http://localhost').pathname;
      requests.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const reply = replies[`${method} ${path}`];
      return reply
        ? new Response(JSON.stringify(reply), { status: 200 })
        : new Response(JSON.stringify({ code: 'NOT_FOUND', message: `No reply for ${path}`, correlationId: 'c' }), { status: 404 });
    }),
  );
  vi.spyOn(feedback, 'success').mockImplementation(() => undefined);
  vi.spyOn(feedback, 'fromApi').mockImplementation(() => undefined);
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('deleting a user', () => {
  it.each([
    [true, 'Kamal Perera no longer has access to this club. Their account and past records were kept.'],
    [false, 'Kamal Perera deleted.'],
  ])('says what happened when accountKept is %s', async (accountKept, message) => {
    replies = { 'GET /v1/users': list([USER]), 'DELETE /v1/users/u1': { id: 'u1', accountKept } };
    await render(<UsersPage />);
    await vi.waitFor(() => expect(container.textContent).toContain('Kamal Perera'));
    await click('button', 'Row actions');
    await click('[role="menu"] button', 'Delete');
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Records they created are kept.');
    await click('[role="dialog"] button', 'Delete');
    await vi.waitFor(() => expect(feedback.success).toHaveBeenCalledWith(message));
  });
});

describe('match recorders', () => {
  it('shows an assigned recorder who lost access, so they can be unticked', async () => {
    replies = {
      'GET /v1/players': list([]),
      'GET /v1/fixtures/f1/squad': { items: [] },
      'GET /v1/users': list([USER]),
      'GET /v1/fixtures/f1/recorders': {
        items: [
          { userId: 'u1', displayName: 'Kamal Perera', hasAccess: true },
          { userId: 'gone', displayName: 'Nimal Silva', hasAccess: false },
        ],
      },
      'PUT /v1/fixtures/f1/recorders': { items: [] },
    };
    await render(<MatchSetupModal fixture={{ id: 'f1', squadId: null }} onClose={() => undefined} />);
    await vi.waitFor(() => expect(document.body.textContent).toContain('Kamal Perera (kamal@club.test)'));
    await click('label', 'Nimal Silva (no longer has access)');
    await click('button', 'Save recorders');
    await vi.waitFor(() => expect(requests.find((request) => request.method === 'PUT')?.body).toEqual({ userIds: ['u1'] }));
  });
});

describe('staff form', () => {
  const role = (id: string, name: string, status: string) => ({ id, code: id, name, status });
  const roles = list([role('r1', 'Head coach', 'active'), role('r2', 'Kit manager', 'inactive'), role('r3', 'Old role', 'inactive')]);
  const form = (
    <Routes>
      <Route path="/new" element={<StaffFormPage />} />
      <Route path="/staff/:id" element={<StaffFormPage />} />
    </Routes>
  );
  const staff = { id: 's1', code: 'STF-1', firstName: 'A', lastName: 'B', status: 'active', squadIds: [], staffRoleId: 'r2', userId: 'gone' };

  it("lists the club's active staff roles", async () => {
    replies = { 'GET /v1/staff-roles': roles, 'GET /v1/squads': { items: [] }, 'GET /v1/users': list([USER]) };
    await render(form, '/new');
    await click('#s-role', 'Unassigned');
    await vi.waitFor(() => expect(options()).toEqual(['Unassigned', 'Head coach']));
  });

  it.each([
    [false, 'Removed user (no longer has access)'],
    [true, 'Current login account'],
  ])('keeps an inactive role and an unlisted login selected (more users: %s)', async (hasMore, label) => {
    replies = {
      'GET /v1/staff-roles': roles,
      'GET /v1/squads': { items: [] },
      'GET /v1/users': list([USER], hasMore),
      'GET /v1/staff/s1': staff,
    };
    await render(form, '/staff/s1');
    await vi.waitFor(() => expect(selected('s-role')).toBe('Kit manager (inactive)'));
    await vi.waitFor(() => expect(selected('s-user')).toBe(label));
    await click('#s-role', 'Kit manager');
    expect(options()).toEqual(['Unassigned', 'Head coach', 'Kit manager (inactive)']);
  });
});

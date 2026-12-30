import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { feedback } from '@cluberp/ui';
import { NamedRegistryPage } from './named-registry.js';

vi.mock('../auth.js', () => ({ useAuth: () => ({ can: () => true }) }));

const RECORD = { id: 'a1', code: 'POS-0001', name: 'Fly-half', status: 'active', createdAt: '2026-12-01T00:00:00.000Z' };
const PAGE = { items: [RECORD], page: { limit: 20, offset: 0, total: 1, hasMore: false, nextCursor: null }, sort: '', filters: {} };

let container: HTMLDivElement;
let root: Root;
let deleteResponse: Response;

function click(selector: string, label: string) {
  const match = [...document.querySelectorAll<HTMLButtonElement>(selector)].find((el) =>
    `${el.textContent} ${el.getAttribute('aria-label') ?? ''} ${el.title}`.includes(label),
  );
  if (!match) throw new Error(`No "${label}" button in: ${document.body.textContent}`);
  return act(async () => match.click());
}

async function deleteRecord() {
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <NamedRegistryPage title="Player positions" path="/v1/player-positions" description="" />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await vi.waitFor(() => expect(container.textContent).toContain('Fly-half'));
  await click('button', 'Row actions');
  await click('[role="menu"] button', 'Delete');
  await click('[role="dialog"] button', 'Delete');
}

describe('deleting a registry record', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === 'DELETE' ? deleteResponse : new Response(JSON.stringify(PAGE), { status: 200 }),
      ),
    );
    vi.spyOn(feedback, 'success').mockImplementation(() => undefined);
    vi.spyOn(feedback, 'warning').mockImplementation(() => undefined);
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

  it('says the record was deleted', async () => {
    deleteResponse = new Response(null, { status: 204 });
    await deleteRecord();
    await vi.waitFor(() => expect(feedback.success).toHaveBeenCalledWith('Fly-half deleted.'));
    expect(feedback.warning).not.toHaveBeenCalled();
  });

  it('says a record in use was made inactive', async () => {
    deleteResponse = new Response(JSON.stringify({ ...RECORD, status: 'inactive' }), { status: 200 });
    await deleteRecord();
    await vi.waitFor(() =>
      expect(feedback.warning).toHaveBeenCalledWith('Fly-half is in use, so it was made inactive instead of deleted.'),
    );
    expect(feedback.success).not.toHaveBeenCalled();
  });

  it('shows why a delete failed', async () => {
    const body = { code: 'NOT_FOUND', message: 'Resource not found.', correlationId: 'c' };
    deleteResponse = new Response(JSON.stringify(body), { status: 404 });
    await deleteRecord();
    await vi.waitFor(() => expect(feedback.fromApi).toHaveBeenCalledWith(body));
  });
});

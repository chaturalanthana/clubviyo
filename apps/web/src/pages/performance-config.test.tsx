import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OptionSetDetailPage } from './performance-config.js';

let permissions: string[];
vi.mock('../auth.js', () => ({ useAuth: () => ({ can: (key: string) => permissions.includes(key) }) }));

type Item = { id: string; code: string; label: string; sortOrder: number; status: string; countsTowardAttendance: boolean };
type Write = { method: string; path: string; body: Record<string, unknown> };

let container: HTMLDivElement;
let root: Root;
let set: { id: string; code: string; name: string; status: string; items: Item[] };
let writes: Write[];

function item(code: string, label: string, countsTowardAttendance: boolean): Item {
  return { id: code, code, label, sortOrder: 0, status: 'active', countsTowardAttendance };
}

async function fakeApi(path: string, init?: RequestInit) {
  if (init?.method) {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    writes.push({ method: init.method, path, body });
    const target = set.items.find((row) => path.endsWith(`/items/${row.id}`));
    if (target) Object.assign(target, body);
  }
  return new Response(JSON.stringify(set), { status: 200 });
}

async function open() {
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/config/option-sets/set']}>
          <Routes>
            <Route path="/config/option-sets/:id" element={<OptionSetDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await vi.waitFor(() => expect(container.querySelectorAll('tbody tr')).toHaveLength(set.items.length));
}

const toggle = (label: string) =>
  container.querySelector<HTMLInputElement>(`[aria-label="${label} counts as attended"]`)!;
const checkbox = () => container.querySelector<HTMLInputElement>('form input[type="checkbox"]')!;

function button(label: string): HTMLButtonElement {
  return [...container.querySelectorAll('button')].find((el) => el.textContent?.includes(label))!;
}

async function typeLabel(value: string) {
  const input = container.querySelector<HTMLInputElement>('[placeholder="Label"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('attendance status setting', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal('fetch', vi.fn(fakeApi));
    permissions = ['config.view', 'config.create', 'config.edit', 'config.delete'];
    writes = [];
    set = {
      id: 'set',
      code: 'attendance_status',
      name: 'Attendance',
      status: 'active',
      items: [item('present', 'Present', true), item('late', 'Late', true), item('absent', 'Absent', false)],
    };
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows each status and saves only the setting when it is toggled', async () => {
    await open();
    expect(['Present', 'Late', 'Absent'].map((label) => toggle(label).checked)).toEqual([true, true, false]);

    await act(async () => toggle('Late').click());

    await vi.waitFor(() => expect(toggle('Late').checked).toBe(false));
    expect(writes).toEqual([
      { method: 'PATCH', path: '/v1/option-sets/set/items/late', body: { countsTowardAttendance: false } },
    ]);
  });

  it('starts a new status from the default for its code and saves the admin choice', async () => {
    set.items = [item('present', 'Present', true)];
    await open();
    await typeLabel('Late');
    expect(checkbox().checked).toBe(true);
    await typeLabel('Partial');
    expect(checkbox().checked).toBe(false);

    await act(async () => checkbox().click());
    await act(async () => button('Add item').click());

    await vi.waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({ method: 'POST', body: { label: 'Partial', countsTowardAttendance: true } });
  });

  it('is read-only without edit permission', async () => {
    permissions = ['config.view'];
    await open();
    expect(toggle('Late').disabled).toBe(true);
  });

  it('is not shown for other option sets', async () => {
    set.code = 'availability_status';
    await open();
    expect(container.textContent).not.toContain('Counts as attended');
  });
});

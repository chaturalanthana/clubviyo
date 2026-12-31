import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ParameterFormPage, TemplateBuilderPage } from './performance-config.js';

vi.mock('../auth.js', () => ({ useAuth: () => ({ can: () => true }) }));

type Write = { method: string; path: string; body: { definition?: Record<string, unknown> } };

const PARAMETER = {
  id: 'p1',
  code: 'tackle',
  name: 'Tackle quality',
  status: 'active',
  version: 1,
  currentVersion: {
    id: 'v1',
    version: 1,
    valueType: 'option',
    unitId: null,
    optionSetId: 'set',
    minValue: null,
    maxValue: null,
    scoringMethod: 'option_map',
    scoringConfig: { higherIsBetter: true },
    options: [
      { code: 'poor', label: 'Poor', score: 0 },
      { code: 'good', label: 'Good', score: 60 },
    ],
  },
  versions: [{ id: 'v1', version: 1 }],
};

const LIST = [
  { id: 'a', name: 'Sprint', status: 'active', valueType: 'number', versionId: 'a1' },
  { id: 'b', name: 'Effort', status: 'active', valueType: 'boolean', versionId: 'b1' },
  { id: 'c', name: 'Old test', status: 'inactive', valueType: 'text', versionId: 'c1' },
];

const TEMPLATE = {
  id: 't1',
  code: 'speed',
  name: 'Speed',
  kind: 'assessment',
  status: 'active',
  version: 1,
  currentVersion: {
    id: 'tv1',
    version: 1,
    definition: {
      parameters: [
        { parameterId: 'a', parameterVersionId: 'a1', required: true, sortOrder: 0 },
        { parameterId: 'b', parameterVersionId: 'b1', required: false, sortOrder: 1 },
      ],
    },
  },
};

let container: HTMLDivElement;
let root: Root;
let writes: Write[];
let added: typeof LIST;

async function fakeApi(path: string, init?: RequestInit) {
  if (init?.method) writes.push({ method: init.method, path, body: JSON.parse(String(init.body)) as Write['body'] });
  if (init?.method === 'POST' && path === '/v1/parameters') {
    added.push({ id: 'n', name: 'Plank', status: 'active', valueType: 'boolean', versionId: 'n1' });
    return new Response(JSON.stringify(added[0]), { status: 201 });
  }
  return new Response(JSON.stringify(path.endsWith('/p1') ? PARAMETER : path.endsWith('/t1') ? TEMPLATE : { items: path === '/v1/parameters' ? [...LIST, ...added] : [] }), { status: 200 });
}

async function open(id: string, page: 'parameters' | 'templates' = 'parameters') {
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/config/${page}/${id}`]}>
          <Routes>
            <Route path="/config/parameters" element={<p>list</p>} />
            <Route path="/config/parameters/:id" element={<ParameterFormPage />} />
            <Route path="/config/templates" element={<p>list</p>} />
            <Route path="/config/templates/:id" element={<TemplateBuilderPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
}

const field = (label: string) => container.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
const labels = () => [...container.querySelectorAll<HTMLInputElement>('[placeholder="Option"]')].map((el) => el.value);

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function click(label: string) {
  const button = [...document.body.querySelectorAll('button')].find(
    (el) => el.getAttribute('aria-label') === label || el.textContent?.trim() === label,
  )!;
  await act(async () => button.click());
}

async function choose(group: string, value: string) {
  await act(async () => document.body.querySelector<HTMLInputElement>(`input[name="${group}"][value="${value}"]`)!.click());
}

const shown = () => [...container.querySelectorAll('form h2')].map((el) => el.textContent);
const hasField = (id: string) => container.querySelector(`#${id}`) !== null;

describe('parameter and template forms', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal('fetch', vi.fn(fakeApi));
    writes = [];
    added = [];
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('edits the options on the parameter and keeps the codes of existing ones', async () => {
    await open('p1');
    await vi.waitFor(() => expect(labels()).toEqual(['Poor', 'Good']));
    expect(container.textContent).not.toContain('Saving creates version');

    await click('Remove option 1');
    expect(container.textContent).toContain('Saving creates version 2.');
    await type(field('Option 1'), 'Solid');
    await act(async () => {
      field('Option 1').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(labels()).toEqual(['Solid', '']);
    await type(field('Option 2'), 'Excellent');

    await click('Save parameter');
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Enter a score for each option.');
    expect(writes).toEqual([]);

    await type(field('Score for option 2'), '100');
    await click('Save parameter');
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({ method: 'PATCH', path: '/v1/parameters/p1' });
    expect(writes[0]!.body.definition?.options).toEqual([
      { code: 'good', label: 'Solid', score: 60 },
      { label: 'Excellent', score: 100 },
    ]);
  });

  it('does not publish a version when nothing in the definition changed', async () => {
    await open('p1');
    await vi.waitFor(() => expect(labels()).toEqual(['Poor', 'Good']));
    await click('Save parameter');
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.body).not.toHaveProperty('definition');
  });

  it('shows only the fields that fit the value type', async () => {
    await open('new');
    const base = ['Details', 'Value type'];
    expect(shown()).toEqual([...base, 'Unit and limits', 'Scoring']);
    expect(hasField('p-points')).toBe(false);
    await choose('scoring', 'linear');
    expect(container.textContent).toContain('Lower is better');

    await choose('value-type', 'text');
    expect(shown()).toEqual(base);
    await choose('value-type', 'boolean');
    expect(shown()).toEqual([...base, 'Scoring']);
    expect(container.textContent).not.toContain('Lower is better');
    await choose('scoring', 'points');
    expect(hasField('p-points')).toBe(true);

    await choose('value-type', 'rating');
    expect(shown()).toEqual([...base, 'Scoring', 'Options']);
    expect(hasField('p-points')).toBe(false);
    expect(labels()).toEqual(['1', '2', '3', '4', '5']);
    await choose('value-type', 'option');
    expect(labels()).toEqual(['', '']);
    await type(field('Option 1'), 'Mine');
    await choose('value-type', 'rating');
    expect(labels()).toEqual(['Mine', '']);
  });

  it('checks the limits and does not send values hidden by the value type', async () => {
    await open('new');
    const input = (id: string) => container.querySelector<HTMLInputElement>(`#${id}`)!;
    await click('Create parameter');
    expect(container.textContent).toContain('Enter a name.');
    await type(input('p-name'), 'Warm up done');
    await type(input('p-min'), '10');
    await type(input('p-max'), '5');
    await click('Create parameter');
    expect(container.textContent).toContain('Maximum must be higher than minimum.');
    await type(input('p-max'), 'abc');
    await click('Create parameter');
    expect(container.textContent).toContain('Enter a number.');
    expect(writes).toEqual([]);

    await choose('value-type', 'boolean');
    await click('Create parameter');
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.body.definition).toEqual({
      valueType: 'boolean',
      unitId: null,
      minValue: null,
      maxValue: null,
      scoringMethod: 'none',
      scoringConfig: {},
    });
  });

  it('builds a template in the chosen order', async () => {
    await open('new', 'templates');
    await vi.waitFor(() => expect(container.textContent).toContain('Sprint'));
    expect(container.textContent).not.toContain('Old test');
    await click('Create template');
    expect(container.textContent).toContain('Enter a name.');
    expect(container.textContent).toContain('Add at least one parameter.');
    expect(writes).toEqual([]);

    await type(container.querySelector<HTMLInputElement>('#t-name')!, 'Fitness');
    await choose('kind', 'evaluation');
    await click('Add Sprint');
    await click('Add Effort');
    await click('Move Effort up');
    await act(async () => field('Sprint is required').click());
    await click('Create template');
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.body).toEqual({
      name: 'Fitness',
      code: 'fitness',
      kind: 'evaluation',
      definition: {
        parameters: [
          { parameterId: 'b', required: true, sortOrder: 0 },
          { parameterId: 'a', required: false, sortOrder: 1 },
        ],
      },
    });
  });

  it('publishes a template version only when its parameters change', async () => {
    await open('t1', 'templates');
    await vi.waitFor(() => expect(container.textContent).toContain('Effort'));
    expect(container.textContent).not.toContain('Saving creates version');
    await click('Remove Effort');
    expect(container.textContent).toContain('Saving creates version 2');
    await click('Add Effort');
    await act(async () => field('Effort is required').click());
    expect(container.textContent).not.toContain('Saving creates version');
    await click('Save template');
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.body).toEqual({ name: 'Speed', status: 'active' });
  });

  it('creates a parameter from the template and adds it without losing the template', async () => {
    await open('new', 'templates');
    await vi.waitFor(() => expect(container.textContent).toContain('Sprint'));
    await type(container.querySelector<HTMLInputElement>('#t-name')!, 'Fitness');
    await click('Add Sprint');
    await click('New parameter');
    const cancel = [...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((el) => el.textContent === 'Cancel')!;
    await act(async () => cancel.click());
    expect(document.body.querySelector('#p-name')).toBeNull();
    expect(container.querySelector<HTMLInputElement>('#t-name')!.value).toBe('Fitness');
    await click('New parameter');
    await type(document.body.querySelector<HTMLInputElement>('#p-name')!, 'Plank');
    await choose('value-type', 'boolean');
    await click('Create and add');
    await vi.waitFor(() => expect(container.textContent).toContain('Plank'));
    expect(document.body.querySelector('#p-name')).toBeNull();
    expect(writes.map((write) => write.path)).toEqual(['/v1/parameters']);

    await click('Create template');
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]).toMatchObject({
      path: '/v1/templates',
      body: { name: 'Fitness', definition: { parameters: [{ parameterId: 'a' }, { parameterId: 'n', required: true }] } },
    });
  });
});

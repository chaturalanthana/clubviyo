import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ParameterValueType,
  ScoringMethod,
  TemplateKind,
} from '@cluberp/shared';
import {
  Button,
  ConfirmDialog,
  DataTable,
  FilterBar,
  FormField,
  Modal,
  PageHeader,
  SelectInput,
  StatusBadge,
  Switch,
  TextInput,
  feedback,
} from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { useAuth } from '../auth.js';
import { itemsAsList } from '../list-response.js';
import { ACTION_COLUMN_BASE, DeleteActionButton, EditActionButton, RowActions } from '../row-actions.js';
import { useListPaging } from '../use-list-paging.js';

type NamedItem = { id: string; code: string; name: string; status: string };
type UnitItem = NamedItem & { symbol: string; isDefault: boolean };
type OptionItem = {
  id: string;
  code: string;
  label: string;
  sortOrder: number;
  status: string;
};
type OptionSet = NamedItem & { items?: OptionItem[] };
type ParameterRow = {
  id: string;
  code: string;
  name: string;
  status: string;
  versionId: string | null;
  version: number | null;
  valueType: string | null;
  unitId: string | null;
  optionSetId: string | null;
};
type ParameterDetail = ParameterRow & {
  currentVersion: {
    id: string;
    version: number;
    valueType: ParameterValueType;
    unitId: string | null;
    optionSetId: string | null;
    minValue: string | null;
    maxValue: string | null;
    scoringMethod: ScoringMethod;
    scoringConfig: Record<string, unknown>;
    options: Array<{ code: string; label: string; score: number | null }>;
  } | null;
  versions: Array<{ id: string; version: number }>;
};
type TemplateRow = {
  id: string;
  code: string;
  name: string;
  kind: TemplateKind;
  status: string;
  version: number | null;
};
type TemplateDetail = TemplateRow & {
  currentVersion: {
    id: string;
    version: number;
    definition: { parameters: Array<{ parameterId: string; parameterVersionId: string; required: boolean; sortOrder: number }> };
  } | null;
};
type TargetRow = {
  id: string;
  parameterId: string;
  squadId: string | null;
  targetValue: string | null;
  minValue: string | null;
  maxValue: string | null;
  comparison: 'gte' | 'lte' | 'between';
  status: string;
};

function useConfigAccess() {
  const auth = useAuth();
  return {
    canCreate: auth.can('config.create') || auth.can('performance.administer'),
    canEdit: auth.can('config.edit') || auth.can('performance.administer'),
    canDelete: auth.can('config.delete') || auth.can('performance.administer'),
  };
}

function slugCode(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

function saveError(error: unknown, fallback: string) {
  if (error instanceof ApiClientError) feedback.fromApi(error.body);
  else feedback.error(fallback);
}

function codeFieldMessage(error: unknown): string | undefined {
  if (error instanceof ApiClientError) return error.body.fields?.code;
  return undefined;
}

export function MeasurementUnitsPage() {
  const access = useConfigAccess();
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<UnitItem | null>(null);
  const [remove, setRemove] = useState<UnitItem | null>(null);
  const [form, setForm] = useState({ name: '', code: '', symbol: '', status: 'active' });
  const [codeError, setCodeError] = useState<string>();
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['measurement-units'],
    queryFn: () => api<{ items: UnitItem[] }>('/v1/measurement-units'),
  });
  const data = useMemo(
    () =>
      itemsAsList(query.data?.items, {
        search: applied,
        match: (row, value) => `${row.code} ${row.name} ${row.symbol}`.toLowerCase().includes(value),
        limit,
        offset,
      }),
    [query.data, applied, limit, offset],
  );
  const save = useMutation({
    mutationFn: () =>
      api(edit ? `/v1/measurement-units/${edit.id}` : '/v1/measurement-units', {
        method: edit ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          code: form.code.trim() || slugCode(form.name),
          symbol: form.symbol.trim(),
          status: form.status,
        }),
      }),
    onSuccess: () => {
      feedback.success(edit ? 'Unit updated.' : 'Unit created.');
      setOpen(false);
      setEdit(null);
      setCodeError(undefined);
      void queryClient.invalidateQueries({ queryKey: ['measurement-units'] });
    },
    onError: (error) => {
      setCodeError(codeFieldMessage(error));
      saveError(error, 'Could not save unit.');
    },
  });
  const destroy = useMutation({
    // The API returns the unit when it is in use and was made inactive, and nothing when it was deleted.
    mutationFn: (unit: UnitItem) => api<UnitItem | undefined>(`/v1/measurement-units/${unit.id}`, { method: 'DELETE' }),
    onSuccess: (kept, unit) => {
      if (kept) feedback.warning(`${unit.name} is in use, so it was made inactive instead of deleted.`);
      else feedback.success(`${unit.name} deleted.`);
      setRemove(null);
      void queryClient.invalidateQueries({ queryKey: ['measurement-units'] });
    },
    onError: (error) => saveError(error, 'Could not delete unit.'),
  });

  return (
    <div>
      <PageHeader
        title="Measurement units"
        description="Units used by numeric parameters. Default units are read-only. Add your own if you need more."
      />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search units"
        onSubmit={() => {
          setOffset(0);
          setApplied(search);
        }}
        onReset={() => {
          setSearch('');
          setApplied('');
          setOffset(0);
        }}
        actions={
          access.canCreate ? (
            <Button
              onClick={() => {
                setEdit(null);
                setForm({ name: '', code: '', symbol: '', status: 'active' });
                setCodeError(undefined);
                setOpen(true);
              }}
            >
              New
            </Button>
          ) : null
        }
      />
      <DataTable
        data={data}
        loading={query.isLoading}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        columns={[
          { id: 'code', header: 'Code', cell: (row) => row.code },
          { id: 'name', header: 'Name', cell: (row) => row.name },
          { id: 'symbol', header: 'Symbol', cell: (row) => row.symbol },
          { id: 'type', header: 'Type', cell: (row) => (row.isDefault ? 'Default' : 'Added by club') },
          { id: 'status', header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                {access.canEdit && !row.isDefault ? (
                  <EditActionButton
                    onClick={() => {
                      setEdit(row);
                      setForm({ name: row.name, code: row.code, symbol: row.symbol, status: row.status });
                      setCodeError(undefined);
                      setOpen(true);
                    }}
                  />
                ) : null}
                {access.canDelete && !row.isDefault ? <DeleteActionButton onClick={() => setRemove(row)} /> : null}
              </RowActions>
            ),
          },
        ]}
      />
      <Modal open={open} title={edit ? 'Edit unit' : 'New unit'} onOpenChange={setOpen}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <FormField label="Name" htmlFor="unit-name" required>
            <TextInput id="unit-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </FormField>
          <FormField label="Code" htmlFor="unit-code" error={codeError}>
            <TextInput
              id="unit-code"
              value={form.code}
              onChange={(e) => {
                setCodeError(undefined);
                setForm({ ...form, code: e.target.value });
              }}
            />
          </FormField>
          <FormField label="Symbol" htmlFor="unit-symbol" required>
            <TextInput id="unit-symbol" value={form.symbol} onChange={(e) => setForm({ ...form, symbol: e.target.value })} />
          </FormField>
          {edit ? (
            <FormField label="Status" htmlFor="unit-status">
              <SelectInput id="unit-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </SelectInput>
            </FormField>
          ) : null}
          <Button type="submit" disabled={save.isPending}>
            Save
          </Button>
        </form>
      </Modal>
      <ConfirmDialog
        open={Boolean(remove)}
        title="Delete unit"
        description={remove ? `Delete ${remove.name}? If a parameter uses it, it will be made inactive instead.` : ''}
        confirmLabel="Delete"
        onOpenChange={(next) => !next && setRemove(null)}
        onConfirm={() => remove && destroy.mutate(remove)}
      />
    </div>
  );
}

const VALUE_TYPES: Record<ParameterValueType, { label: string; hint: string; icon: string; scoring: ScoringMethod[] }> = {
  number: {
    label: 'Number',
    hint: 'Decimals, like 1.85',
    icon: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 9v4l2.5 1.5M10 2h4',
    scoring: ['none', 'points', 'linear'],
  },
  integer: {
    label: 'Whole number',
    hint: 'Counts, like 12',
    icon: 'M5 9h14M5 15h14M10 4 8 20M16 4l-2 16',
    scoring: ['none', 'points', 'linear'],
  },
  boolean: { label: 'Yes / No', hint: 'Done or not done', icon: 'm5 12.5 4.5 4.5L19 7.5', scoring: ['none', 'points'] },
  text: { label: 'Text', hint: 'A written note', icon: 'M5 6h14M12 6v13', scoring: ['none'] },
  option: {
    label: 'Option list',
    hint: 'Pick one from your list',
    icon: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
    scoring: ['none', 'option_map'],
  },
  rating: {
    label: 'Rating',
    hint: 'Pick a level, like 1 to 5',
    icon: 'm12 4 2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8Z',
    scoring: ['none', 'option_map'],
  },
};
const SCORING: Record<ScoringMethod, { label: string; hint: string }> = {
  none: { label: 'No score', hint: 'Only record the value' },
  points: { label: 'Points', hint: 'Value multiplied by points' },
  linear: { label: 'Scale', hint: '0 to 100, from minimum to maximum' },
  bands: { label: 'Score bands', hint: 'Keeps the bands already saved' },
  option_map: { label: 'Score per option', hint: 'Each option has its own score' },
};
const valueTypeLabel = (type: string | null) => VALUE_TYPES[type as ParameterValueType]?.label ?? type ?? '—';
const isNumeric = (valueType: ParameterValueType) => valueType === 'number' || valueType === 'integer';

type OptionRow = { key: number; code?: string; label: string; score: string };
let nextOptionKey = 0;
const newOption = (): OptionRow => ({ key: (nextOptionKey += 1), label: '', score: '' });
const hasOptions = (valueType: ParameterValueType) => valueType === 'option' || valueType === 'rating';
const RATING_LABELS = ['1', '2', '3', '4', '5'];

/** Starts a rating at 1 to 5, and never replaces anything the user entered. */
function optionsForType(valueType: ParameterValueType, rows: OptionRow[]): OptionRow[] {
  const labels = rows.map((row) => row.label.trim());
  if (valueType === 'rating' && labels.every((label) => !label)) return RATING_LABELS.map((label) => ({ ...newOption(), label }));
  const untouchedRating = labels.join() === RATING_LABELS.join() && rows.every((row) => !row.code && !row.score);
  if (valueType === 'option' && untouchedRating) return [newOption(), newOption()];
  return rows;
}

type FieldErrors = { name?: string; minValue?: string; maxValue?: string; points?: string };

function numberProblems(form: {
  valueType: ParameterValueType;
  minValue: string;
  maxValue: string;
  scoringMethod: ScoringMethod;
  points: string;
}): FieldErrors {
  const errors: FieldErrors = {};
  if (isNumeric(form.valueType)) {
    for (const key of ['minValue', 'maxValue'] as const) {
      const text = form[key].trim();
      if (!text) {
        if (form.scoringMethod === 'linear') errors[key] = 'This scoring needs a minimum and a maximum.';
      } else if (!Number.isFinite(Number(text))) errors[key] = 'Enter a number.';
      else if (form.valueType === 'integer' && !Number.isInteger(Number(text))) errors[key] = 'Enter a whole number.';
    }
    const bothSet = form.minValue.trim() && form.maxValue.trim() && !errors.minValue && !errors.maxValue;
    if (bothSet && Number(form.maxValue) <= Number(form.minValue)) errors.maxValue = 'Maximum must be higher than minimum.';
  }
  if (form.scoringMethod === 'points' && !Number.isFinite(Number(form.points))) errors.points = 'Enter a number.';
  return errors;
}

function optionsPayload(rows: OptionRow[], scored: boolean) {
  return rows
    .filter((row) => row.label.trim())
    .map((row) => ({
      ...(row.code ? { code: row.code } : {}),
      label: row.label.trim(),
      ...(scored && row.score.trim() !== '' ? { score: Number(row.score) } : {}),
    }));
}

function optionsProblem(rows: OptionRow[], scored: boolean): string | undefined {
  const filled = optionsPayload(rows, scored);
  if (filled.length === 0) return 'Add at least one option.';
  if (new Set(filled.map((row) => row.label.toLowerCase())).size !== filled.length) return 'List each option once.';
  if (scored && filled.some((row) => !Number.isFinite(row.score))) return 'Enter a score for each option.';
  return undefined;
}

function FormHeader(props: {
  title: string;
  version?: number | null;
  backLabel: string;
  onBack: () => void;
  submitLabel: string;
  canSubmit: boolean;
  saving: boolean;
  disabled: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={props.onBack}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--color-line)] bg-white text-[var(--color-ink)] hover:bg-[var(--color-bg)]"
          aria-label={props.backLabel}
          title={props.backLabel}
        >
          <Icon path="M19 12H5M12 19l-7-7 7-7" />
        </button>
        <h1 className="truncate text-xl font-bold tracking-tight text-[var(--color-ink)]">{props.title}</h1>
        {props.version ? (
          <span className="shrink-0 rounded-full bg-[var(--color-brand-tint)] px-2.5 py-1 text-xs font-semibold text-[var(--color-brand-strong)]">
            Version {props.version}
          </span>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" variant="secondary" onClick={props.onBack}>
          Cancel
        </Button>
        {props.canSubmit ? (
          <Button type="submit" loading={props.saving} disabled={props.disabled}>
            {props.submitLabel}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function Icon({ path, className = 'h-4 w-4' }: { path: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d={path} />
    </svg>
  );
}

/** `stacked` keeps the title above the fields, for forms that share the width with something else. */
function FormSection({ title, hint, stacked, children }: { title: string; hint?: string; stacked?: boolean; children: React.ReactNode }) {
  return (
    <section className={`grid gap-x-10 gap-y-4 p-6 ${stacked ? '' : 'lg:grid-cols-[200px_minmax(0,1fr)]'}`}>
      <div>
        <h2 className="text-[15px] font-semibold text-[var(--color-ink)]">{title}</h2>
        {hint ? <p className="mt-1 text-[13px] leading-5 text-[var(--color-muted)]">{hint}</p> : null}
      </div>
      <div className="min-w-0 space-y-4">{children}</div>
    </section>
  );
}

function ChoiceCards<T extends string>({
  name,
  label,
  value,
  choices,
  onChange,
}: {
  name: string;
  label: string;
  value: T;
  choices: Array<{ value: T; label: string; hint?: string; icon?: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="@container">
      <div role="radiogroup" aria-label={label} className="grid gap-3 @sm:grid-cols-2 @lg:grid-cols-3">
        {choices.map((choice) => {
          const selected = choice.value === value;
          return (
            <label
              key={choice.value}
              className={`relative flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--color-brand)]/30 ${
                selected
                  ? 'border-[var(--color-brand)] bg-[var(--color-brand-tint)]/50 ring-1 ring-[var(--color-brand)]'
                  : 'border-[var(--color-line)] bg-white hover:border-[var(--color-brand)]/45'
              }`}
            >
              <input
                type="radio"
                className="sr-only"
                name={name}
                value={choice.value}
                checked={selected}
                onChange={() => onChange(choice.value)}
              />
              {choice.icon ? (
                <span
                  className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${
                    selected ? 'bg-[var(--color-brand)] text-white' : 'bg-[var(--color-bg)] text-[var(--color-muted)]'
                  }`}
                >
                  <Icon path={choice.icon} className="h-[18px] w-[18px]" />
                </span>
              ) : null}
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-[var(--color-ink)]">{choice.label}</span>
                {choice.hint ? <span className="mt-0.5 block text-xs text-[var(--color-muted)]">{choice.hint}</span> : null}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

function OptionsEditor({
  rows,
  scored,
  error,
  onChange,
}: {
  rows: OptionRow[];
  scored: boolean;
  error?: string;
  onChange: (rows: OptionRow[]) => void;
}) {
  const [focusKey, setFocusKey] = useState<number>();
  const change = (key: number, patch: Partial<OptionRow>) => onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const add = () => {
    const row = newOption();
    setFocusKey(row.key);
    onChange([...rows, row]);
  };
  // Enter in a row would otherwise save the whole parameter before the list is finished.
  const addOnEnter = (event: React.KeyboardEvent) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    add();
  };
  return (
    <div className="space-y-2.5">
      {rows.map((row, index) => (
        <div key={row.key} className="flex items-center gap-2.5">
          <span className="w-5 shrink-0 text-center text-xs font-semibold tabular-nums text-[var(--color-muted)]" aria-hidden>
            {index + 1}
          </span>
          <div className="min-w-0 flex-1">
            <TextInput
              className="w-full"
              aria-label={`Option ${index + 1}`}
              placeholder="Option"
              value={row.label}
              autoFocus={row.key === focusKey}
              onKeyDown={addOnEnter}
              onChange={(e) => change(row.key, { label: e.target.value })}
            />
          </div>
          {scored ? (
            <div className="w-24 shrink-0">
              <TextInput
                className="w-full"
                aria-label={`Score for option ${index + 1}`}
                placeholder="Score"
                inputMode="decimal"
                value={row.score}
                onKeyDown={addOnEnter}
                onChange={(e) => change(row.key, { score: e.target.value })}
              />
            </div>
          ) : null}
          <button
            type="button"
            aria-label={`Remove option ${index + 1}`}
            title="Remove"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[var(--color-muted)] transition-colors hover:bg-red-50 hover:text-[var(--color-danger)]"
            onClick={() => onChange(rows.filter((item) => item.key !== row.key))}
          >
            <Icon path="M6 6l12 12M18 6 6 18" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="ml-[30px] inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-[var(--color-brand)] transition-colors hover:bg-[var(--color-brand-tint)]"
      >
        <Icon path="M12 5v14M5 12h14" />
        Add option
      </button>
      {error ? (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ParametersPage() {
  const access = useConfigAccess();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const query = useQuery({
    queryKey: ['parameters'],
    queryFn: () => api<{ items: ParameterRow[] }>('/v1/parameters'),
  });
  const data = useMemo(
    () =>
      itemsAsList(query.data?.items, {
        search: applied,
        match: (row, value) => `${row.code} ${row.name} ${valueTypeLabel(row.valueType)}`.toLowerCase().includes(value),
        limit,
        offset,
      }),
    [query.data, applied, limit, offset],
  );

  return (
    <div>
      <PageHeader title="Parameters" />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search parameters"
        onSubmit={() => {
          setOffset(0);
          setApplied(search);
        }}
        onReset={() => {
          setSearch('');
          setApplied('');
          setOffset(0);
        }}
        actions={access.canCreate ? <Button onClick={() => navigate('/config/parameters/new')}>New</Button> : null}
      />
      <DataTable
        data={data}
        loading={query.isLoading}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        onRowClick={(row) => navigate(`/config/parameters/${row.id}`)}
        columns={[
          { id: 'code', header: 'Code', cell: (row) => row.code },
          { id: 'name', header: 'Name', cell: (row) => row.name },
          { id: 'type', header: 'Type', cell: (row) => valueTypeLabel(row.valueType) },
          { id: 'version', header: 'Version', priority: 'primary', cell: (row) => (row.version ? `v${row.version}` : '—') },
          { id: 'status', header: 'Status', priority: 'primary', cell: (row) => <StatusBadge status={row.status} /> },
        ]}
      />
    </div>
  );
}

export function ParameterFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  return <ParameterForm id={id === 'new' ? undefined : id} onClose={() => navigate('/config/parameters')} />;
}

/** With `onCreated` it is laid out for a popup, and the caller gets the new parameter. */
function ParameterForm({ id, onClose, onCreated }: { id?: string; onClose: () => void; onCreated?: (created: ParameterRow) => void }) {
  const isNew = !id;
  const popup = Boolean(onCreated);
  const access = useConfigAccess();
  const queryClient = useQueryClient();
  const units = useQuery({ queryKey: ['measurement-units'], queryFn: () => api<{ items: UnitItem[] }>('/v1/measurement-units') });
  const detail = useQuery({
    queryKey: ['parameter', id],
    queryFn: () => api<ParameterDetail>(`/v1/parameters/${id}`),
    enabled: !isNew,
  });
  const [form, setForm] = useState({
    name: '',
    code: '',
    status: 'active',
    valueType: 'number' as ParameterValueType,
    unitId: '',
    minValue: '',
    maxValue: '',
    scoringMethod: 'none' as ScoringMethod,
    points: '',
    higherIsBetter: true,
  });
  const [options, setOptions] = useState<OptionRow[]>(() => [newOption(), newOption()]);
  const [optionsError, setOptionsError] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [hydrated, setHydrated] = useState(false);
  const [codeError, setCodeError] = useState<string>();

  useEffect(() => {
    const row = detail.data;
    if (!row || hydrated) return;
    const current = row.currentVersion;
    if (current?.options.length) {
      setOptions(
        current.options.map(({ code, label, score }) => ({ ...newOption(), code, label, score: score === null ? '' : String(score) })),
      );
    }
    setForm({
      name: row.name,
      code: row.code,
      status: row.status,
      valueType: (current?.valueType ?? 'number') as ParameterValueType,
      unitId: current?.unitId ?? '',
      minValue: current?.minValue ?? '',
      maxValue: current?.maxValue ?? '',
      scoringMethod: (current?.scoringMethod ?? 'none') as ScoringMethod,
      points: current?.scoringConfig?.points != null ? String(current.scoringConfig.points) : '',
      higherIsBetter: current?.scoringConfig?.higherIsBetter !== false,
    });
    setHydrated(true);
  }, [detail.data, hydrated]);

  const current = detail.data?.currentVersion;
  const numeric = isNumeric(form.valueType);
  const scored = form.scoringMethod === 'option_map';
  // A saved method stays available even when it is no longer offered for this value type.
  const scoringMethods = VALUE_TYPES[form.valueType].scoring.slice();
  if (current?.valueType === form.valueType && !scoringMethods.includes(current.scoringMethod)) scoringMethods.push(current.scoringMethod);

  const changeValueType = (valueType: ParameterValueType) => {
    const saved = current?.valueType === valueType ? current.scoringMethod : undefined;
    const keep = VALUE_TYPES[valueType].scoring.includes(form.scoringMethod) || saved === form.scoringMethod;
    setForm({ ...form, valueType, scoringMethod: keep ? form.scoringMethod : (saved ?? 'none') });
    setOptions(optionsForType(valueType, options));
    setOptionsError(undefined);
    setFieldErrors({});
  };

  // Fields hidden for this value type keep what was typed, in case the user switches back, but are not sent.
  const definition = {
    valueType: form.valueType,
    unitId: (numeric && form.unitId) || null,
    ...(hasOptions(form.valueType) ? { options: optionsPayload(options, scored) } : {}),
    minValue: !numeric || form.minValue.trim() === '' ? null : Number(form.minValue),
    maxValue: !numeric || form.maxValue.trim() === '' ? null : Number(form.maxValue),
    scoringMethod: form.scoringMethod,
    scoringConfig: {
      ...(form.scoringMethod === 'points' && form.points.trim() !== '' ? { points: Number(form.points) } : {}),
      ...(form.scoringMethod === 'linear' ? { higherIsBetter: form.higherIsBetter } : {}),
      ...(form.scoringMethod === 'bands' ? { bands: current?.scoringConfig?.bands } : {}),
    },
  };
  const definitionChanged =
    !current ||
    current.valueType !== form.valueType ||
    (numeric &&
      ((current.unitId ?? '') !== form.unitId ||
        String(current.minValue ?? '') !== form.minValue ||
        String(current.maxValue ?? '') !== form.maxValue)) ||
    (hasOptions(form.valueType) &&
      JSON.stringify(definition.options) !==
        JSON.stringify(
          current.options.map(({ code, label, score }) => ({ code, label, ...(scored && score !== null ? { score } : {}) })),
        )) ||
    current.scoringMethod !== form.scoringMethod ||
    (form.scoringMethod === 'points' && String(current.scoringConfig?.points ?? '') !== form.points) ||
    (form.scoringMethod === 'linear' && (current.scoringConfig?.higherIsBetter !== false) !== form.higherIsBetter);

  const unitSymbol = units.data?.items.find((unit) => unit.id === form.unitId)?.symbol;
  const nextVersion = !isNew && hydrated && definitionChanged ? (detail.data?.version ?? 0) + 1 : null;

  const save = useMutation({
    mutationFn: () => {
      if (isNew) {
        return api<ParameterRow>('/v1/parameters', {
          method: 'POST',
          body: JSON.stringify({
            name: form.name.trim(),
            code: form.code.trim() || slugCode(form.name),
            definition,
          }),
        });
      }
      return api<ParameterRow>(`/v1/parameters/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.name.trim(),
          status: form.status,
          ...(definitionChanged ? { definition } : {}),
        }),
      });
    },
    onSuccess: (row) => {
      feedback.success(isNew ? 'Parameter created.' : 'Parameter saved.');
      // Lets the caller show the new parameter before the list has been fetched again.
      if (onCreated) {
        queryClient.setQueryData<{ items: ParameterRow[] }>(['parameters'], (list) => list && { items: [...list.items, row] });
      }
      void queryClient.invalidateQueries({ queryKey: ['parameters'] });
      void queryClient.invalidateQueries({ queryKey: ['option-sets'] });
      // The form fills in once, so a cached copy would show the values from before this save.
      queryClient.removeQueries({ queryKey: ['parameter', id] });
      onCreated?.(row);
      onClose();
    },
    onError: (error) => {
      setCodeError(codeFieldMessage(error));
      saveError(error, 'Could not save parameter.');
    },
  });

  const limitField = (key: 'minValue' | 'maxValue', label: string, inputId: string) => (
    <FormField label={label} htmlFor={inputId} error={fieldErrors[key]}>
      <div className="relative">
        <TextInput
          id={inputId}
          className={`w-full ${unitSymbol ? 'pr-14' : ''}`}
          inputMode="decimal"
          placeholder="No limit"
          value={form[key]}
          onChange={(e) => {
            setFieldErrors({ ...fieldErrors, [key]: undefined });
            setForm({ ...form, [key]: e.target.value });
          }}
        />
        {unitSymbol ? (
          <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-sm text-[var(--color-muted)]">
            {unitSymbol}
          </span>
        ) : null}
      </div>
    </FormField>
  );

  return (
    <form
      className={popup ? 'ibilz-modal-form' : 'max-w-5xl space-y-5 pb-10'}
      onSubmit={(event) => {
        event.preventDefault();
        // A rename must not be blocked by a definition saved before these checks existed.
        const problem = definitionChanged && hasOptions(form.valueType) ? optionsProblem(options, scored) : undefined;
        const problems: FieldErrors = definitionChanged ? numberProblems(form) : {};
        if (!form.name.trim()) problems.name = 'Enter a name.';
        setOptionsError(problem);
        setFieldErrors(problems);
        if (!problem && Object.keys(problems).length === 0) save.mutate();
      }}
    >
      {popup ? null : (
        <FormHeader
          title={isNew ? 'New parameter' : (detail.data?.name ?? 'Parameter')}
          version={detail.data?.version}
          backLabel="Back to parameters"
          onBack={onClose}
          submitLabel={isNew ? 'Create parameter' : 'Save parameter'}
          canSubmit={isNew ? access.canCreate : access.canEdit}
          saving={save.isPending}
          disabled={!isNew && !hydrated}
        />
      )}

      {nextVersion ? (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Saving creates version {nextVersion}. Past results keep the version they were recorded with. Templates keep the old version until
          you open and save them.
        </p>
      ) : null}

      <div
        className={`divide-y divide-[var(--color-line)] ${
          popup ? 'min-h-0 flex-1 overflow-y-auto' : 'rounded-2xl border border-[var(--color-line)] bg-white shadow-[var(--shadow-card)]'
        }`}
      >
        <FormSection stacked={popup} title="Details" hint="What coaches see on the phone.">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Name" htmlFor="p-name" required error={fieldErrors.name}>
              <TextInput
                id="p-name"
                placeholder="10 m sprint"
                autoFocus={isNew}
                value={form.name}
                onChange={(e) => {
                  setFieldErrors({ ...fieldErrors, name: undefined });
                  setForm({ ...form, name: e.target.value });
                }}
              />
            </FormField>
            <FormField label="Code" htmlFor="p-code" error={codeError} help={isNew ? 'Made from the name if left empty.' : undefined}>
              <TextInput
                id="p-code"
                className="disabled:bg-[var(--color-bg)] disabled:text-[var(--color-muted)]"
                placeholder={slugCode(form.name)}
                value={form.code}
                disabled={!isNew}
                onChange={(e) => {
                  setCodeError(undefined);
                  setForm({ ...form, code: e.target.value });
                }}
              />
            </FormField>
          </div>
          {!isNew ? (
            <Switch
              aria-label="Active"
              checked={form.status === 'active'}
              onLabel="Active"
              offLabel="Inactive"
              onCheckedChange={(active) => setForm({ ...form, status: active ? 'active' : 'inactive' })}
            />
          ) : null}
        </FormSection>

        <FormSection stacked={popup} title="Value type" hint="What gets recorded for each player.">
          <ChoiceCards
            name="value-type"
            label="Value type"
            value={form.valueType}
            choices={(Object.keys(VALUE_TYPES) as ParameterValueType[]).map((type) => ({ value: type, ...VALUE_TYPES[type] }))}
            onChange={changeValueType}
          />
        </FormSection>

        {numeric ? (
          <FormSection stacked={popup} title="Unit and limits" hint="Values outside the limits are refused on the phone.">
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Unit" htmlFor="p-unit">
                <SelectInput id="p-unit" value={form.unitId} onChange={(e) => setForm({ ...form, unitId: e.target.value })}>
                  <option value="">None</option>
                  {(units.data?.items ?? [])
                    .filter((unit) => unit.status === 'active' || unit.id === form.unitId)
                    .map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {unit.name} ({unit.symbol})
                      </option>
                    ))}
                </SelectInput>
              </FormField>
              {limitField('minValue', 'Minimum', 'p-min')}
              {limitField('maxValue', 'Maximum', 'p-max')}
            </div>
          </FormSection>
        ) : null}

        {scoringMethods.length > 1 ? (
          <FormSection stacked={popup} title="Scoring" hint="How a recorded value becomes a score.">
            <ChoiceCards
              name="scoring"
              label="Scoring"
              value={form.scoringMethod}
              choices={scoringMethods.map((method) => ({
                value: method,
                label: SCORING[method].label,
                hint: method === 'points' && form.valueType === 'boolean' ? 'Given when the answer is Yes' : SCORING[method].hint,
              }))}
              onChange={(scoringMethod) => {
                setFieldErrors({});
                setOptionsError(undefined);
                setForm({ ...form, scoringMethod });
              }}
            />
            {form.scoringMethod === 'points' ? (
              <div className="max-w-[220px]">
                <FormField
                  label={form.valueType === 'boolean' ? 'Points for Yes' : 'Points'}
                  htmlFor="p-points"
                  error={fieldErrors.points}
                >
                  <TextInput
                    id="p-points"
                    inputMode="decimal"
                    placeholder="1"
                    value={form.points}
                    onChange={(e) => setForm({ ...form, points: e.target.value })}
                  />
                </FormField>
              </div>
            ) : null}
            {form.scoringMethod === 'linear' ? (
              <div className="space-y-2">
                <p className="text-sm font-medium text-[var(--color-ink)]">Best result</p>
                <ChoiceCards
                  name="direction"
                  label="Best result"
                  value={form.higherIsBetter ? 'higher' : 'lower'}
                  choices={[
                    { value: 'higher', label: 'Higher is better', hint: 'Like jump height' },
                    { value: 'lower', label: 'Lower is better', hint: 'Like sprint time' },
                  ]}
                  onChange={(direction) => setForm({ ...form, higherIsBetter: direction === 'higher' })}
                />
              </div>
            ) : null}
          </FormSection>
        ) : null}

        {hasOptions(form.valueType) ? (
          <FormSection stacked={popup} title="Options" hint="Shown on the phone in this order. Press Enter to add the next one.">
            <OptionsEditor
              rows={options}
              scored={scored}
              error={optionsError}
              onChange={(rows) => {
                setOptionsError(undefined);
                setOptions(rows);
              }}
            />
          </FormSection>
        ) : null}
      </div>
      {popup ? (
        <div className="ibilz-modal-form__foot flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={save.isPending}>
            Create and add
          </Button>
        </div>
      ) : null}
    </form>
  );
}

export function TemplatesPage() {
  const access = useConfigAccess();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const query = useQuery({
    queryKey: ['templates'],
    queryFn: () => api<{ items: TemplateRow[] }>('/v1/templates'),
  });
  const data = useMemo(
    () =>
      itemsAsList(query.data?.items, {
        search: applied,
        match: (row, value) => `${row.code} ${row.name} ${row.kind}`.toLowerCase().includes(value),
        limit,
        offset,
      }),
    [query.data, applied, limit, offset],
  );

  return (
    <div>
      <PageHeader title="Templates" />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search templates"
        onSubmit={() => {
          setOffset(0);
          setApplied(search);
        }}
        onReset={() => {
          setSearch('');
          setApplied('');
          setOffset(0);
        }}
        actions={access.canCreate ? <Button onClick={() => navigate('/config/templates/new')}>New</Button> : null}
      />
      <DataTable
        data={data}
        loading={query.isLoading}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        onRowClick={(row) => navigate(`/config/templates/${row.id}`)}
        columns={[
          { id: 'code', header: 'Code', cell: (row) => row.code },
          { id: 'name', header: 'Name', cell: (row) => row.name },
          { id: 'kind', header: 'Kind', cell: (row) => row.kind },
          { id: 'version', header: 'Version', priority: 'primary', cell: (row) => (row.version ? `v${row.version}` : '—') },
          { id: 'status', header: 'Status', priority: 'primary', cell: (row) => <StatusBadge status={row.status} /> },
        ]}
      />
    </div>
  );
}

const TEMPLATE_KINDS: Array<{ value: TemplateKind; label: string; hint: string; icon: string }> = [
  { value: 'assessment', label: 'Assessment', hint: 'Tests and measurements', icon: VALUE_TYPES.number.icon },
  { value: 'evaluation', label: 'Evaluation', hint: "A coach's review of a player", icon: VALUE_TYPES.rating.icon },
  { value: 'match', label: 'Match', hint: 'Buttons to tap on match day', icon: 'M5 21V4M5 5h13l-3 4 3 4H5' },
];

function RowButton({ label, path, disabled, onClick }: { label: string; path: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid h-8 w-8 place-items-center rounded-lg text-[var(--color-muted)] transition-colors hover:bg-[var(--color-bg)] hover:text-[var(--color-ink)] disabled:pointer-events-none disabled:opacity-30"
    >
      <Icon path={path} />
    </button>
  );
}

export function TemplateBuilderPage() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const access = useConfigAccess();
  const queryClient = useQueryClient();
  const parameters = useQuery({ queryKey: ['parameters'], queryFn: () => api<{ items: ParameterRow[] }>('/v1/parameters') });
  const optionSets = useQuery({ queryKey: ['option-sets'], queryFn: () => api<{ items: OptionSet[] }>('/v1/option-sets') });
  const units = useQuery({ queryKey: ['measurement-units'], queryFn: () => api<{ items: UnitItem[] }>('/v1/measurement-units') });
  const detail = useQuery({
    queryKey: ['template', id],
    queryFn: () => api<TemplateDetail>(`/v1/templates/${id}`),
    enabled: !isNew,
  });
  const [form, setForm] = useState({ name: '', code: '', kind: 'assessment' as TemplateKind, status: 'active' });
  const [selected, setSelected] = useState<Array<{ parameterId: string; required: boolean }>>([]);
  const [codeError, setCodeError] = useState<string>();
  const [hydrated, setHydrated] = useState(false);
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; parameters?: string }>({});

  useEffect(() => {
    const row = detail.data;
    if (!row || hydrated) return;
    setForm({
      name: row.name,
      code: row.code,
      kind: row.kind,
      status: row.status,
    });
    setSelected(
      (row.currentVersion?.definition.parameters ?? [])
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((item) => ({ parameterId: item.parameterId, required: item.required })),
    );
    setHydrated(true);
  }, [detail.data, hydrated]);

  const all = parameters.data?.items ?? [];
  // `index` is the place in `selected`, which can hold a parameter that is no longer in the list.
  const chosen = selected.flatMap((item, index) => {
    const parameter = all.find((row) => row.id === item.parameterId);
    return parameter ? [{ ...item, index, parameter }] : [];
  });
  const available = all.filter((row) => row.status === 'active' && !selected.some((item) => item.parameterId === row.id));
  const needle = search.trim().toLowerCase();
  const matching = available.filter((row) => `${row.name} ${valueTypeLabel(row.valueType)}`.toLowerCase().includes(needle));

  const definition = {
    parameters: selected.map((item, index) => ({ parameterId: item.parameterId, required: item.required, sortOrder: index })),
  };
  const saved = (detail.data?.currentVersion?.definition.parameters ?? []).slice().sort((a, b) => a.sortOrder - b.sortOrder);
  const selectionChanged =
    JSON.stringify(saved.map(({ parameterId, required }) => ({ parameterId, required }))) !== JSON.stringify(selected);
  const outdated = saved.some((item) => {
    const latest = all.find((row) => row.id === item.parameterId)?.versionId;
    return latest && latest !== item.parameterVersionId;
  });
  const definitionChanged = selectionChanged || outdated;

  const save = useMutation({
    mutationFn: () => {
      if (isNew) {
        return api('/v1/templates', {
          method: 'POST',
          body: JSON.stringify({
            name: form.name.trim(),
            code: form.code.trim() || slugCode(form.name),
            kind: form.kind,
            definition,
          }),
        });
      }
      return api(`/v1/templates/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.name.trim(),
          status: form.status,
          ...(definitionChanged ? { definition } : {}),
        }),
      });
    },
    onSuccess: () => {
      feedback.success(isNew ? 'Template created.' : 'Template saved.');
      void queryClient.invalidateQueries({ queryKey: ['templates'] });
      queryClient.removeQueries({ queryKey: ['template', id] });
      navigate('/config/templates');
    },
    onError: (error) => {
      setCodeError(codeFieldMessage(error));
      saveError(error, 'Could not save template.');
    },
  });

  const pick = (next: typeof selected) => {
    setErrors({ ...errors, parameters: undefined });
    setSelected(next);
  };
  const move = (index: number, by: number) => {
    const next = selected.slice();
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    pick(next);
  };
  const isMatch = form.kind === 'match';

  return (
    <>
      <form
        className="max-w-6xl space-y-5 pb-10"
        onSubmit={(event) => {
          event.preventDefault();
          const problems = {
            ...(form.name.trim() ? {} : { name: 'Enter a name.' }),
            ...(selected.length ? {} : { parameters: 'Add at least one parameter.' }),
          };
          setErrors(problems);
          if (Object.keys(problems).length === 0) save.mutate();
        }}
      >
        <FormHeader
          title={isNew ? 'New template' : (detail.data?.name ?? 'Template')}
          version={detail.data?.version}
          backLabel="Back to templates"
          onBack={() => navigate('/config/templates')}
          submitLabel={isNew ? 'Create template' : 'Save template'}
          canSubmit={isNew ? access.canCreate : access.canEdit}
          saving={save.isPending}
          disabled={!isNew && (!hydrated || !parameters.data)}
        />

        {!isNew && hydrated && definitionChanged ? (
          <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {outdated ? 'Some parameters changed since this template was last saved. ' : ''}
            Saving creates version {(detail.data?.version ?? 0) + 1} with the latest version of each parameter. Past results keep the version they
            were recorded with.
          </p>
        ) : null}

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="divide-y divide-[var(--color-line)] rounded-2xl border border-[var(--color-line)] bg-white shadow-[var(--shadow-card)]">
            <FormSection stacked title="Details" hint="The name coaches see on the phone.">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Name" htmlFor="t-name" required error={errors.name}>
                  <TextInput
                    id="t-name"
                    placeholder="Speed test"
                    autoFocus={isNew}
                    value={form.name}
                    onChange={(e) => {
                      setErrors({ ...errors, name: undefined });
                      setForm({ ...form, name: e.target.value });
                    }}
                  />
                </FormField>
                <FormField label="Code" htmlFor="t-code" error={codeError} help={isNew ? 'Made from the name if left empty.' : undefined}>
                  <TextInput
                    id="t-code"
                    className="disabled:bg-[var(--color-bg)] disabled:text-[var(--color-muted)]"
                    placeholder={slugCode(form.name)}
                    value={form.code}
                    disabled={!isNew}
                    onChange={(e) => {
                      setCodeError(undefined);
                      setForm({ ...form, code: e.target.value });
                    }}
                  />
                </FormField>
              </div>
              {!isNew ? (
                <Switch
                  aria-label="Active"
                  checked={form.status === 'active'}
                  onLabel="Active"
                  offLabel="Inactive"
                  onCheckedChange={(active) => setForm({ ...form, status: active ? 'active' : 'inactive' })}
                />
              ) : null}
            </FormSection>

            <FormSection stacked title="Kind" hint={isNew ? 'Where coaches use it. This cannot be changed later.' : 'Set when the template was created.'}>
              <ChoiceCards
                name="kind"
                label="Kind"
                value={form.kind}
                choices={TEMPLATE_KINDS.filter((kind) => isNew || kind.value === form.kind)}
                onChange={(kind) => setForm({ ...form, kind })}
              />
            </FormSection>

            <FormSection
              stacked
              title="Parameters"
              hint={isMatch ? 'Each one is a button during the match, in this order.' : 'What coaches fill in, in this order.'}
            >
              {chosen.length ? (
                <ul className="space-y-2">
                  {chosen.map(({ parameter, required, index }) => (
                    <li
                      key={parameter.id}
                      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[var(--color-line)] px-3 py-2"
                    >
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--color-brand-tint)] text-[var(--color-brand)]">
                        <Icon path={VALUE_TYPES[parameter.valueType as ParameterValueType]?.icon ?? ''} />
                      </span>
                      <span className="min-w-[8rem] flex-1">
                        <span className="block break-words text-sm font-semibold text-[var(--color-ink)]">{parameter.name}</span>
                        <span className="block text-xs text-[var(--color-muted)]">
                          {valueTypeLabel(parameter.valueType)}
                          {parameter.status === 'active' ? '' : ' · Inactive'}
                        </span>
                      </span>
                      {isMatch ? null : (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={required}
                          aria-label={`${parameter.name} is required`}
                          title={required ? 'Click to make optional' : 'Click to make required'}
                          onClick={() => pick(selected.map((item, i) => (i === index ? { ...item, required: !required } : item)))}
                          className="inline-flex shrink-0 items-center gap-2 text-xs font-medium text-[var(--color-ink)]"
                        >
                          <span
                            className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${required ? 'bg-[var(--color-brand)]' : 'bg-slate-300'}`}
                            aria-hidden
                          >
                            <span className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${required ? 'translate-x-4' : ''}`} />
                          </span>
                          <span className="w-14 text-left">{required ? 'Required' : 'Optional'}</span>
                        </button>
                      )}
                      <span className="flex shrink-0">
                        <RowButton label={`Move ${parameter.name} up`} path="m6 15 6-6 6 6" disabled={index === 0} onClick={() => move(index, -1)} />
                        <RowButton
                          label={`Move ${parameter.name} down`}
                          path="m6 9 6 6 6-6"
                          disabled={index === selected.length - 1}
                          onClick={() => move(index, 1)}
                        />
                        <RowButton
                          label={`Remove ${parameter.name}`}
                          path="M6 6l12 12M18 6 6 18"
                          onClick={() => pick(selected.filter((_, i) => i !== index))}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {errors.parameters ? (
                <p role="alert" className="text-sm text-[var(--color-danger)]">
                  {errors.parameters}
                </p>
              ) : null}
              {parameters.data ? (
                <div className="space-y-3 rounded-xl bg-[var(--color-bg)] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-[var(--color-muted)]">
                      {available.length ? 'Click to add' : chosen.length ? 'All parameters are added.' : 'There are no active parameters yet.'}
                    </p>
                    {access.canCreate ? (
                      <button
                        type="button"
                        onClick={() => setCreating(true)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-[var(--color-brand)] transition-colors hover:bg-[var(--color-brand-tint)]"
                      >
                        <Icon path="M12 5v14M5 12h14" />
                        New parameter
                      </button>
                    ) : null}
                  </div>
                  {available.length > 8 ? (
                    <TextInput
                      className="w-full"
                      aria-label="Search parameters to add"
                      placeholder="Search parameters"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
                    />
                  ) : null}
                  {available.length ? (
                    <div className="flex max-h-60 flex-wrap gap-2 overflow-auto">
                      {matching.map((parameter) => (
                        <button
                          key={parameter.id}
                          type="button"
                          aria-label={`Add ${parameter.name}`}
                          onClick={() => pick([...selected, { parameterId: parameter.id, required: true }])}
                          className="inline-flex max-w-full items-center gap-2 rounded-lg border border-[var(--color-line)] bg-white px-3 py-2 text-sm font-medium text-[var(--color-ink)] transition-colors hover:border-[var(--color-brand)]"
                        >
                          <Icon path="M12 5v14M5 12h14" className="h-4 w-4 shrink-0 text-[var(--color-brand)]" />
                          <span className="truncate">{parameter.name}</span>
                          <span className="shrink-0 text-xs font-normal text-[var(--color-muted)]">{valueTypeLabel(parameter.valueType)}</span>
                        </button>
                      ))}
                      {matching.length === 0 ? <p className="text-sm text-[var(--color-muted)]">No parameter matches.</p> : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </FormSection>
          </div>

          <aside
            aria-label="Phone preview"
            className="mx-auto w-full max-w-[300px] rounded-[34px] bg-[var(--color-ink)] p-2.5 shadow-[var(--shadow-card)] xl:sticky xl:top-5"
          >
            <div className="min-h-[440px] rounded-[26px] bg-white px-4 pb-6 pt-3">
              <div className="mx-auto mb-4 h-1.5 w-16 rounded-full bg-[var(--color-line)]" aria-hidden />
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-muted)]">Preview</p>
              <p className="mb-4 truncate text-base font-bold text-[var(--color-ink)]">{form.name.trim() || 'Template name'}</p>
              {chosen.length === 0 ? (
                <p className="text-sm text-[var(--color-muted)]">Add parameters to see the form.</p>
              ) : isMatch ? (
                <div className="grid grid-cols-2 gap-2">
                  {chosen.map(({ parameter }) => (
                    <span
                      key={parameter.id}
                      className="grid min-h-14 place-items-center break-words rounded-xl bg-[var(--color-brand-tint)] p-2 text-center text-sm font-semibold text-[var(--color-brand-strong)]"
                    >
                      {parameter.name}
                    </span>
                  ))}
                </div>
              ) : (
                <div className="space-y-4">
                  {chosen.map(({ parameter, required }) => {
                    const unit = units.data?.items.find((item) => item.id === parameter.unitId)?.symbol;
                    const choices =
                      parameter.valueType === 'boolean'
                        ? ['Yes', 'No']
                        : hasOptions(parameter.valueType as ParameterValueType)
                          ? (optionSets.data?.items.find((set) => set.id === parameter.optionSetId)?.items ?? [])
                              .filter((item) => item.status === 'active')
                              .map((item) => item.label)
                          : null;
                    return (
                      <div key={parameter.id}>
                        <p className="mb-1.5 text-sm font-medium text-[var(--color-ink)]">
                          {parameter.name}
                          {unit ? ` (${unit})` : ''}
                          {required ? null : <span className="font-normal text-[var(--color-muted)]"> · optional</span>}
                        </p>
                        {choices ? (
                          <div className="flex flex-wrap gap-1.5">
                            {choices.map((choice) => (
                              <span key={choice} className="rounded-lg border border-[var(--color-line)] px-3 py-1.5 text-sm text-[var(--color-ink)]">
                                {choice}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div className="h-10 rounded-lg border border-[var(--color-line)]" />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        </div>
      </form>
      {/* Kept outside the template form, so saving a parameter does not also submit the template. */}
      <Modal open={creating} title="New parameter" onOpenChange={setCreating} scrollForm className="w-[min(720px,94vw)]">
        <ParameterForm
          onClose={() => setCreating(false)}
          onCreated={(row) => {
            setErrors((shown) => ({ ...shown, parameters: undefined }));
            setSelected((rows) => [...rows, { parameterId: row.id, required: true }]);
          }}
        />
      </Modal>
    </>
  );
}

export function PerformanceTargetsPage() {
  const access = useConfigAccess();
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<TargetRow | null>(null);
  const [form, setForm] = useState({
    parameterId: '',
    squadId: '',
    comparison: 'gte' as TargetRow['comparison'],
    targetValue: '',
    minValue: '',
    maxValue: '',
    status: 'active',
  });
  const queryClient = useQueryClient();
  const parameters = useQuery({ queryKey: ['parameters'], queryFn: () => api<{ items: ParameterRow[] }>('/v1/parameters') });
  const squads = useQuery({ queryKey: ['squads'], queryFn: () => api<{ items: Array<{ id: string; name: string }> }>('/v1/squads') });
  const query = useQuery({
    queryKey: ['performance-targets'],
    queryFn: () => api<{ items: TargetRow[] }>('/v1/performance-targets'),
  });
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const data = itemsAsList(query.data?.items, { limit, offset });
  const save = useMutation({
    mutationFn: () =>
      api(edit ? `/v1/performance-targets/${edit.id}` : '/v1/performance-targets', {
        method: edit ? 'PATCH' : 'POST',
        body: JSON.stringify({
          parameterId: form.parameterId,
          squadId: form.squadId || null,
          comparison: form.comparison,
          targetValue: form.targetValue === '' ? null : Number(form.targetValue),
          minValue: form.minValue === '' ? null : Number(form.minValue),
          maxValue: form.maxValue === '' ? null : Number(form.maxValue),
          status: form.status,
        }),
      }),
    onSuccess: () => {
      feedback.success(edit ? 'Target updated.' : 'Target created.');
      setOpen(false);
      setEdit(null);
      void queryClient.invalidateQueries({ queryKey: ['performance-targets'] });
    },
    onError: (error) => saveError(error, 'Could not save target.'),
  });
  const parameterName = (id: string) => parameters.data?.items.find((item) => item.id === id)?.name ?? id;

  return (
    <div>
      <PageHeader title="Performance targets" description="Club or squad targets for a parameter." />
      <FilterBar
        search=""
        onSearchChange={() => undefined}
        placeholder="Targets"
        onSubmit={() => undefined}
        actions={
          access.canCreate ? (
            <Button
              onClick={() => {
                setEdit(null);
                setForm({
                  parameterId: '',
                  squadId: '',
                  comparison: 'gte',
                  targetValue: '',
                  minValue: '',
                  maxValue: '',
                  status: 'active',
                });
                setOpen(true);
              }}
            >
              New
            </Button>
          ) : null
        }
      />
      <DataTable
        data={data}
        loading={query.isLoading}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        columns={[
          { id: 'parameter', header: 'Parameter', cell: (row) => parameterName(row.parameterId) },
          { id: 'comparison', header: 'Rule', cell: (row) => row.comparison },
          {
            id: 'value',
            header: 'Target',
            cell: (row) =>
              row.comparison === 'between' ? `${row.minValue ?? '—'} – ${row.maxValue ?? '—'}` : (row.targetValue ?? '—'),
          },
          { id: 'status', header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                {access.canEdit ? (
                  <EditActionButton
                    onClick={() => {
                      setEdit(row);
                      setForm({
                        parameterId: row.parameterId,
                        squadId: row.squadId ?? '',
                        comparison: row.comparison,
                        targetValue: row.targetValue ?? '',
                        minValue: row.minValue ?? '',
                        maxValue: row.maxValue ?? '',
                        status: row.status,
                      });
                      setOpen(true);
                    }}
                  />
                ) : null}
              </RowActions>
            ),
          },
        ]}
      />
      <Modal open={open} title={edit ? 'Edit target' : 'New target'} onOpenChange={setOpen}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <FormField label="Parameter" htmlFor="tg-parameter" required>
            <SelectInput id="tg-parameter" value={form.parameterId} onChange={(e) => setForm({ ...form, parameterId: e.target.value })}>
              <option value="">Select</option>
              {(parameters.data?.items ?? []).map((parameter) => (
                <option key={parameter.id} value={parameter.id}>
                  {parameter.name}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Squad" htmlFor="tg-squad">
            <SelectInput id="tg-squad" value={form.squadId} onChange={(e) => setForm({ ...form, squadId: e.target.value })}>
              <option value="">Any squad</option>
              {(squads.data?.items ?? []).map((squad) => (
                <option key={squad.id} value={squad.id}>
                  {squad.name}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Comparison" htmlFor="tg-cmp">
            <SelectInput
              id="tg-cmp"
              value={form.comparison}
              onChange={(e) => setForm({ ...form, comparison: e.target.value as TargetRow['comparison'] })}
            >
              <option value="gte">At least</option>
              <option value="lte">At most</option>
              <option value="between">Between</option>
            </SelectInput>
          </FormField>
          {form.comparison === 'between' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Minimum" htmlFor="tg-min">
                <TextInput id="tg-min" value={form.minValue} onChange={(e) => setForm({ ...form, minValue: e.target.value })} />
              </FormField>
              <FormField label="Maximum" htmlFor="tg-max">
                <TextInput id="tg-max" value={form.maxValue} onChange={(e) => setForm({ ...form, maxValue: e.target.value })} />
              </FormField>
            </div>
          ) : (
            <FormField label="Target value" htmlFor="tg-value">
              <TextInput id="tg-value" value={form.targetValue} onChange={(e) => setForm({ ...form, targetValue: e.target.value })} />
            </FormField>
          )}
          <Button type="submit" disabled={save.isPending || !form.parameterId}>
            Save
          </Button>
        </form>
      </Modal>
    </div>
  );
}

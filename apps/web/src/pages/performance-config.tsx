import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ParameterValueType,
  ScoringMethod,
  TemplateKind,
} from '@cluberp/shared';
import { ATTENDANCE_STATUS_SET, defaultCountsTowardAttendance } from '@cluberp/shared';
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
import { ACTION_COLUMN_BASE, DeleteActionButton, EditActionButton, OpenActionButton, RowActions } from '../row-actions.js';
import { useListPaging } from '../use-list-paging.js';

type NamedItem = { id: string; code: string; name: string; status: string };
type UnitItem = NamedItem & { symbol: string };
type OptionItem = {
  id: string;
  code: string;
  label: string;
  sortOrder: number;
  status: string;
  countsTowardAttendance: boolean;
};
type OptionSet = NamedItem & { items?: OptionItem[] };
type ParameterRow = {
  id: string;
  code: string;
  name: string;
  sportId: string | null;
  status: string;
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
  } | null;
  versions: Array<{ id: string; version: number }>;
};
type TemplateRow = {
  id: string;
  code: string;
  name: string;
  kind: TemplateKind;
  sportId: string | null;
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
  sportId: string | null;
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

export function SportsPage() {
  return (
    <SimpleNamedConfigPage
      title="Sports"
      path="/v1/sports"
      queryKey="sports"
      description="Add every sport the club runs, including cricket, before parameters and templates."
    />
  );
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
    mutationFn: (id: string) => api(`/v1/measurement-units/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setRemove(null);
      void queryClient.invalidateQueries({ queryKey: ['measurement-units'] });
    },
    onError: (error) => saveError(error, 'Could not deactivate unit.'),
  });

  return (
    <div>
      <PageHeader title="Measurement units" description="Units used by numeric parameters, such as seconds or runs." />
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
          { id: 'status', header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                {access.canEdit ? (
                  <EditActionButton
                    onClick={() => {
                      setEdit(row);
                      setForm({ name: row.name, code: row.code, symbol: row.symbol, status: row.status });
                      setCodeError(undefined);
                      setOpen(true);
                    }}
                  />
                ) : null}
                {access.canDelete ? <DeleteActionButton onClick={() => setRemove(row)} /> : null}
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
        title="Deactivate unit"
        description={remove ? `Deactivate ${remove.name}?` : ''}
        confirmLabel="Deactivate"
        onOpenChange={(next) => !next && setRemove(null)}
        onConfirm={() => remove && destroy.mutate(remove.id)}
      />
    </div>
  );
}

function SimpleNamedConfigPage({
  title,
  path,
  queryKey,
  description,
}: {
  title: string;
  path: string;
  queryKey: string;
  description: string;
}) {
  const access = useConfigAccess();
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<NamedItem | null>(null);
  const [remove, setRemove] = useState<NamedItem | null>(null);
  const [form, setForm] = useState({ name: '', code: '', status: 'active' });
  const [codeError, setCodeError] = useState<string>();
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [queryKey],
    queryFn: () => api<{ items: NamedItem[] }>(path),
  });
  const data = useMemo(
    () =>
      itemsAsList(query.data?.items, {
        search: applied,
        match: (row, value) => `${row.code} ${row.name}`.toLowerCase().includes(value),
        limit,
        offset,
      }),
    [query.data, applied, limit, offset],
  );
  const save = useMutation({
    mutationFn: () =>
      api(edit ? `${path}/${edit.id}` : path, {
        method: edit ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          code: form.code.trim() || slugCode(form.name),
          status: form.status,
        }),
      }),
    onSuccess: () => {
      feedback.success(edit ? `${title.slice(0, -1)} updated.` : `${title.slice(0, -1)} created.`);
      setOpen(false);
      setEdit(null);
      setCodeError(undefined);
      void queryClient.invalidateQueries({ queryKey: [queryKey] });
    },
    onError: (error) => {
      setCodeError(codeFieldMessage(error));
      saveError(error, `Could not save ${title.toLowerCase()}.`);
    },
  });
  const destroy = useMutation({
    mutationFn: (id: string) => api(`${path}/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setRemove(null);
      void queryClient.invalidateQueries({ queryKey: [queryKey] });
    },
    onError: (error) => saveError(error, `Could not deactivate ${title.toLowerCase()}.`),
  });

  return (
    <div>
      <PageHeader title={title} description={description} />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder={`Search ${title.toLowerCase()}`}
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
                setForm({ name: '', code: '', status: 'active' });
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
          { id: 'status', header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                {access.canEdit ? (
                  <EditActionButton
                    onClick={() => {
                      setEdit(row);
                      setForm({ name: row.name, code: row.code, status: row.status });
                      setCodeError(undefined);
                      setOpen(true);
                    }}
                  />
                ) : null}
                {access.canDelete ? <DeleteActionButton onClick={() => setRemove(row)} /> : null}
              </RowActions>
            ),
          },
        ]}
      />
      <Modal open={open} title={edit ? `Edit ${title.slice(0, -1).toLowerCase()}` : `New ${title.slice(0, -1).toLowerCase()}`} onOpenChange={setOpen}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <FormField label="Name" htmlFor="named-name" required>
            <TextInput id="named-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </FormField>
          <FormField label="Code" htmlFor="named-code" error={codeError}>
            <TextInput
              id="named-code"
              value={form.code}
              onChange={(e) => {
                setCodeError(undefined);
                setForm({ ...form, code: e.target.value });
              }}
            />
          </FormField>
          {edit ? (
            <FormField label="Status" htmlFor="named-status">
              <SelectInput id="named-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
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
        title={`Deactivate ${title.slice(0, -1).toLowerCase()}`}
        description={remove ? `Deactivate ${remove.name}?` : ''}
        confirmLabel="Deactivate"
        onOpenChange={(next) => !next && setRemove(null)}
        onConfirm={() => remove && destroy.mutate(remove.id)}
      />
    </div>
  );
}

export function OptionSetsPage() {
  const access = useConfigAccess();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', code: '' });
  const [codeError, setCodeError] = useState<string>();
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['option-sets'],
    queryFn: () => api<{ items: OptionSet[] }>('/v1/option-sets'),
  });
  const data = useMemo(
    () =>
      itemsAsList(query.data?.items, {
        search: applied,
        match: (row, value) => `${row.code} ${row.name}`.toLowerCase().includes(value),
        limit,
        offset,
      }),
    [query.data, applied, limit, offset],
  );
  const create = useMutation({
    mutationFn: () =>
      api<OptionSet>('/v1/option-sets', {
        method: 'POST',
        body: JSON.stringify({ name: form.name.trim(), code: form.code.trim() || slugCode(form.name) }),
      }),
    onSuccess: (created) => {
      feedback.success('Option set created.');
      setOpen(false);
      setCodeError(undefined);
      void queryClient.invalidateQueries({ queryKey: ['option-sets'] });
      navigate(`/config/option-sets/${created.id}`);
    },
    onError: (error) => {
      setCodeError(codeFieldMessage(error));
      saveError(error, 'Could not create option set.');
    },
  });

  return (
    <div>
      <PageHeader title="Option sets" description="Reusable lists for ratings, statuses, and dropdown parameters." />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search option sets"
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
                setForm({ name: '', code: '' });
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
        onRowClick={(row) => navigate(`/config/option-sets/${row.id}`)}
        columns={[
          { id: 'code', header: 'Code', cell: (row) => row.code },
          { id: 'name', header: 'Name', cell: (row) => row.name },
          { id: 'items', header: 'Items', cell: (row) => String(row.items?.length ?? 0) },
          { id: 'status', header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                <OpenActionButton label="Edit items" onClick={() => navigate(`/config/option-sets/${row.id}`)} />
              </RowActions>
            ),
          },
        ]}
      />
      <Modal open={open} title="New option set" onOpenChange={setOpen}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          <FormField label="Name" htmlFor="os-name" required>
            <TextInput id="os-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </FormField>
          <FormField label="Code" htmlFor="os-code" error={codeError}>
            <TextInput
              id="os-code"
              value={form.code}
              onChange={(e) => {
                setCodeError(undefined);
                setForm({ ...form, code: e.target.value });
              }}
            />
          </FormField>
          <Button type="submit" disabled={create.isPending}>
            Create
          </Button>
        </form>
      </Modal>
    </div>
  );
}

export function OptionSetDetailPage() {
  const { id } = useParams();
  const access = useConfigAccess();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['option-set', id],
    queryFn: () => api<OptionSet>(`/v1/option-sets/${id}`),
    enabled: Boolean(id),
  });
  const [name, setName] = useState('');
  const [status, setStatus] = useState('active');
  const [itemForm, setItemForm] = useState({ code: '', label: '' });
  // Null until the admin changes it, so a new status follows the default for its code.
  const [itemCounts, setItemCounts] = useState<boolean | null>(null);
  const [itemCodeError, setItemCodeError] = useState<string>();
  const [editItem, setEditItem] = useState<OptionItem | null>(null);

  useEffect(() => {
    if (!query.data) return;
    setName(query.data.name);
    setStatus(query.data.status);
  }, [query.data]);

  const isAttendance = query.data?.code === ATTENDANCE_STATUS_SET;
  const itemCode = itemForm.code.trim() || slugCode(itemForm.label);
  const countsChecked = itemCounts ?? editItem?.countsTowardAttendance ?? defaultCountsTowardAttendance(itemCode);
  const sendCounts = isAttendance && (!editItem || itemCounts !== null);
  const countsField = sendCounts ? { countsTowardAttendance: countsChecked } : {};

  const saveSet = useMutation({
    mutationFn: () => api(`/v1/option-sets/${id}`, { method: 'PATCH', body: JSON.stringify({ name: name.trim(), status }) }),
    onSuccess: () => {
      feedback.success('Option set saved.');
      void queryClient.invalidateQueries({ queryKey: ['option-set', id] });
      void queryClient.invalidateQueries({ queryKey: ['option-sets'] });
    },
    onError: (error) => saveError(error, 'Could not save option set.'),
  });
  const saveItem = useMutation({
    mutationFn: () =>
      editItem
        ? api(`/v1/option-sets/${id}/items/${editItem.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ code: itemForm.code.trim(), label: itemForm.label.trim(), ...countsField }),
          })
        : api(`/v1/option-sets/${id}/items`, {
            method: 'POST',
            body: JSON.stringify({
              code: itemCode,
              label: itemForm.label.trim(),
              sortOrder: query.data?.items?.length ?? 0,
              ...countsField,
            }),
          }),
    onSuccess: () => {
      feedback.success(editItem ? 'Item updated.' : 'Item added.');
      setEditItem(null);
      setItemForm({ code: '', label: '' });
      setItemCounts(null);
      setItemCodeError(undefined);
      void queryClient.invalidateQueries({ queryKey: ['option-set', id] });
      void queryClient.invalidateQueries({ queryKey: ['option-sets'] });
    },
    onError: (error) => {
      setItemCodeError(codeFieldMessage(error));
      saveError(error, 'Could not save item.');
    },
  });
  const toggleItem = useMutation({
    mutationFn: (item: OptionItem) =>
      api(`/v1/option-sets/${id}/items/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: item.status === 'active' ? 'inactive' : 'active' }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['option-set', id] });
    },
    onError: (error) => saveError(error, 'Could not update item.'),
  });
  const toggleCounts = useMutation({
    mutationFn: ({ item, counts }: { item: OptionItem; counts: boolean }) =>
      api(`/v1/option-sets/${id}/items/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ countsTowardAttendance: counts }),
      }),
    onSuccess: (_result, { item, counts }) => {
      feedback.success(`${item.label} ${counts ? 'now counts' : 'no longer counts'} as attended.`);
      void queryClient.invalidateQueries({ queryKey: ['option-sets'] });
      return queryClient.invalidateQueries({ queryKey: ['option-set', id] });
    },
    onError: (error) => saveError(error, 'Could not update item.'),
  });

  const items = query.data?.items ?? [];

  return (
    <div className="space-y-5">
      <PageHeader title={query.data?.name ?? 'Option set'} description="Add the choices coaches will pick from." />
      <section className="rounded-xl border border-[var(--color-line)] bg-white p-5 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Name" htmlFor="set-name">
            <TextInput id="set-name" value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField label="Status" htmlFor="set-status">
            <SelectInput id="set-status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </SelectInput>
          </FormField>
        </div>
        {access.canEdit ? (
          <Button type="button" onClick={() => saveSet.mutate()} disabled={saveSet.isPending}>
            Save option set
          </Button>
        ) : null}
      </section>
      <section className="rounded-xl border border-[var(--color-line)] bg-white p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[var(--color-ink)]">Items</h2>
          {isAttendance ? (
            <p className="mt-1 text-sm text-[var(--color-muted)]">
              Statuses that count as attended raise the attendance rate. A change also applies to marks already recorded.
            </p>
          ) : null}
        </div>
        <div className="overflow-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--color-line)] text-[var(--color-muted)]">
                <th className="py-2">Code</th>
                <th className="py-2">Label</th>
                <th className="py-2">Status</th>
                {isAttendance ? <th className="py-2">Counts as attended</th> : null}
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-b border-[var(--color-line)]">
                  <td className="py-2">{item.code}</td>
                  <td className="py-2">{item.label}</td>
                  <td className="py-2">
                    <StatusBadge status={item.status} />
                  </td>
                  {isAttendance ? (
                    <td className="py-2">
                      <Switch
                        aria-label={`${item.label} counts as attended`}
                        checked={item.countsTowardAttendance}
                        disabled={!access.canEdit || toggleCounts.isPending}
                        onCheckedChange={(counts) => toggleCounts.mutate({ item, counts })}
                      />
                    </td>
                  ) : null}
                  <td className="py-2 text-right">
                    {access.canEdit ? (
                      <RowActions>
                        <EditActionButton
                          onClick={() => {
                            setEditItem(item);
                            setItemForm({ code: item.code, label: item.label });
                            setItemCounts(null);
                            setItemCodeError(undefined);
                          }}
                        />
                        <Button type="button" variant="secondary" onClick={() => toggleItem.mutate(item)}>
                          {item.status === 'active' ? 'Deactivate' : 'Activate'}
                        </Button>
                      </RowActions>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {access.canEdit ? (
          <form
            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              saveItem.mutate();
            }}
          >
            <TextInput
              placeholder="Label"
              value={itemForm.label}
              onChange={(e) => setItemForm({ ...itemForm, label: e.target.value })}
            />
            <FormField label="Code" htmlFor="item-code" error={itemCodeError}>
              <TextInput
                id="item-code"
                placeholder="Code"
                value={itemForm.code}
                onChange={(e) => {
                  setItemCodeError(undefined);
                  setItemForm({ ...itemForm, code: e.target.value });
                }}
              />
            </FormField>
            <Button type="submit" disabled={saveItem.isPending || !itemForm.label.trim()}>
              {editItem ? 'Update item' : 'Add item'}
            </Button>
            {isAttendance ? (
              <label className="flex items-center gap-2 text-sm text-[var(--color-ink)] sm:col-span-3">
                <input type="checkbox" checked={countsChecked} onChange={(e) => setItemCounts(e.target.checked)} />
                Counts as attended
              </label>
            ) : null}
          </form>
        ) : null}
      </section>
    </div>
  );
}

const VALUE_TYPES: ParameterValueType[] = ['number', 'integer', 'boolean', 'text', 'option', 'rating'];
const SCORING_METHODS: ScoringMethod[] = ['none', 'points', 'linear', 'bands', 'option_map'];

export function ParametersPage() {
  const access = useConfigAccess();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => api<{ items: NamedItem[] }>('/v1/sports') });
  const query = useQuery({
    queryKey: ['parameters'],
    queryFn: () => api<{ items: ParameterRow[] }>('/v1/parameters'),
  });
  const data = useMemo(
    () =>
      itemsAsList(query.data?.items, {
        search: applied,
        match: (row, value) => `${row.code} ${row.name} ${row.valueType ?? ''}`.toLowerCase().includes(value),
        limit,
        offset,
      }),
    [query.data, applied, limit, offset],
  );
  const sportName = (id: string | null) => sports.data?.items.find((item) => item.id === id)?.name ?? 'All sports';

  return (
    <div>
      <PageHeader title="Parameters" />
      <p className="mb-4 text-sm text-[var(--color-muted)]">
        Each definition change creates a new immutable version. Existing records keep the version they were captured with.
      </p>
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
          { id: 'sport', header: 'Sport', cell: (row) => sportName(row.sportId) },
          { id: 'type', header: 'Type', cell: (row) => row.valueType ?? '—' },
          { id: 'version', header: 'Version', priority: 'primary', cell: (row) => (row.version ? `v${row.version}` : '—') },
          { id: 'status', header: 'Status', priority: 'primary', cell: (row) => <StatusBadge status={row.status} /> },
        ]}
      />
    </div>
  );
}

export function ParameterFormPage() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const access = useConfigAccess();
  const queryClient = useQueryClient();
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => api<{ items: NamedItem[] }>('/v1/sports') });
  const units = useQuery({ queryKey: ['measurement-units'], queryFn: () => api<{ items: UnitItem[] }>('/v1/measurement-units') });
  const optionSets = useQuery({ queryKey: ['option-sets'], queryFn: () => api<{ items: OptionSet[] }>('/v1/option-sets') });
  const detail = useQuery({
    queryKey: ['parameter', id],
    queryFn: () => api<ParameterDetail>(`/v1/parameters/${id}`),
    enabled: !isNew,
  });
  const [form, setForm] = useState({
    name: '',
    code: '',
    sportId: '',
    status: 'active',
    valueType: 'number' as ParameterValueType,
    unitId: '',
    optionSetId: '',
    minValue: '',
    maxValue: '',
    scoringMethod: 'none' as ScoringMethod,
    points: '',
    higherIsBetter: true,
  });
  const [hydrated, setHydrated] = useState(false);
  const [codeError, setCodeError] = useState<string>();

  useEffect(() => {
    const row = detail.data;
    if (!row || hydrated) return;
    const current = row.currentVersion;
    setForm({
      name: row.name,
      code: row.code,
      sportId: row.sportId ?? '',
      status: row.status,
      valueType: (current?.valueType ?? 'number') as ParameterValueType,
      unitId: current?.unitId ?? '',
      optionSetId: current?.optionSetId ?? '',
      minValue: current?.minValue ?? '',
      maxValue: current?.maxValue ?? '',
      scoringMethod: (current?.scoringMethod ?? 'none') as ScoringMethod,
      points: current?.scoringConfig?.points != null ? String(current.scoringConfig.points) : '',
      higherIsBetter: current?.scoringConfig?.higherIsBetter !== false,
    });
    setHydrated(true);
  }, [detail.data, hydrated]);

  const definition = {
    valueType: form.valueType,
    unitId: form.unitId || null,
    optionSetId: form.optionSetId || null,
    minValue: form.minValue === '' ? null : Number(form.minValue),
    maxValue: form.maxValue === '' ? null : Number(form.maxValue),
    scoringMethod: form.scoringMethod,
    scoringConfig: {
      ...(form.points !== '' ? { points: Number(form.points) } : {}),
      higherIsBetter: form.higherIsBetter,
    },
  };

  const save = useMutation({
    mutationFn: () => {
      if (isNew) {
        return api('/v1/parameters', {
          method: 'POST',
          body: JSON.stringify({
            name: form.name.trim(),
            code: form.code.trim() || slugCode(form.name),
            sportId: form.sportId || null,
            definition,
          }),
        });
      }
      const current = detail.data?.currentVersion;
      const definitionChanged =
        !current ||
        current.valueType !== form.valueType ||
        (current.unitId ?? '') !== form.unitId ||
        (current.optionSetId ?? '') !== form.optionSetId ||
        String(current.minValue ?? '') !== form.minValue ||
        String(current.maxValue ?? '') !== form.maxValue ||
        current.scoringMethod !== form.scoringMethod ||
        String(current.scoringConfig?.points ?? '') !== form.points ||
        (current.scoringConfig?.higherIsBetter !== false) !== form.higherIsBetter;
      return api(`/v1/parameters/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.name.trim(),
          sportId: form.sportId || null,
          status: form.status,
          ...(definitionChanged ? { definition } : {}),
        }),
      });
    },
    onSuccess: () => {
      feedback.success(isNew ? 'Parameter created.' : 'Parameter saved.');
      void queryClient.invalidateQueries({ queryKey: ['parameters'] });
      navigate('/config/parameters');
    },
    onError: (error) => {
      setCodeError(codeFieldMessage(error));
      saveError(error, 'Could not save parameter.');
    },
  });

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title={isNew ? 'New parameter' : `Edit ${detail.data?.name ?? 'parameter'}`}
        description={
          isNew
            ? 'Creates version 1 of this parameter.'
            : `Current version v${detail.data?.version ?? 1}. Changing the definition creates a new version. Earlier assessments keep the old definition.`
        }
      />
      {!isNew ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Saving a definition change publishes version {(detail.data?.version ?? 1) + 1}. Name and status updates do not create a version.
        </p>
      ) : null}
      <form
        className="space-y-4 rounded-xl border border-[var(--color-line)] bg-white p-5"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Name" htmlFor="p-name" required>
            <TextInput id="p-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </FormField>
          <FormField label="Code" htmlFor="p-code" error={codeError}>
            <TextInput
              id="p-code"
              value={form.code}
              disabled={!isNew}
              onChange={(e) => {
                setCodeError(undefined);
                setForm({ ...form, code: e.target.value });
              }}
            />
          </FormField>
          <FormField label="Sport" htmlFor="p-sport">
            <SelectInput id="p-sport" value={form.sportId} onChange={(e) => setForm({ ...form, sportId: e.target.value })}>
              <option value="">All sports</option>
              {(sports.data?.items ?? []).map((sport) => (
                <option key={sport.id} value={sport.id}>
                  {sport.name}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Value type" htmlFor="p-type">
            <SelectInput
              id="p-type"
              value={form.valueType}
              onChange={(e) => setForm({ ...form, valueType: e.target.value as ParameterValueType })}
            >
              {VALUE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Unit" htmlFor="p-unit">
            <SelectInput id="p-unit" value={form.unitId} onChange={(e) => setForm({ ...form, unitId: e.target.value })}>
              <option value="">None</option>
              {(units.data?.items ?? []).map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name} ({unit.symbol})
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Option set" htmlFor="p-options">
            <SelectInput id="p-options" value={form.optionSetId} onChange={(e) => setForm({ ...form, optionSetId: e.target.value })}>
              <option value="">None</option>
              {(optionSets.data?.items ?? []).map((set) => (
                <option key={set.id} value={set.id}>
                  {set.name}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Minimum" htmlFor="p-min">
            <TextInput id="p-min" value={form.minValue} onChange={(e) => setForm({ ...form, minValue: e.target.value })} />
          </FormField>
          <FormField label="Maximum" htmlFor="p-max">
            <TextInput id="p-max" value={form.maxValue} onChange={(e) => setForm({ ...form, maxValue: e.target.value })} />
          </FormField>
          <FormField label="Scoring" htmlFor="p-score">
            <SelectInput
              id="p-score"
              value={form.scoringMethod}
              onChange={(e) => setForm({ ...form, scoringMethod: e.target.value as ScoringMethod })}
            >
              {SCORING_METHODS.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Points" htmlFor="p-points">
            <TextInput id="p-points" value={form.points} onChange={(e) => setForm({ ...form, points: e.target.value })} />
          </FormField>
        </div>
        <label className="flex items-center gap-2 text-sm text-[var(--color-ink)]">
          <input
            type="checkbox"
            checked={form.higherIsBetter}
            onChange={(e) => setForm({ ...form, higherIsBetter: e.target.checked })}
          />
          Higher values are better
        </label>
        {!isNew ? (
          <FormField label="Status" htmlFor="p-status">
            <SelectInput id="p-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </SelectInput>
          </FormField>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => navigate('/config/parameters')}>
            Cancel
          </Button>
          {(isNew ? access.canCreate : access.canEdit) ? (
            <Button type="submit" disabled={save.isPending || !form.name.trim()}>
              {isNew ? 'Create parameter' : 'Save parameter'}
            </Button>
          ) : null}
        </div>
      </form>
    </div>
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
      <p className="mb-4 text-sm text-[var(--color-muted)]">
        Assessment, evaluation, and match templates. Changing the selected parameters creates a new version.
      </p>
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

export function TemplateBuilderPage() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const access = useConfigAccess();
  const queryClient = useQueryClient();
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => api<{ items: NamedItem[] }>('/v1/sports') });
  const parameters = useQuery({ queryKey: ['parameters'], queryFn: () => api<{ items: ParameterRow[] }>('/v1/parameters') });
  const optionSets = useQuery({ queryKey: ['option-sets'], queryFn: () => api<{ items: OptionSet[] }>('/v1/option-sets') });
  const detail = useQuery({
    queryKey: ['template', id],
    queryFn: () => api<TemplateDetail>(`/v1/templates/${id}`),
    enabled: !isNew,
  });
  const [form, setForm] = useState({ name: '', code: '', kind: 'assessment' as TemplateKind, sportId: '', status: 'active' });
  const [selected, setSelected] = useState<Array<{ parameterId: string; required: boolean }>>([]);
  const [codeError, setCodeError] = useState<string>();
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const row = detail.data;
    if (!row || hydrated) return;
    setForm({
      name: row.name,
      code: row.code,
      kind: row.kind,
      sportId: row.sportId ?? '',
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

  const preview = selected
    .map((item) => parameters.data?.items.find((parameter) => parameter.id === item.parameterId))
    .filter((item): item is ParameterRow => Boolean(item));

  const save = useMutation({
    mutationFn: () => {
      const definition = {
        parameters: selected.map((item, index) => ({
          parameterId: item.parameterId,
          required: item.required,
          sortOrder: index,
        })),
      };
      if (isNew) {
        return api('/v1/templates', {
          method: 'POST',
          body: JSON.stringify({
            name: form.name.trim(),
            code: form.code.trim() || slugCode(form.name),
            kind: form.kind,
            sportId: form.sportId || null,
            definition,
          }),
        });
      }
      const currentIds = (detail.data?.currentVersion?.definition.parameters ?? []).map((item) => item.parameterId).join(',');
      const nextIds = selected.map((item) => item.parameterId).join(',');
      const requiredChanged =
        JSON.stringify((detail.data?.currentVersion?.definition.parameters ?? []).map((item) => item.required)) !==
        JSON.stringify(selected.map((item) => item.required));
      return api(`/v1/templates/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.name.trim(),
          sportId: form.sportId || null,
          status: form.status,
          ...(currentIds !== nextIds || requiredChanged ? { definition } : {}),
        }),
      });
    },
    onSuccess: () => {
      feedback.success(isNew ? 'Template created.' : 'Template saved.');
      void queryClient.invalidateQueries({ queryKey: ['templates'] });
      navigate('/config/templates');
    },
    onError: (error) => {
      setCodeError(codeFieldMessage(error));
      saveError(error, 'Could not save template.');
    },
  });

  const toggleParameter = (parameterId: string) => {
    setSelected((current) =>
      current.some((item) => item.parameterId === parameterId)
        ? current.filter((item) => item.parameterId !== parameterId)
        : [...current, { parameterId, required: true }],
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={isNew ? 'New template' : `Edit ${detail.data?.name ?? 'template'}`}
        description={
          isNew
            ? 'Pick parameters and preview the form coaches will fill.'
            : `Current version v${detail.data?.version ?? 1}. Changing parameters or required flags creates a new version.`
        }
      />
      {!isNew ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Saving a parameter change publishes version {(detail.data?.version ?? 1) + 1}. Records already captured stay on the earlier version.
        </p>
      ) : null}
      <div className="grid gap-5 lg:grid-cols-2">
        <form
          className="space-y-4 rounded-xl border border-[var(--color-line)] bg-white p-5"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <FormField label="Name" htmlFor="t-name" required>
            <TextInput id="t-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </FormField>
          <FormField label="Code" htmlFor="t-code" error={codeError}>
            <TextInput
              id="t-code"
              value={form.code}
              disabled={!isNew}
              onChange={(e) => {
                setCodeError(undefined);
                setForm({ ...form, code: e.target.value });
              }}
            />
          </FormField>
          <FormField label="Kind" htmlFor="t-kind">
            <SelectInput
              id="t-kind"
              value={form.kind}
              disabled={!isNew}
              onChange={(e) => setForm({ ...form, kind: e.target.value as TemplateKind })}
            >
              <option value="assessment">Assessment</option>
              <option value="evaluation">Evaluation</option>
              <option value="match">Match</option>
            </SelectInput>
          </FormField>
          <FormField label="Sport" htmlFor="t-sport">
            <SelectInput id="t-sport" value={form.sportId} onChange={(e) => setForm({ ...form, sportId: e.target.value })}>
              <option value="">All sports</option>
              {(sports.data?.items ?? []).map((sport) => (
                <option key={sport.id} value={sport.id}>
                  {sport.name}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <div>
            <p className="mb-2 text-sm font-semibold text-[var(--color-ink)]">Parameters</p>
            <div className="max-h-72 space-y-2 overflow-auto rounded-lg border border-[var(--color-line)] p-3">
              {(parameters.data?.items ?? []).map((parameter) => {
                const checked = selected.some((item) => item.parameterId === parameter.id);
                const current = selected.find((item) => item.parameterId === parameter.id);
                return (
                  <label key={parameter.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="flex items-center gap-2">
                      <input type="checkbox" checked={checked} onChange={() => toggleParameter(parameter.id)} />
                      {parameter.name}
                      <span className="text-[var(--color-muted)]">({parameter.valueType})</span>
                    </span>
                    {checked ? (
                      <span className="flex items-center gap-1 text-xs text-[var(--color-muted)]">
                        <input
                          type="checkbox"
                          checked={current?.required ?? true}
                          onChange={(e) =>
                            setSelected((rows) =>
                              rows.map((row) =>
                                row.parameterId === parameter.id ? { ...row, required: e.target.checked } : row,
                              ),
                            )
                          }
                        />
                        Required
                      </span>
                    ) : null}
                  </label>
                );
              })}
            </div>
          </div>
          {!isNew ? (
            <FormField label="Status" htmlFor="t-status">
              <SelectInput id="t-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </SelectInput>
            </FormField>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => navigate('/config/templates')}>
              Cancel
            </Button>
            {(isNew ? access.canCreate : access.canEdit) ? (
              <Button type="submit" disabled={save.isPending || !form.name.trim() || selected.length === 0}>
                {isNew ? 'Create template' : 'Save template'}
              </Button>
            ) : null}
          </div>
        </form>
        <section className="rounded-xl border border-[var(--color-line)] bg-white p-5">
          <h2 className="mb-3 text-base font-semibold text-[var(--color-ink)]">Preview</h2>
          {preview.length === 0 ? (
            <p className="text-sm text-[var(--color-muted)]">Select parameters to preview the form.</p>
          ) : (
            <div className="space-y-3">
              {preview.map((parameter) => (
                <FormField
                  key={parameter.id}
                  label={`${parameter.name}${selected.find((item) => item.parameterId === parameter.id)?.required ? ' *' : ''}`}
                  htmlFor={`preview-${parameter.id}`}
                >
                  {parameter.valueType === 'boolean' ? (
                    <SelectInput id={`preview-${parameter.id}`} defaultValue="">
                      <option value="">Select</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </SelectInput>
                  ) : parameter.valueType === 'option' || parameter.valueType === 'rating' ? (
                    <SelectInput id={`preview-${parameter.id}`} defaultValue="">
                      <option value="">Select</option>
                      {(optionSets.data?.items.find((set) => set.id === parameter.optionSetId)?.items ?? [])
                        .filter((item) => item.status === 'active')
                        .map((item) => (
                          <option key={item.id} value={item.code}>
                            {item.label}
                          </option>
                        ))}
                    </SelectInput>
                  ) : (
                    <TextInput
                      id={`preview-${parameter.id}`}
                      placeholder={parameter.valueType === 'text' ? 'Text' : 'Number'}
                    />
                  )}
                </FormField>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function PerformanceTargetsPage() {
  const access = useConfigAccess();
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<TargetRow | null>(null);
  const [form, setForm] = useState({
    parameterId: '',
    squadId: '',
    sportId: '',
    comparison: 'gte' as TargetRow['comparison'],
    targetValue: '',
    minValue: '',
    maxValue: '',
    status: 'active',
  });
  const queryClient = useQueryClient();
  const parameters = useQuery({ queryKey: ['parameters'], queryFn: () => api<{ items: ParameterRow[] }>('/v1/parameters') });
  const sports = useQuery({ queryKey: ['sports'], queryFn: () => api<{ items: NamedItem[] }>('/v1/sports') });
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
          sportId: form.sportId || null,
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
      <PageHeader title="Performance targets" description="Squad or sport targets for a parameter." />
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
                  sportId: '',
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
                        sportId: row.sportId ?? '',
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
          <FormField label="Sport" htmlFor="tg-sport">
            <SelectInput id="tg-sport" value={form.sportId} onChange={(e) => setForm({ ...form, sportId: e.target.value })}>
              <option value="">Any sport</option>
              {(sports.data?.items ?? []).map((sport) => (
                <option key={sport.id} value={sport.id}>
                  {sport.name}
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

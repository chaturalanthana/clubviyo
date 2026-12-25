import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, ConfirmDialog, DataTable, FilterBar, FormField, PageHeader, TextInput, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { ACTION_COLUMN_BASE, DeleteActionButton, EditActionButton, RowActions } from '../row-actions.js';
import { useListPaging } from '../use-list-paging.js';
import { UserAccessMatrix } from './user-access-matrix.js';

type RoleItem = {
  id: string;
  key: string;
  name: string;
  isSystem: boolean;
  permissions: string[];
  userCount: number;
};

export function RolesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<RoleItem | null>(null);
  const { offset, setOffset, limit, setLimit } = useListPaging();

  const query = useQuery({
    queryKey: ['roles'],
    queryFn: () => api<{ items: RoleItem[] }>('/v1/roles'),
  });

  const data = useMemo(() => {
    const needle = applied.trim().toLowerCase();
    const filtered = (query.data?.items ?? []).filter(
      (row) => !needle || `${row.name} ${row.key}`.toLowerCase().includes(needle),
    );
    return {
      items: filtered.slice(offset, offset + limit),
      page: {
        total: filtered.length,
        limit,
        offset,
        hasMore: offset + limit < filtered.length,
        nextCursor: null,
      },
      sort: 'name.asc',
      filters: {},
    };
  }, [query.data, applied, limit, offset]);

  const remove = useMutation({
    mutationFn: (id: string) => api(`/v1/roles/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      feedback.success('Role deleted.');
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not delete role.');
    },
  });

  return (
    <div>
      <PageHeader title="Roles" />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search roles"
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
          <Button type="button" onClick={() => navigate('/users/roles/new')}>
            New
          </Button>
        }
      />
      <DataTable
        data={data}
        loading={query.isLoading}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        onRowClick={(row) => navigate(`/users/roles/${row.id}/edit`)}
        columns={[
          {
            id: 'name',
            header: 'Role',
            cell: (row) => (
              <Link className="font-medium text-[var(--color-brand-strong)]" to={`/users/roles/${row.id}/edit`}>
                {row.name}
              </Link>
            ),
          },
          {
            id: 'type',
            header: 'Type',
            className: 'w-32 whitespace-nowrap',
            headerClassName: 'w-32',
            cell: (row) => (
              <span className="text-sm font-medium text-[var(--color-muted)]">
                {row.isSystem ? 'System' : 'Custom'}
              </span>
            ),
          },
          {
            id: 'permissions',
            header: 'Permissions',
            className: 'w-36 whitespace-nowrap',
            headerClassName: 'w-36',
            cell: (row) => `${row.permissions.length} granted`,
          },
          {
            id: 'users',
            header: 'Users',
            className: 'w-28 whitespace-nowrap',
            headerClassName: 'w-28',
            cell: (row) => row.userCount,
          },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                <EditActionButton onClick={() => navigate(`/users/roles/${row.id}/edit`)} />
                {!row.isSystem ? <DeleteActionButton onClick={() => setDeleteTarget(row)} /> : null}
              </RowActions>
            ),
          },
        ]}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete role"
        description={deleteTarget ? `Delete "${deleteTarget.name}"?` : ''}
        confirmLabel="Delete"
        onOpenChange={(next) => !next && setDeleteTarget(null)}
        onConfirm={() => deleteTarget && remove.mutate(deleteTarget.id)}
      />
    </div>
  );
}

export function RoleFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [hydratedId, setHydratedId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [permissions, setPermissions] = useState<string[]>([]);

  const rolesQuery = useQuery({
    queryKey: ['roles'],
    enabled: isEdit,
    queryFn: () => api<{ items: RoleItem[] }>('/v1/roles'),
  });

  const existingRole = isEdit ? (rolesQuery.data?.items ?? []).find((r) => r.id === id) ?? null : null;

  useEffect(() => {
    if (!existingRole || hydratedId === existingRole.id) return;
    setName(existingRole.name);
    setPermissions(existingRole.permissions ?? []);
    setHydratedId(existingRole.id);
  }, [existingRole, hydratedId]);

  const save = useMutation({
    mutationFn: () =>
      api(isEdit ? `/v1/roles/${id}` : '/v1/roles', {
        method: isEdit ? 'PATCH' : 'POST',
        body: JSON.stringify({ name: name.trim(), permissions }),
      }),
    onSuccess: () => {
      feedback.success(isEdit ? 'Role updated.' : 'Role created.');
      void queryClient.invalidateQueries({ queryKey: ['roles'] });
      navigate('/users/roles');
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not save role.');
    },
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) {
          feedback.error('Role name is required.');
          return;
        }
        save.mutate();
      }}
      className="mx-auto max-w-6xl space-y-5 pb-10"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-line)] pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/users/roles')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--color-line)] bg-white text-[var(--color-ink)] hover:bg-[var(--color-bg)]"
            aria-label="Back to roles"
            title="Back to roles"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden>
              <path d="M19 12H5" />
              <path d="M12 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="text-xl font-bold tracking-tight text-[var(--color-ink)]">
            {isEdit ? `Edit role${existingRole?.name ? ` — ${existingRole.name}` : ''}` : 'New role'}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" onClick={() => navigate('/users/roles')}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving...' : isEdit ? 'Save changes' : 'Create role'}
          </Button>
        </div>
      </div>

      <section className="rounded-xl border border-[var(--color-line)] bg-white p-6 space-y-6">
        <div className="max-w-md">
          <FormField label="Role name" htmlFor="role-name" required>
            <TextInput
              id="role-name"
              required
              placeholder="e.g. Coach, Treasurer, Secretary"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </FormField>
        </div>

        <UserAccessMatrix value={permissions} onChange={setPermissions} />
      </section>
    </form>
  );
}

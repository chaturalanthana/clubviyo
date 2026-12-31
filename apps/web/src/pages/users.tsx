import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ListResponse, UserListItem } from '@cluberp/shared';
import { Button, ConfirmDialog, DataTable, FilterBar, PageHeader, StatusBadge, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { ACTION_COLUMN_BASE, DeleteActionButton, EditActionButton, RowActions } from '../row-actions.js';
import { useListPaging } from '../use-list-paging.js';

export function UsersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<UserListItem | null>(null);
  const { offset, setOffset, limit, setLimit } = useListPaging();

  const query = useQuery({
    queryKey: ['users', search, offset, limit],
    queryFn: () =>
      api<ListResponse<UserListItem>>(`/v1/users?limit=${limit}&offset=${offset}&search=${encodeURIComponent(search)}`),
  });

  const remove = useMutation({
    mutationFn: (user: UserListItem) => api<{ id: string; accountKept: boolean }>(`/v1/users/${user.id}`, { method: 'DELETE' }),
    onSuccess: ({ accountKept }, user) => {
      feedback.success(
        accountKept
          ? `${user.displayName} no longer has access to this club. Their account and past records were kept.`
          : `${user.displayName} deleted.`,
      );
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not delete user.');
    },
  });

  return (
    <div>
      <PageHeader title="Users" />
      <FilterBar
        search={search}
        onSearchChange={(value) => {
          setSearch(value);
          setOffset(0);
        }}
        placeholder="Search users"
        onSubmit={() => setOffset(0)}
        onReset={() => setSearch('')}
        actions={
          <Button type="button" onClick={() => navigate('/users/new')}>
            New
          </Button>
        }
      />
      <DataTable
        data={query.data}
        loading={query.isLoading}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        onRowClick={(row) => navigate(`/users/${row.id}/edit`)}
        columns={[
          {
            id: 'name',
            header: 'Name',
            cell: (row) => (
              <Link className="font-medium text-[var(--color-brand-strong)]" to={`/users/${row.id}/edit`}>
                {row.displayName}
              </Link>
            ),
          },
          { id: 'email', header: 'Email', cell: (row) => row.email },
          { id: 'role', header: 'Role', className: 'w-36 whitespace-nowrap', headerClassName: 'w-36', cell: (row) => row.roleName },
          {
            id: 'access',
            header: 'Permissions',
            className: 'w-32 whitespace-nowrap',
            headerClassName: 'w-32',
            cell: (row) => (row.permissions?.length ? `${row.permissions.length} granted` : `Role default`),
          },
          { id: 'status', header: 'Status', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                <EditActionButton onClick={() => navigate(`/users/${row.id}/edit`)} />
                <DeleteActionButton onClick={() => setDeleteTarget(row)} />
              </RowActions>
            ),
          },
        ]}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete user?"
        description={
          deleteTarget
            ? `Remove ${deleteTarget.displayName} (${deleteTarget.email}) from this club? They lose access straight away. Records they created are kept. At least one active admin user must remain.`
            : ''
        }
        confirmLabel="Delete"
        danger
        confirmLoading={remove.isPending}
        onOpenChange={(next) => !next && setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) remove.mutate(deleteTarget);
        }}
      />
    </div>
  );
}

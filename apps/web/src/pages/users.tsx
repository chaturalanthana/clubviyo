import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { ListResponse, UserListItem } from '@cluberp/shared';
import { Button, DataTable, FilterBar, PageHeader, StatusBadge } from '@cluberp/ui';
import { api } from '../api.js';
import { ACTION_COLUMN_BASE, EditActionButton, RowActions } from '../row-actions.js';
import { useListPaging } from '../use-list-paging.js';

export function UsersPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const { offset, setOffset, limit, setLimit } = useListPaging();

  const query = useQuery({
    queryKey: ['users', search, offset, limit],
    queryFn: () =>
      api<ListResponse<UserListItem>>(`/v1/users?limit=${limit}&offset=${offset}&search=${encodeURIComponent(search)}`),
  });

  return (
    <div>
      <PageHeader title="Users" />
      <FilterBar
        search={search}
        onSearchChange={setSearch}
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
              </RowActions>
            ),
          },
        ]}
      />
    </div>
  );
}

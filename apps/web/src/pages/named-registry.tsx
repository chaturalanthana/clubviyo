import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createNamedRecordSchema,
  updateNamedRecordSchema,
  type CreateNamedRecord,
  type ListResponse,
  type NamedRecord,
  type NextMasterCode,
  type UpdateNamedRecord,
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
  TextInput,
  feedback,
} from '@cluberp/ui';
import { ApiClientError, api } from '../api.js';
import { useAuth } from '../auth.js';
import { ACTION_COLUMN_BASE, DeleteActionButton, EditActionButton, RowActions } from '../row-actions.js';
import { useListPaging } from '../use-list-paging.js';

export function NamedRegistryPage({
  title,
  path,
  description: _description,
}: {
  title: string;
  path: string;
  description: string;
}) {
  const auth = useAuth();
  const canCreate = auth.can('config.create');
  const canEdit = auth.can('config.edit');
  const canDelete = auth.can('config.delete');
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const [open, setOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<NamedRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NamedRecord | null>(null);
  const queryClient = useQueryClient();
  const form = useForm<CreateNamedRecord>({
    resolver: zodResolver(createNamedRecordSchema),
    defaultValues: { name: '' },
  });
  const editForm = useForm<UpdateNamedRecord>({
    resolver: zodResolver(updateNamedRecordSchema),
    defaultValues: { name: '', status: 'active' },
  });
  const nextCodeQuery = useQuery({
    queryKey: [path, 'next-code'],
    enabled: open,
    queryFn: () => api<NextMasterCode>(`${path}/next-code`),
  });
  const query = useQuery({
    queryKey: [path, applied, offset, limit],
    queryFn: () => {
      const params = new URLSearchParams({
        limit: String(limit),
        offset: String(offset),
        sort: 'createdAt.desc',
      });
      if (applied) params.set('search', applied);
      return api<ListResponse<NamedRecord>>(`${path}?${params.toString()}`);
    },
  });
  const create = useMutation({
    mutationFn: (values: CreateNamedRecord) => api(path, { method: 'POST', body: JSON.stringify(values) }),
    onSuccess: () => {
      feedback.success('Record created.');
      setOpen(false);
      form.reset({ name: '' });
      void queryClient.invalidateQueries({ queryKey: [path] });
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Create failed.');
    },
  });
  const update = useMutation({
    mutationFn: ({ id, values }: { id: string; values: UpdateNamedRecord }) =>
      api(`${path}/${id}`, { method: 'PATCH', body: JSON.stringify(values) }),
    onSuccess: () => {
      feedback.success('Record updated.');
      setEditTarget(null);
      void queryClient.invalidateQueries({ queryKey: [path] });
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Update failed.');
    },
  });
  const remove = useMutation({
    // The API returns the record when it is in use and was made inactive, and nothing when it was deleted.
    mutationFn: (record: NamedRecord) => api<NamedRecord | undefined>(`${path}/${record.id}`, { method: 'DELETE' }),
    onSuccess: (kept, record) => {
      if (kept) feedback.warning(`${record.name} is in use, so it was made inactive instead of deleted.`);
      else feedback.success(`${record.name} deleted.`);
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: [path] });
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Delete failed.');
    },
  });

  return (
    <div>
      <PageHeader title={title} />
      <FilterBar
        loading={query.isFetching}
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
          canCreate ? (
            <Button type="button" onClick={() => setOpen(true)}>
              New
            </Button>
          ) : null
        }
      />
      <DataTable
        data={query.data}
        loading={query.isLoading}
        error={query.error instanceof Error ? query.error.message : undefined}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        columns={[
          { id: 'code', header: 'Code', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.code },
          { id: 'name', header: 'Name', cell: (row) => row.name },
          { id: 'status', header: 'Status', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => <StatusBadge status={row.status} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                {canEdit ? (
                  <EditActionButton
                    onClick={() => {
                      setEditTarget(row);
                      editForm.reset({ name: row.name, status: row.status === 'inactive' ? 'inactive' : 'active' });
                    }}
                  />
                ) : null}
                {canDelete ? <DeleteActionButton onClick={() => setDeleteTarget(row)} /> : null}
              </RowActions>
            ),
          },
        ]}
      />
      <Modal open={open} title={`New ${title}`} onOpenChange={setOpen}>
        <form className="space-y-3" onSubmit={form.handleSubmit((values) => create.mutate(values))}>
          <FormField label="Code" htmlFor="code">
            <TextInput id="code" value={nextCodeQuery.data?.code ?? ''} disabled readOnly />
          </FormField>
          <FormField label="Name" htmlFor="name" required error={form.formState.errors.name?.message}>
            <TextInput id="name" autoFocus {...form.register('name')} />
          </FormField>
          <Button type="submit">Save</Button>
        </form>
      </Modal>
      <Modal open={Boolean(editTarget)} title="Edit record" onOpenChange={(next) => !next && setEditTarget(null)}>
        <form
          className="space-y-3"
          onSubmit={editForm.handleSubmit((values) => {
            if (!editTarget) return;
            update.mutate({ id: editTarget.id, values });
          })}
        >
          <FormField label="Name" htmlFor="edit-name" required>
            <TextInput id="edit-name" {...editForm.register('name')} />
          </FormField>
          <FormField label="Status" htmlFor="edit-status">
            <SelectInput
              id="edit-status"
              value={editForm.watch('status') ?? 'active'}
              onChange={(event) =>
                editForm.setValue('status', event.target.value as 'active' | 'inactive')
              }
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </SelectInput>
          </FormField>
          <Button type="submit">Save</Button>
        </form>
      </Modal>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete record"
        description={
          deleteTarget ? `Delete ${deleteTarget.name}? If other records use it, it will be made inactive instead.` : ''
        }
        confirmLabel="Delete"
        confirmLoading={remove.isPending}
        onOpenChange={(next) => !next && setDeleteTarget(null)}
        onConfirm={() => deleteTarget && remove.mutate(deleteTarget)}
      />
    </div>
  );
}

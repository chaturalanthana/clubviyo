import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IconCamera } from '@tabler/icons-react';
import type { ListResponse } from '@cluberp/shared';
import { Button, ConfirmDialog, DataTable, FilterBar, FormField, Modal, PageHeader, SelectInput, StatusBadge, TextInput, feedback } from '@cluberp/ui';
import { api, ApiClientError, apiDownload } from '../api.js';
import { useAuth } from '../auth.js';
import {
  ACTION_COLUMN_BASE,
  ActiveToggleButton,
  DeleteActionButton,
  EditActionButton,
  RowActionIcon,
  RowActions,
} from '../row-actions.js';
import { MembershipRenewModal, type RenewableMember } from '../components/membership-renew-modal.js';
import { useListPaging } from '../use-list-paging.js';

type Member = {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  address?: string | null;
  designation?: string | null;
  company?: string | null;
  batchYear?: number | null;
  photoData?: string | null;
  status: string;
  subscriptionStatus: string;
  planName?: string | null;
  endDate?: string | null;
};

type SelectedMember = RenewableMember & { status: string };

const toSelected = ({ id, code, firstName, lastName, status }: Member): SelectedMember => ({ id, code, firstName, lastName, status });
const isInactive = (member: { status: string }) => member.status === 'inactive';
const describeMembers = (list: RenewableMember[]) =>
  list.length === 1 ? `${list[0]!.firstName} ${list[0]!.lastName}`.trim() : `${list.length} members`;

type MemberForm = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  designation: string;
  company: string;
  address: string;
  batchYear: string;
  photoData: string;
};

const EMPTY_MEMBER_FORM: MemberForm = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  designation: '',
  company: '',
  address: '',
  batchYear: '',
  photoData: '',
};

function memberToForm(row: Member): MemberForm {
  return {
    firstName: row.firstName ?? '',
    lastName: row.lastName ?? '',
    email: row.email ?? '',
    phone: row.phone ?? '',
    designation: row.designation ?? '',
    company: row.company ?? '',
    address: row.address ?? '',
    batchYear: row.batchYear ? String(row.batchYear) : '',
    photoData: row.photoData ?? '',
  };
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--color-muted)]">{children}</h3>
  );
}

function SelectAllCheckbox({
  checked,
  indeterminate,
  disabled,
  onChange,
}: {
  checked: boolean;
  indeterminate: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label="Select all members on this page"
      checked={checked}
      disabled={disabled}
      onChange={onChange}
    />
  );
}

export function MembersPage() {
  const auth = useAuth();
  const canEdit = auth.can('members.edit');
  const canDelete = auth.can('members.delete');
  const [search, setSearch] = useState('');
  const [show, setShow] = useState('');
  const [confirm, setConfirm] = useState<{ action: 'inactive' | 'remove'; members: SelectedMember[] } | null>(null);
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Member | null>(null);
  const [form, setForm] = useState<MemberForm>(EMPTY_MEMBER_FORM);
  const [selectedMembers, setSelectedMembers] = useState<SelectedMember[]>([]);
  const [renewMembers, setRenewMembers] = useState<RenewableMember[]>([]);
  const selectedIds = selectedMembers.map((member) => member.id);
  const toggleMemberSelection = (row: Member) => {
    setSelectedMembers((current) =>
      current.some((member) => member.id === row.id)
        ? current.filter((member) => member.id !== row.id)
        : [...current, toSelected(row)],
    );
  };
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['members', search, show, offset, limit],
    queryFn: () =>
      api<ListResponse<Member>>(
        `/v1/members?limit=${limit}&offset=${offset}&search=${encodeURIComponent(search)}${show ? `&filter[recordStatus]=${show}` : ''}`,
      ),
  });
  const pageRows = query.data?.items ?? [];
  const set = (key: keyof MemberForm, value: string) => setForm((prev) => ({ ...prev, [key]: value }));
  const save = useMutation({
    mutationFn: () => {
      const year = Number(form.batchYear);
      return api(edit ? `/v1/members/${edit.id}` : '/v1/members', {
        method: edit ? 'PATCH' : 'POST',
        body: JSON.stringify({
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          email: form.email.trim() || null,
          phone: form.phone.trim() || null,
          designation: form.designation.trim() || null,
          company: form.company.trim() || null,
          address: form.address.trim() || null,
          batchYear: form.batchYear && Number.isFinite(year) ? year : null,
          photoData: form.photoData || null,
        }),
      });
    },
    onSuccess: () => {
      feedback.success(edit ? 'Member updated.' : 'Member created.');
      setOpen(false);
      setEdit(null);
      void queryClient.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not save member.');
    },
  });
  const afterChange = () => {
    setConfirm(null);
    setSelectedMembers([]);
    void queryClient.invalidateQueries({ queryKey: ['members'] });
    void queryClient.invalidateQueries({ queryKey: ['member'] });
  };
  const changeStatus = useMutation({
    mutationFn: (input: { members: SelectedMember[]; status: 'active' | 'inactive' }) =>
      api('/v1/members/status', {
        method: 'POST',
        body: JSON.stringify({ memberIds: input.members.map((member) => member.id), status: input.status }),
      }),
    onSuccess: (_result, input) => {
      feedback.success(`${describeMembers(input.members)} made ${input.status}.`);
      afterChange();
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not change the status.');
    },
  });
  const remove = useMutation({
    mutationFn: (list: SelectedMember[]) =>
      api<{ deleted: string[]; madeInactive: string[] }>('/v1/members/remove', {
        method: 'POST',
        body: JSON.stringify({ memberIds: list.map((member) => member.id) }),
      }),
    onSuccess: (result, list) => {
      const named = (ids: string[]) => describeMembers(list.filter((member) => ids.includes(member.id)));
      const removed = result.deleted.length ? `${named(result.deleted)} removed. ` : '';
      if (result.madeInactive.length) {
        const plural = result.madeInactive.length > 1;
        feedback.warning(
          `${removed}${named(result.madeInactive)} ${plural ? 'have' : 'has'} payment records, so ${plural ? 'they were' : 'the member was'} made inactive instead.`,
        );
      } else feedback.success(removed.trim());
      setOffset(0);
      afterChange();
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not remove the selected members.');
    },
  });
  const onPhotoSelected = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      feedback.error('Please select an image file.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      feedback.error('Photo must be smaller than 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') set('photoData', reader.result);
    };
    reader.readAsDataURL(file);
  };
  const initials = `${form.firstName.charAt(0)}${form.lastName.charAt(0)}`.toUpperCase();
  const importCsv = useMutation({
    mutationFn: async (file: File) => {
      const csv = await file.text();
      return api('/v1/members/import', { method: 'POST', body: JSON.stringify({ csv }) });
    },
    onSuccess: () => {
      feedback.success('Members imported.');
      void queryClient.invalidateQueries({ queryKey: ['members'] });
    },
  });

  return (
    <div>
      <PageHeader title="Subscription members" />
      <FilterBar
        search={search}
        onSearchChange={(value) => {
          setSearch(value);
          setOffset(0);
        }}
        placeholder="Search members"
        onSubmit={() => setOffset(0)}
        onReset={() => {
          setSearch('');
          setShow('');
          setOffset(0);
        }}
        quick={
          <div className="w-48">
            <SelectInput
              aria-label="Show members"
              value={show}
              onChange={(event) => {
                setShow(event.target.value);
                setOffset(0);
              }}
            >
              <option value="">All members</option>
              <option value="active">Current members</option>
              <option value="inactive">Inactive members</option>
            </SelectInput>
          </div>
        }
        actions={
          <>
            <Button variant="secondary" onClick={() => void apiDownload('/v1/members/export')}>Export CSV</Button>
            <label className="ibilz-btn ibilz-btn--secondary cursor-pointer">
              Import CSV
              <input type="file" accept=".csv" className="hidden" onChange={(e) => e.target.files?.[0] && importCsv.mutate(e.target.files[0])} />
            </label>
            <Button
              variant="secondary"
              disabled={selectedIds.length === 0}
              onClick={() => {
                const inactive = selectedMembers.filter(isInactive);
                if (inactive.length) {
                  feedback.error(`${describeMembers(inactive)} ${inactive.length > 1 ? 'are' : 'is'} inactive. Make them active first.`);
                  return;
                }
                setRenewMembers(selectedMembers);
              }}
            >
              Record payment{selectedIds.length ? ` (${selectedIds.length})` : ''}
            </Button>
            <Button
              onClick={() => {
                setEdit(null);
                setForm(EMPTY_MEMBER_FORM);
                setOpen(true);
              }}
            >
              New
            </Button>
          </>
        }
      />
      {selectedMembers.length > 0 && (canEdit || canDelete) ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--color-line)] bg-white px-4 py-2.5">
          <span className="mr-auto text-sm font-semibold text-[var(--color-ink)]">{selectedMembers.length} selected</span>
          {canEdit && !selectedMembers.every(isInactive) ? (
            <Button
              variant="secondary"
              onClick={() => setConfirm({ action: 'inactive', members: selectedMembers.filter((member) => !isInactive(member)) })}
            >
              Make inactive
            </Button>
          ) : null}
          {canEdit && selectedMembers.some(isInactive) ? (
            <Button
              variant="secondary"
              loading={changeStatus.isPending}
              onClick={() => changeStatus.mutate({ members: selectedMembers.filter(isInactive), status: 'active' })}
            >
              Make active
            </Button>
          ) : null}
          {canDelete ? (
            <Button variant="danger" onClick={() => setConfirm({ action: 'remove', members: selectedMembers })}>
              Remove
            </Button>
          ) : null}
          <Button variant="ghost" onClick={() => setSelectedMembers([])}>
            Clear
          </Button>
        </div>
      ) : null}
      <DataTable
        data={query.data}
        loading={query.isLoading}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        getRowKey={(row) => row.id}
        getRowClassName={(row) => (selectedIds.includes(row.id) ? 'is-selected' : undefined)}
        onRowClick={(row) => toggleMemberSelection(row)}
        columns={[
          {
            id: 'select',
            header: '',
            pickerLabel: 'Select',
            pickerLocked: true,
            className: 'w-10',
            headerClassName: 'w-10',
            headerContent: (
              <SelectAllCheckbox
                checked={pageRows.length > 0 && pageRows.every((row) => selectedIds.includes(row.id))}
                indeterminate={pageRows.some((row) => selectedIds.includes(row.id)) && !pageRows.every((row) => selectedIds.includes(row.id))}
                disabled={pageRows.length === 0}
                onChange={() => {
                  const allSelected = pageRows.length > 0 && pageRows.every((row) => selectedIds.includes(row.id));
                  setSelectedMembers((current) => {
                    if (allSelected) return current.filter((member) => !pageRows.some((row) => row.id === member.id));
                    const next = [...current];
                    for (const row of pageRows) {
                      if (!next.some((member) => member.id === row.id)) {
                        next.push(toSelected(row));
                      }
                    }
                    return next;
                  });
                }}
              />
            ),
            cell: (row) => (
              <input
                type="checkbox"
                aria-label={`Select ${row.firstName} ${row.lastName}`}
                checked={selectedIds.includes(row.id)}
                onChange={() => toggleMemberSelection(row)}
                onClick={(event) => event.stopPropagation()}
              />
            ),
          },
          { id: 'code', header: 'Code', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.code },
          { id: 'name', header: 'Name', cell: (row) => <Link to={`/members/${row.code}`}>{row.firstName} {row.lastName}</Link> },
          { id: 'plan', header: 'Plan', cell: (row) => row.planName ?? '—' },
          { id: 'expires', header: 'Expires', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.endDate ?? '—' },
          { id: 'status', header: 'Status', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => <StatusBadge status={row.subscriptionStatus} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                {isInactive(row) ? null : (
                  <RowActionIcon label="Record payment" tone="success" onClick={() => setRenewMembers([row])}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
                      <rect x="3" y="6" width="18" height="12" rx="2" />
                      <path d="M3 10h18" />
                      <path d="M7 15h4" />
                    </svg>
                  </RowActionIcon>
                )}
                <EditActionButton
                  onClick={() => {
                    setEdit(row);
                    setForm(memberToForm(row));
                    setOpen(true);
                  }}
                />
                {canEdit ? (
                  <ActiveToggleButton
                    active={!isInactive(row)}
                    onClick={() => {
                      if (isInactive(row)) changeStatus.mutate({ members: [toSelected(row)], status: 'active' });
                      else setConfirm({ action: 'inactive', members: [toSelected(row)] });
                    }}
                  />
                ) : null}
                {canDelete ? (
                  <DeleteActionButton label="Remove" onClick={() => setConfirm({ action: 'remove', members: [toSelected(row)] })} />
                ) : null}
              </RowActions>
            ),
          },
        ]}
      />
      <ConfirmDialog
        open={confirm !== null}
        danger={confirm?.action === 'remove'}
        title={confirm ? (confirm.action === 'remove' ? `Remove ${describeMembers(confirm.members)}?` : `Make ${describeMembers(confirm.members)} inactive?`) : ''}
        description={
          confirm?.action === 'remove'
            ? 'This cannot be undone, and any unpaid dues are deleted too. Anyone with payment records is made inactive instead, so your accounts stay correct.'
            : 'They stop getting reminders and club messages, and no longer count as active members. You can make them active again at any time.'
        }
        confirmLabel={confirm?.action === 'remove' ? 'Remove' : 'Make inactive'}
        confirmLoading={remove.isPending || changeStatus.isPending}
        onOpenChange={(next) => !next && setConfirm(null)}
        onConfirm={() => {
          if (!confirm) return;
          if (confirm.action === 'remove') remove.mutate(confirm.members);
          else changeStatus.mutate({ members: confirm.members, status: 'inactive' });
        }}
      />
      <MembershipRenewModal
        open={renewMembers.length > 0}
        members={renewMembers}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setRenewMembers([]);
        }}
        onCompleted={() => {
          setSelectedMembers([]);
          void queryClient.invalidateQueries({ queryKey: ['members'] });
        }}
      />
      <Modal
        open={open}
        title={edit ? `Edit member${edit.code ? ` — ${edit.code}` : ''}` : 'New member'}
        onOpenChange={setOpen}
        className="w-[min(760px,94vw)]"
      >
        <form
          className="space-y-6"
          onSubmit={(event) => {
            event.preventDefault();
            if (!form.firstName.trim()) {
              feedback.error('First name is required.');
              return;
            }
            save.mutate();
          }}
        >
          <div className="flex items-center gap-5 rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)] p-4">
            <input ref={photoInputRef} type="file" accept="image/*" className="hidden" onChange={onPhotoSelected} />
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              className="group relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-[var(--color-line)] bg-white text-[var(--color-muted)] transition-colors hover:border-[var(--color-ink)]"
              aria-label="Upload profile photo"
            >
              {form.photoData ? (
                <img src={form.photoData} alt="Profile" className="h-full w-full object-cover" />
              ) : initials.trim() ? (
                <span className="text-xl font-bold text-[var(--color-ink)]">{initials}</span>
              ) : (
                <IconCamera size={26} stroke={1.7} />
              )}
              <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100">
                <IconCamera size={22} stroke={1.8} />
              </span>
            </button>
            <div className="min-w-0 space-y-1.5">
              <p className="text-sm font-semibold text-[var(--color-ink)]">Profile photo</p>
              <div className="flex items-center gap-2">
                <Button type="button" variant="secondary" onClick={() => photoInputRef.current?.click()}>
                  {form.photoData ? 'Change' : 'Upload'}
                </Button>
                {form.photoData ? (
                  <button
                    type="button"
                    onClick={() => set('photoData', '')}
                    className="text-sm font-medium text-[var(--color-danger)] hover:underline"
                  >
                    Remove
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <SectionTitle>Personal</SectionTitle>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="First name" htmlFor="mfn" required>
                <TextInput id="mfn" value={form.firstName} onChange={(e) => set('firstName', e.target.value)} />
              </FormField>
              <FormField label="Last name" htmlFor="mln">
                <TextInput id="mln" value={form.lastName} onChange={(e) => set('lastName', e.target.value)} />
              </FormField>
              <FormField label="Batch year" htmlFor="mbatch">
                <TextInput
                  id="mbatch"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="e.g. 2015"
                  value={form.batchYear}
                  onChange={(e) => set('batchYear', e.target.value.replace(/\D/g, ''))}
                />
              </FormField>
            </div>
          </div>

          <div className="space-y-3">
            <SectionTitle>Contact</SectionTitle>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Email" htmlFor="memail">
                <TextInput
                  id="memail"
                  type="email"
                  placeholder="name@example.com"
                  value={form.email}
                  onChange={(e) => set('email', e.target.value)}
                />
              </FormField>
              <FormField label="Phone" htmlFor="mphone">
                <TextInput
                  id="mphone"
                  placeholder="+94 77 123 4567"
                  value={form.phone}
                  onChange={(e) => set('phone', e.target.value)}
                />
              </FormField>
              <div className="sm:col-span-2">
                <FormField label="Address" htmlFor="maddress">
                  <TextInput
                    id="maddress"
                    placeholder="Street, city"
                    value={form.address}
                    onChange={(e) => set('address', e.target.value)}
                  />
                </FormField>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <SectionTitle>Work</SectionTitle>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Designation" htmlFor="mdesig">
                <TextInput
                  id="mdesig"
                  placeholder="e.g. Senior Engineer"
                  value={form.designation}
                  onChange={(e) => set('designation', e.target.value)}
                />
              </FormField>
              <FormField label="Company" htmlFor="mcompany">
                <TextInput
                  id="mcompany"
                  placeholder="e.g. Acme Pvt Ltd"
                  value={form.company}
                  onChange={(e) => set('company', e.target.value)}
                />
              </FormField>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--color-line)] pt-4">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving...' : edit ? 'Save changes' : 'Create member'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function MemberProfilePage() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const [renewOpen, setRenewOpen] = useState(false);
  const query = useQuery({
    queryKey: ['member', id],
    queryFn: () =>
      api<{
        id: string;
        code: string;
        firstName: string;
        lastName: string;
        status: string;
        dues: Array<{ id: string; amount: string; dueDate: string; status: string }>;
      }>(`/v1/members/${id}`),
  });
  const pay = useMutation({
    mutationFn: (due: { id: string; amount: string }) =>
      api(`/v1/dues/${due.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({ amount: due.amount, paidOn: new Date().toISOString().slice(0, 10) }),
      }),
    onSuccess: () => {
      feedback.success('Payment recorded and income created.');
      void queryClient.invalidateQueries({ queryKey: ['member', id] });
    },
  });
  const member = query.data;
  if (!member) return null;
  return (
    <div className="space-y-4">
      <PageHeader title={`${member.firstName} ${member.lastName}`} />
      {isInactive(member) ? (
        <StatusBadge status="inactive" />
      ) : (
        <Button onClick={() => setRenewOpen(true)}>Record subscription payment</Button>
      )}
      {member.dues.map((due) => (
        <div key={due.id} className="flex items-center gap-3">
          <span>{due.dueDate} · {due.amount}</span>
          <StatusBadge status={due.status} />
          {due.status !== 'paid' ? <Button onClick={() => pay.mutate(due)}>Record payment</Button> : null}
        </div>
      ))}
      <MembershipRenewModal
        open={renewOpen}
        members={[{ id: member.id, code: member.code, firstName: member.firstName, lastName: member.lastName }]}
        onOpenChange={setRenewOpen}
        onCompleted={() => {
          void queryClient.invalidateQueries({ queryKey: ['member', id] });
          void queryClient.invalidateQueries({ queryKey: ['members'] });
        }}
      />
    </div>
  );
}

import { useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IconCamera } from '@tabler/icons-react';
import type { ListResponse } from '@cluberp/shared';
import { Button, DataTable, FilterBar, FormField, Modal, PageHeader, StatusBadge, TextInput, feedback } from '@cluberp/ui';
import { api, ApiClientError, apiDownload } from '../api.js';
import { ACTION_COLUMN_BASE, EditActionButton, RowActions } from '../row-actions.js';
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
  subscriptionStatus: string;
};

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

export function MembersPage() {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Member | null>(null);
  const [form, setForm] = useState<MemberForm>(EMPTY_MEMBER_FORM);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const { offset, setOffset, limit, setLimit } = useListPaging();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['members', search, offset, limit],
    queryFn: () => api<ListResponse<Member>>(`/v1/members?limit=${limit}&offset=${offset}&search=${encodeURIComponent(search)}`),
  });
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
        onSearchChange={setSearch}
        placeholder="Search members"
        onSubmit={() => setOffset(0)}
        onReset={() => setSearch('')}
        actions={
          <>
            <Button variant="secondary" onClick={() => void apiDownload('/v1/members/export')}>Export CSV</Button>
            <label className="ibilz-btn ibilz-btn--secondary cursor-pointer">
              Import CSV
              <input type="file" accept=".csv" className="hidden" onChange={(e) => e.target.files?.[0] && importCsv.mutate(e.target.files[0])} />
            </label>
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
      <DataTable
        data={query.data}
        loading={query.isLoading}
        onPageChange={setOffset}
        onLimitChange={setLimit}
        columns={[
          { id: 'code', header: 'Code', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => row.code },
          { id: 'name', header: 'Name', cell: (row) => <Link to={`/members/${row.code}`}>{row.firstName} {row.lastName}</Link> },
          { id: 'status', header: 'Status', className: 'w-32 whitespace-nowrap', headerClassName: 'w-32', cell: (row) => <StatusBadge status={row.subscriptionStatus} /> },
          {
            ...ACTION_COLUMN_BASE,
            cell: (row) => (
              <RowActions>
                <EditActionButton
                  onClick={() => {
                    setEdit(row);
                    setForm(memberToForm(row));
                    setOpen(true);
                  }}
                />
              </RowActions>
            ),
          },
        ]}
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
  const query = useQuery({
    queryKey: ['member', id],
    queryFn: () =>
      api<{
        id: string;
        firstName: string;
        lastName: string;
        status: string;
        dues: Array<{ id: string; amount: string; dueDate: string; status: string }>;
      }>(`/v1/members/${id}`),
  });
  const plans = useQuery({
    queryKey: ['plans'],
    queryFn: () => api<{ items: Array<{ id: string; name: string }> }>('/v1/membership-plans'),
  });
  const assign = useMutation({
    mutationFn: () =>
      api(`/v1/members/${id}/subscriptions`, {
        method: 'POST',
        body: JSON.stringify({ planId: plans.data?.items[0]?.id, startDate: new Date().toISOString().slice(0, 10) }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['member', id] }),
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
      <Button onClick={() => assign.mutate()}>Assign / renew subscription</Button>
      {member.dues.map((due) => (
        <div key={due.id} className="flex items-center gap-3">
          <span>{due.dueDate} · {due.amount}</span>
          <StatusBadge status={due.status} />
          {due.status !== 'paid' ? <Button onClick={() => pay.mutate(due)}>Record payment</Button> : null}
        </div>
      ))}
    </div>
  );
}

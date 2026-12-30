import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ListResponse, NamedRecord, PlayerDocument, UserListItem } from '@cluberp/shared';
import { Button, FormField, SelectInput, TextInput, feedback } from '@cluberp/ui';
import { api, ApiClientError } from '../api.js';
import { DocumentUploadPanel } from '../components/document-upload-panel.js';

type StaffRow = {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  staffRoleId: string | null;
  phone: string | null;
  email: string | null;
  status: 'active' | 'inactive';
  squadIds: string[];
  userId?: string | null;
  documents?: PlayerDocument[];
};

type Squad = {
  id: string;
  code: string;
  name: string;
};

type SectionKey = 'basic' | 'documents';

const DOCUMENT_CATEGORIES = [
  'National ID / Passport',
  'Coaching Certificate',
  'Medical / First Aid',
  'Contract / Agreement',
  'Background Check',
  'Other',
];

function _formatBytes(bytes: number) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function StaffFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const _docInputRef = useRef<HTMLInputElement | null>(null);

  const [section, setSection] = useState<SectionKey>('basic');
  const [docCategory, _setDocCategory] = useState(DOCUMENT_CATEGORIES[0]!);
  const [hydratedId, setHydratedId] = useState<string | null>(null);

  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    staffRoleId: '',
    squadId: '',
    phone: '',
    email: '',
    status: 'active' as 'active' | 'inactive',
    userId: '',
    documents: [] as PlayerDocument[],
  });

  const staffQuery = useQuery({
    queryKey: ['staff', id],
    enabled: isEdit,
    queryFn: () => api<StaffRow>(`/v1/staff/${id}`),
  });

  const rolesQuery = useQuery({
    queryKey: ['staff-roles-select'],
    queryFn: () => api<ListResponse<NamedRecord>>('/v1/staff-roles?limit=100'),
  });

  const squadsQuery = useQuery({
    queryKey: ['squads-select'],
    queryFn: () => api<{ items: Squad[] }>('/v1/squads'),
  });

  const usersQuery = useQuery({
    queryKey: ['users-staff-link'],
    queryFn: () => api<ListResponse<UserListItem>>('/v1/users?limit=100&offset=0'),
  });

  useEffect(() => {
    const s = staffQuery.data;
    if (!s || hydratedId === s.id) return;
    setForm({
      firstName: s.firstName ?? '',
      lastName: s.lastName ?? '',
      staffRoleId: s.staffRoleId ?? '',
      squadId: s.squadIds?.[0] ?? '',
      phone: s.phone ?? '',
      email: s.email ?? '',
      status: s.status === 'inactive' ? 'inactive' : 'active',
      userId: s.userId ?? '',
      documents: Array.isArray(s.documents) ? s.documents : [],
    });
    setHydratedId(s.id);
  }, [staffQuery.data, hydratedId]);

  // An inactive role is only offered to staff who already have it.
  const roles = (rolesQuery.data?.items ?? []).filter((role) => role.status === 'active' || role.id === form.staffRoleId);
  const linkedUserUnlisted =
    Boolean(form.userId) && usersQuery.isSuccess && !usersQuery.data.items.some((user) => user.id === form.userId);

  const save = useMutation({
    mutationFn: () =>
      api(isEdit ? `/v1/staff/${id}` : '/v1/staff', {
        method: isEdit ? 'PATCH' : 'POST',
        body: JSON.stringify({
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          staffRoleId: form.staffRoleId || null,
          phone: form.phone.trim() || null,
          email: form.email.trim() || null,
          status: form.status,
          squadIds: form.squadId ? [form.squadId] : [],
          userId: form.userId || null,
          documents: form.documents,
        }),
      }),
    onSuccess: () => {
      feedback.success(isEdit ? 'Staff updated.' : 'Staff created.');
      void queryClient.invalidateQueries({ queryKey: ['staff'] });
      if (id) void queryClient.invalidateQueries({ queryKey: ['staff', id] });
      navigate('/rugby/staff');
    },
    onError: (error) => {
      if (error instanceof ApiClientError) feedback.fromApi(error.body);
      else feedback.error('Could not save staff member.');
    },
  });

  const _onDocumentsSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!files.length) return;
    for (const file of files) {
      if (file.size > 4 * 1024 * 1024) {
        feedback.error(`"${file.name}" exceeds the 4 MB limit.`);
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') return;
        const doc: PlayerDocument = {
          id:
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          category: docCategory,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
          dataUrl: reader.result,
          uploadedAt: new Date().toISOString(),
        };
        setForm((prev) => ({ ...prev, documents: [...prev.documents, doc] }));
      };
      reader.readAsDataURL(file);
    }
  };

  const navItems: { key: SectionKey; label: string; badge?: string }[] = [
    { key: 'basic', label: 'Basic details' },
    {
      key: 'documents',
      label: 'Documents',
      badge: form.documents.length ? String(form.documents.length) : undefined,
    },
  ];

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.firstName.trim() || !form.lastName.trim()) {
      setSection('basic');
      feedback.error('First name and last name are required.');
      return;
    }
    save.mutate();
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-6xl space-y-5 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-line)] pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/rugby/staff')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--color-line)] bg-white text-[var(--color-ink)] hover:bg-[var(--color-bg)]"
            aria-label="Back to staff"
            title="Back to staff"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden>
              <path d="M19 12H5" />
              <path d="M12 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--color-ink)]">
              {isEdit ? `Edit staff${staffQuery.data?.code ? ` — ${staffQuery.data.code}` : ''}` : 'New staff'}
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" onClick={() => navigate('/rugby/staff')}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving...' : isEdit ? 'Save changes' : 'Create staff'}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <aside className="w-full shrink-0 lg:w-60">
          <nav
            aria-label="Staff form sections"
            className="flex flex-row gap-1 overflow-x-auto rounded-xl border border-[var(--color-line)] bg-white p-2 lg:flex-col"
          >
            {navItems.map((item) => {
              const active = section === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSection(item.key)}
                  className={`flex min-w-[150px] items-center justify-between rounded-lg px-3 py-2.5 text-left transition-colors lg:min-w-0 ${
                    active
                      ? 'bg-[var(--color-ink)] text-white'
                      : 'text-[var(--color-ink)] hover:bg-[var(--color-bg)]'
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold leading-tight">{item.label}</p>
                  </div>
                  {item.badge ? (
                    <span
                      className={`ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold ${
                        active ? 'bg-white/20 text-white' : 'bg-[var(--color-brand-tint)] text-[var(--color-ink)]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="min-w-0 flex-1 space-y-5">
          {section === 'basic' ? (
            <section className="rounded-xl border border-[var(--color-line)] bg-white p-6 space-y-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-[var(--color-ink)]">Basic details</h2>
                <button
                  type="button"
                  role="switch"
                  aria-checked={form.status === 'active'}
                  onClick={() => setForm({ ...form, status: form.status === 'active' ? 'inactive' : 'active' })}
                  className="inline-flex items-center gap-2.5 text-sm font-semibold text-[var(--color-ink)]"
                >
                  <span className={form.status === 'active' ? 'text-emerald-700' : 'text-[var(--color-muted)]'}>
                    {form.status === 'active' ? 'Active' : 'Inactive'}
                  </span>
                  <span
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                      form.status === 'active' ? 'bg-emerald-500' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                        form.status === 'active' ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </span>
                </button>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="First name" htmlFor="s-fname" required>
                  <TextInput
                    id="s-fname"
                    value={form.firstName}
                    onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                    required
                  />
                </FormField>
                <FormField label="Last name" htmlFor="s-lname" required>
                  <TextInput
                    id="s-lname"
                    value={form.lastName}
                    onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                    required
                  />
                </FormField>
                <FormField label="Role" htmlFor="s-role">
                  <SelectInput
                    id="s-role"
                    value={form.staffRoleId}
                    onChange={(e) => setForm({ ...form, staffRoleId: e.target.value })}
                  >
                    <option value="">Unassigned</option>
                    {roles.map((role) => (
                      <option key={role.id} value={role.id}>
                        {role.status === 'active' ? role.name : `${role.name} (inactive)`}
                      </option>
                    ))}
                  </SelectInput>
                </FormField>
                <FormField label="Squad" htmlFor="s-squad">
                  <SelectInput
                    id="s-squad"
                    value={form.squadId}
                    onChange={(e) => setForm({ ...form, squadId: e.target.value })}
                  >
                    <option value="">Unassigned</option>
                    {(squadsQuery.data?.items ?? []).map((squad) => (
                      <option key={squad.id} value={squad.id}>
                        {squad.name}
                      </option>
                    ))}
                  </SelectInput>
                </FormField>
                <FormField label="Phone" htmlFor="s-phone">
                  <TextInput
                    id="s-phone"
                    placeholder="+94 77 123 4567"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </FormField>
                <FormField label="Email" htmlFor="s-email">
                  <TextInput
                    id="s-email"
                    type="email"
                    placeholder="staff@club.org"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                </FormField>
                <FormField label="Login account" htmlFor="s-user">
                  <SelectInput
                    id="s-user"
                    value={form.userId}
                    onChange={(e) => setForm({ ...form, userId: e.target.value })}
                  >
                    <option value="">Not linked</option>
                    {linkedUserUnlisted ? (
                      <option value={form.userId}>
                        {usersQuery.data?.page.hasMore ? 'Current login account' : 'Removed user (no longer has access)'}
                      </option>
                    ) : null}
                    {(usersQuery.data?.items ?? []).map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.displayName} ({user.email})
                      </option>
                    ))}
                  </SelectInput>
                </FormField>
              </div>
              <p className="text-sm text-[var(--color-muted)]">
                Link this staff record to a login so assigned squad scope can see the squads chosen above.
              </p>

              <div className="flex justify-end border-t border-[var(--color-line)] pt-4">
                <Button type="button" variant="secondary" onClick={() => setSection('documents')}>
                  Next: Documents
                </Button>
              </div>
            </section>
          ) : null}

          {section === 'documents' ? (
            <section className="rounded-xl border border-[var(--color-line)] bg-white p-6 space-y-5">
              <div>
                <h2 className="text-base font-semibold text-[var(--color-ink)]">Documents</h2>
              </div>

              <DocumentUploadPanel
                documents={form.documents}
                onAdd={(added) => setForm((prev) => ({ ...prev, documents: [...prev.documents, ...added] }))}
                onRemove={(id) =>
                  setForm((prev) => ({
                    ...prev,
                    documents: prev.documents.filter((item) => item.id !== id),
                  }))
                }
              />

              <div className="flex justify-between border-t border-[var(--color-line)] pt-4">
                <Button type="button" variant="secondary" onClick={() => setSection('basic')}>
                  Back: Basic details
                </Button>
                <Button type="submit" disabled={save.isPending}>
                  {save.isPending ? 'Saving...' : isEdit ? 'Save changes' : 'Create staff'}
                </Button>
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </form>
  );
}
